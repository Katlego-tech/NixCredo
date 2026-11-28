// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {INixCredo} from "./INixCredo.sol";

/// @title NixCredo
/// @notice Shop credit (IOU) records signed off-chain by the merchant and acknowledged by the
///         gateway (or the customer's own key). Anyone may relay; record writes never check
///         msg.sender. Access control: only the owner (the deployer) may rotate the gateway key,
///         and the owner cannot create, change or delete any record.
contract NixCredo is INixCredo, EIP712, Ownable {
    bytes32 private constant IOU_TYPEHASH = keccak256(
        "IOU(bytes32 iouId,address merchant,bytes32 customerRef,address customerKey,uint64 amountCents,bytes32 detailsHash,uint64 createdAt)"
    );
    bytes32 private constant ACK_TYPEHASH =
        keccak256("Acknowledgement(bytes32 iouId,uint64 amountCents,uint8 ackType,uint64 respondedAt)");
    bytes32 private constant IOU_REJECTION_TYPEHASH =
        keccak256("IOURejection(bytes32 iouId,uint8 ackType,uint64 respondedAt)");
    bytes32 private constant IOU_CANCELLATION_TYPEHASH = keccak256("IOUCancellation(bytes32 iouId)");
    bytes32 private constant REPAYMENT_TYPEHASH =
        keccak256("Repayment(bytes32 repaymentId,bytes32 iouId,uint64 amountCents,uint64 receivedAt)");
    bytes32 private constant REPAYMENT_CONFIRMATION_TYPEHASH = keccak256(
        "RepaymentConfirmation(bytes32 repaymentId,bytes32 iouId,uint64 amountCents,uint8 ackType,uint64 respondedAt)"
    );
    bytes32 private constant REPAYMENT_REJECTION_TYPEHASH = keccak256(
        "RepaymentRejection(bytes32 repaymentId,bytes32 iouId,uint8 ackType,uint64 respondedAt)"
    );
    bytes32 private constant REPAYMENT_CANCELLATION_TYPEHASH =
        keccak256("RepaymentCancellation(bytes32 repaymentId,bytes32 iouId)");

    uint64 public constant MAX_CLOCK_SKEW = 900;

    address public gateway;

    mapping(bytes32 => IOURecord) private _ious;
    mapping(bytes32 => RepaymentRecord) private _repayments;
    mapping(bytes32 => bytes32[]) private _repaymentIds;

    constructor(address gateway_) EIP712("NixCredo", "1") Ownable(msg.sender) {
        if (gateway_ == address(0)) revert ZeroAddress();
        gateway = gateway_;
        emit GatewayUpdated(address(0), gateway_);
    }

    // ---------------------------------------------------------------- access control

    /// @notice Replace the gateway key, e.g. after a leak. Records already on chain are unchanged;
    ///         from now on only the new key's GatewayAttested signatures are accepted.
    function setGateway(address newGateway) external onlyOwner {
        if (newGateway == address(0)) revert ZeroAddress();
        address previous = gateway;
        gateway = newGateway;
        emit GatewayUpdated(previous, newGateway);
    }

    // ---------------------------------------------------------------- writes

    function createIOU(IOU calldata iou, bytes calldata merchantSig) external {
        if (iou.iouId == bytes32(0)) revert ZeroId();
        if (iou.customerRef == bytes32(0)) revert ZeroCustomerRef();
        if (iou.amountCents == 0) revert ZeroAmount();
        _notFuture(iou.createdAt);
        if (_ious[iou.iouId].status != IOUStatus.None) revert DuplicateIOU(iou.iouId);

        bytes32 structHash = keccak256(
            abi.encode(
                IOU_TYPEHASH,
                iou.iouId,
                iou.merchant,
                iou.customerRef,
                iou.customerKey,
                iou.amountCents,
                iou.detailsHash,
                iou.createdAt
            )
        );
        _checkSigner(structHash, merchantSig, iou.merchant);

        IOURecord storage r = _ious[iou.iouId];
        r.merchant = iou.merchant;
        r.customerKey = iou.customerKey;
        r.customerRef = iou.customerRef;
        r.detailsHash = iou.detailsHash;
        r.amountCents = iou.amountCents;
        r.createdAt = iou.createdAt;
        r.recordedAt = uint64(block.timestamp);
        r.status = IOUStatus.Pending;

        emit IOUCreated(iou.iouId, iou.merchant, iou.customerRef, iou.amountCents, iou.detailsHash, iou.createdAt);
    }

    function acknowledgeIOU(Acknowledgement calldata ack, bytes calldata sig) external {
        if (ack.ackType == AckType.None) revert AckTypeNotAllowed(ack.ackType);
        _notFuture(ack.respondedAt);
        IOURecord storage r = _existingIOU(ack.iouId);
        address expected = _customerSide(r, ack.ackType);
        if (r.status != IOUStatus.Pending) revert WrongIOUStatus(ack.iouId, r.status);
        if (ack.amountCents != r.amountCents) revert AmountMismatch(r.amountCents, ack.amountCents);

        bytes32 structHash =
            keccak256(abi.encode(ACK_TYPEHASH, ack.iouId, ack.amountCents, uint8(ack.ackType), ack.respondedAt));
        _checkSigner(structHash, sig, expected);

        r.status = IOUStatus.Active;
        r.ackType = ack.ackType;
        r.acknowledgedAt = ack.respondedAt;

        emit IOUAcknowledged(ack.iouId, expected, ack.ackType, ack.amountCents, ack.respondedAt);
    }

    function rejectIOU(IOURejection calldata rejection, bytes calldata sig) external {
        if (rejection.ackType == AckType.None) revert AckTypeNotAllowed(rejection.ackType);
        IOURecord storage r = _existingIOU(rejection.iouId);
        address expected = _customerSide(r, rejection.ackType);
        if (r.status != IOUStatus.Pending) revert WrongIOUStatus(rejection.iouId, r.status);

        bytes32 structHash = keccak256(
            abi.encode(IOU_REJECTION_TYPEHASH, rejection.iouId, uint8(rejection.ackType), rejection.respondedAt)
        );
        _checkSigner(structHash, sig, expected);

        r.status = IOUStatus.Rejected;
        r.ackType = rejection.ackType;
        r.closedAt = uint64(block.timestamp);

        emit IOURejected(rejection.iouId, expected, rejection.ackType, rejection.respondedAt);
    }

    function cancelIOU(IOUCancellation calldata cancellation, bytes calldata merchantSig) external {
        IOURecord storage r = _existingIOU(cancellation.iouId);
        if (r.status != IOUStatus.Pending) revert WrongIOUStatus(cancellation.iouId, r.status);

        bytes32 structHash = keccak256(abi.encode(IOU_CANCELLATION_TYPEHASH, cancellation.iouId));
        _checkSigner(structHash, merchantSig, r.merchant);

        r.status = IOUStatus.Cancelled;
        r.closedAt = uint64(block.timestamp);

        emit IOUCancelled(cancellation.iouId, r.merchant);
    }

    function proposeRepayment(Repayment calldata repayment, bytes calldata merchantSig) external {
        if (repayment.repaymentId == bytes32(0)) revert ZeroId();
        if (repayment.amountCents == 0) revert ZeroAmount();
        _notFuture(repayment.receivedAt);
        if (_repayments[repayment.repaymentId].status != RepaymentStatus.None) {
            revert DuplicateRepayment(repayment.repaymentId);
        }
        IOURecord storage r = _existingIOU(repayment.iouId);
        if (r.status != IOUStatus.Active) revert WrongIOUStatus(repayment.iouId, r.status);
        uint64 room = r.amountCents - r.repaidCents - r.pendingCents;
        if (repayment.amountCents > room) revert Overpayment(repayment.iouId, repayment.amountCents, room);

        bytes32 structHash = keccak256(
            abi.encode(
                REPAYMENT_TYPEHASH, repayment.repaymentId, repayment.iouId, repayment.amountCents, repayment.receivedAt
            )
        );
        _checkSigner(structHash, merchantSig, r.merchant);

        r.pendingCents += repayment.amountCents;
        RepaymentRecord storage p = _repayments[repayment.repaymentId];
        p.iouId = repayment.iouId;
        p.amountCents = repayment.amountCents;
        p.receivedAt = repayment.receivedAt;
        p.recordedAt = uint64(block.timestamp);
        p.status = RepaymentStatus.Proposed;
        _repaymentIds[repayment.iouId].push(repayment.repaymentId);

        emit RepaymentProposed(
            repayment.repaymentId, repayment.iouId, r.merchant, repayment.amountCents, repayment.receivedAt
        );
    }

    function confirmRepayment(RepaymentConfirmation calldata confirmation, bytes calldata sig) external {
        if (confirmation.ackType == AckType.None) revert AckTypeNotAllowed(confirmation.ackType);
        RepaymentRecord storage p = _existingRepayment(confirmation.repaymentId);
        if (confirmation.iouId != p.iouId) revert IOUMismatch(confirmation.repaymentId, confirmation.iouId);
        if (p.status != RepaymentStatus.Proposed) revert WrongRepaymentStatus(confirmation.repaymentId, p.status);
        if (confirmation.amountCents != p.amountCents) revert AmountMismatch(p.amountCents, confirmation.amountCents);
        IOURecord storage r = _ious[p.iouId];
        if (r.status != IOUStatus.Active) revert WrongIOUStatus(p.iouId, r.status);
        address expected = _customerSide(r, confirmation.ackType);

        bytes32 structHash = keccak256(
            abi.encode(
                REPAYMENT_CONFIRMATION_TYPEHASH,
                confirmation.repaymentId,
                confirmation.iouId,
                confirmation.amountCents,
                uint8(confirmation.ackType),
                confirmation.respondedAt
            )
        );
        _checkSigner(structHash, sig, expected);

        uint64 a = p.amountCents;
        p.status = RepaymentStatus.Confirmed;
        p.ackType = confirmation.ackType;
        p.respondedAt = confirmation.respondedAt;
        r.pendingCents -= a;
        r.repaidCents += a;
        uint64 outstanding = r.amountCents - r.repaidCents;

        emit RepaymentConfirmed(
            confirmation.repaymentId,
            confirmation.iouId,
            expected,
            confirmation.ackType,
            a,
            outstanding,
            confirmation.respondedAt
        );

        if (outstanding == 0) {
            r.status = IOUStatus.Settled;
            r.closedAt = uint64(block.timestamp);
            emit IOUSettled(confirmation.iouId, expected, r.repaidCents, uint64(block.timestamp));
        }
    }

    function rejectRepayment(RepaymentRejection calldata rejection, bytes calldata sig) external {
        if (rejection.ackType == AckType.None) revert AckTypeNotAllowed(rejection.ackType);
        RepaymentRecord storage p = _existingRepayment(rejection.repaymentId);
        if (rejection.iouId != p.iouId) revert IOUMismatch(rejection.repaymentId, rejection.iouId);
        if (p.status != RepaymentStatus.Proposed) revert WrongRepaymentStatus(rejection.repaymentId, p.status);
        IOURecord storage r = _ious[p.iouId];
        address expected = _customerSide(r, rejection.ackType);

        bytes32 structHash = keccak256(
            abi.encode(
                REPAYMENT_REJECTION_TYPEHASH,
                rejection.repaymentId,
                rejection.iouId,
                uint8(rejection.ackType),
                rejection.respondedAt
            )
        );
        _checkSigner(structHash, sig, expected);

        p.status = RepaymentStatus.Rejected;
        p.ackType = rejection.ackType;
        p.respondedAt = rejection.respondedAt;
        r.pendingCents -= p.amountCents;

        emit RepaymentRejected(rejection.repaymentId, rejection.iouId, expected, rejection.ackType, rejection.respondedAt);
    }

    function cancelRepayment(RepaymentCancellation calldata cancellation, bytes calldata merchantSig) external {
        RepaymentRecord storage p = _existingRepayment(cancellation.repaymentId);
        if (cancellation.iouId != p.iouId) revert IOUMismatch(cancellation.repaymentId, cancellation.iouId);
        if (p.status != RepaymentStatus.Proposed) revert WrongRepaymentStatus(cancellation.repaymentId, p.status);
        IOURecord storage r = _ious[p.iouId];

        bytes32 structHash =
            keccak256(abi.encode(REPAYMENT_CANCELLATION_TYPEHASH, cancellation.repaymentId, cancellation.iouId));
        _checkSigner(structHash, merchantSig, r.merchant);

        p.status = RepaymentStatus.Cancelled;
        r.pendingCents -= p.amountCents;

        emit RepaymentCancelled(cancellation.repaymentId, cancellation.iouId, r.merchant);
    }

    // ---------------------------------------------------------------- reads

    function getOutstandingBalance(bytes32 iouId) external view returns (uint64) {
        IOURecord storage r = _existingIOU(iouId);
        if (r.status == IOUStatus.Pending || r.status == IOUStatus.Active) return r.amountCents - r.repaidCents;
        return 0;
    }

    function getIOU(bytes32 iouId) external view returns (IOURecord memory) {
        return _existingIOU(iouId);
    }

    function getRepayment(bytes32 repaymentId) external view returns (RepaymentRecord memory) {
        return _existingRepayment(repaymentId);
    }

    function getRepaymentIds(bytes32 iouId) external view returns (bytes32[] memory) {
        _existingIOU(iouId);
        return _repaymentIds[iouId];
    }

    // ---------------------------------------------------------------- internals

    function _existingIOU(bytes32 iouId) private view returns (IOURecord storage r) {
        r = _ious[iouId];
        if (r.status == IOUStatus.None) revert UnknownIOU(iouId);
    }

    function _existingRepayment(bytes32 repaymentId) private view returns (RepaymentRecord storage p) {
        p = _repayments[repaymentId];
        if (p.status == RepaymentStatus.None) revert UnknownRepayment(repaymentId);
    }

    /// @dev The address that must have signed a customer-side message for this IOU.
    function _customerSide(IOURecord storage r, AckType ackType) private view returns (address) {
        if (ackType == AckType.GatewayAttested) return gateway;
        if (ackType == AckType.CustomerSigned && r.customerKey != address(0)) return r.customerKey;
        revert AckTypeNotAllowed(ackType);
    }

    function _notFuture(uint64 timestamp) private view {
        if (timestamp > block.timestamp + MAX_CLOCK_SKEW) revert FutureTimestamp(timestamp);
    }

    function _checkSigner(bytes32 structHash, bytes calldata sig, address expected) private view {
        (address recovered, ECDSA.RecoverError err,) = ECDSA.tryRecover(_hashTypedDataV4(structHash), sig);
        if (err != ECDSA.RecoverError.NoError) revert InvalidSignature();
        if (recovered != expected) revert SignerMismatch(expected, recovered);
    }
}
