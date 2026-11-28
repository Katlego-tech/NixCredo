// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {INixCredo} from "../src/INixCredo.sol";

/// Independent test base: written from shared/interface.md only. Digests are computed here,
/// never by the contract under test.
abstract contract NixCredoTestBase is Test {
    uint256 internal constant NOW_TS = 1_800_000_000;

    uint256 internal constant MERCHANT_PK = 0xA11CE01;
    uint256 internal constant GATEWAY_PK = 0xB0B02;
    uint256 internal constant CUSTOMER_PK = 0xC0C03;
    uint256 internal constant ATTACKER_PK = 0xBAD04;
    uint256 internal constant RELAYER_PK = 0x7E1A05;

    address internal merchant;
    address internal gatewayAddr;
    address internal customer;
    address internal attacker;
    address internal relayer;

    INixCredo internal nix;

    bytes32 internal constant REF = keccak256("customer-ref-1");
    bytes32 internal constant IOU1 = keccak256("iou-1");
    bytes32 internal constant IOU2 = keccak256("iou-2");
    bytes32 internal constant REP1 = keccak256("rep-1");
    bytes32 internal constant REP2 = keccak256("rep-2");
    bytes32 internal constant REP3 = keccak256("rep-3");

    // ---- type hashes: exact strings from interface.md section 2 ----
    bytes32 internal constant T_IOU = keccak256(
        "IOU(bytes32 iouId,address merchant,bytes32 customerRef,address customerKey,uint64 amountCents,bytes32 detailsHash,uint64 createdAt)"
    );
    bytes32 internal constant T_ACK =
        keccak256("Acknowledgement(bytes32 iouId,uint64 amountCents,uint8 ackType,uint64 respondedAt)");
    bytes32 internal constant T_IOUREJ = keccak256("IOURejection(bytes32 iouId,uint8 ackType,uint64 respondedAt)");
    bytes32 internal constant T_IOUCANCEL = keccak256("IOUCancellation(bytes32 iouId)");
    bytes32 internal constant T_REP =
        keccak256("Repayment(bytes32 repaymentId,bytes32 iouId,uint64 amountCents,uint64 receivedAt)");
    bytes32 internal constant T_REPCONF = keccak256(
        "RepaymentConfirmation(bytes32 repaymentId,bytes32 iouId,uint64 amountCents,uint8 ackType,uint64 respondedAt)"
    );
    bytes32 internal constant T_REPREJ =
        keccak256("RepaymentRejection(bytes32 repaymentId,bytes32 iouId,uint8 ackType,uint64 respondedAt)");
    bytes32 internal constant T_REPCANCEL = keccak256("RepaymentCancellation(bytes32 repaymentId,bytes32 iouId)");
    bytes32 internal constant T_DOMAIN =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");

    function setUp() public virtual {
        vm.warp(NOW_TS);
        merchant = vm.addr(MERCHANT_PK);
        gatewayAddr = vm.addr(GATEWAY_PK);
        customer = vm.addr(CUSTOMER_PK);
        attacker = vm.addr(ATTACKER_PK);
        relayer = vm.addr(RELAYER_PK);
        nix = INixCredo(deployCode("NixCredo.sol:NixCredo", abi.encode(gatewayAddr)));
    }

    // ---------------------------------------------------------------- digests
    function _domainSep(uint256 chainId, address verifying) internal pure returns (bytes32) {
        return keccak256(abi.encode(T_DOMAIN, keccak256("NixCredo"), keccak256("1"), chainId, verifying));
    }

    function _digestAt(bytes32 structHash, uint256 chainId, address verifying) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked("\x19\x01", _domainSep(chainId, verifying), structHash));
    }

    function _sigAt(uint256 pk, bytes32 structHash, uint256 chainId, address verifying)
        internal
        pure
        returns (bytes memory)
    {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, _digestAt(structHash, chainId, verifying));
        return abi.encodePacked(r, s, v);
    }

    function _sig(uint256 pk, bytes32 structHash) internal view returns (bytes memory) {
        return _sigAt(pk, structHash, block.chainid, address(nix));
    }

    // ---------------------------------------------------------------- struct hashes
    function _h(INixCredo.IOU memory m) internal pure returns (bytes32) {
        return keccak256(
            abi.encode(T_IOU, m.iouId, m.merchant, m.customerRef, m.customerKey, m.amountCents, m.detailsHash, m.createdAt)
        );
    }

    function _h(INixCredo.Acknowledgement memory m) internal pure returns (bytes32) {
        return keccak256(abi.encode(T_ACK, m.iouId, m.amountCents, uint8(m.ackType), m.respondedAt));
    }

    function _h(INixCredo.IOURejection memory m) internal pure returns (bytes32) {
        return keccak256(abi.encode(T_IOUREJ, m.iouId, uint8(m.ackType), m.respondedAt));
    }

    function _h(INixCredo.IOUCancellation memory m) internal pure returns (bytes32) {
        return keccak256(abi.encode(T_IOUCANCEL, m.iouId));
    }

    function _h(INixCredo.Repayment memory m) internal pure returns (bytes32) {
        return keccak256(abi.encode(T_REP, m.repaymentId, m.iouId, m.amountCents, m.receivedAt));
    }

    function _h(INixCredo.RepaymentConfirmation memory m) internal pure returns (bytes32) {
        return keccak256(abi.encode(T_REPCONF, m.repaymentId, m.iouId, m.amountCents, uint8(m.ackType), m.respondedAt));
    }

    function _h(INixCredo.RepaymentRejection memory m) internal pure returns (bytes32) {
        return keccak256(abi.encode(T_REPREJ, m.repaymentId, m.iouId, uint8(m.ackType), m.respondedAt));
    }

    function _h(INixCredo.RepaymentCancellation memory m) internal pure returns (bytes32) {
        return keccak256(abi.encode(T_REPCANCEL, m.repaymentId, m.iouId));
    }

    // ---------------------------------------------------------------- message builders
    function _mkIOU(bytes32 id, uint64 amt, address customerKey) internal view returns (INixCredo.IOU memory) {
        return INixCredo.IOU({
            iouId: id,
            merchant: merchant,
            customerRef: REF,
            customerKey: customerKey,
            amountCents: amt,
            detailsHash: bytes32(0),
            createdAt: uint64(block.timestamp - 3600)
        });
    }

    function _mkAck(bytes32 id, uint64 amt, INixCredo.AckType t) internal view returns (INixCredo.Acknowledgement memory) {
        return INixCredo.Acknowledgement({iouId: id, amountCents: amt, ackType: t, respondedAt: uint64(block.timestamp)});
    }

    function _mkRep(bytes32 rid, bytes32 id, uint64 amt) internal view returns (INixCredo.Repayment memory) {
        return INixCredo.Repayment({repaymentId: rid, iouId: id, amountCents: amt, receivedAt: uint64(block.timestamp - 60)});
    }

    function _mkConf(bytes32 rid, bytes32 id, uint64 amt, INixCredo.AckType t)
        internal
        view
        returns (INixCredo.RepaymentConfirmation memory)
    {
        return INixCredo.RepaymentConfirmation({
            repaymentId: rid, iouId: id, amountCents: amt, ackType: t, respondedAt: uint64(block.timestamp)
        });
    }

    // ---------------------------------------------------------------- gateway-signed flow helpers
    function _create(bytes32 id, uint64 amt) internal {
        INixCredo.IOU memory m = _mkIOU(id, amt, address(0));
        nix.createIOU(m, _sig(MERCHANT_PK, _h(m)));
    }

    function _createWithCustomerKey(bytes32 id, uint64 amt) internal {
        INixCredo.IOU memory m = _mkIOU(id, amt, customer);
        nix.createIOU(m, _sig(MERCHANT_PK, _h(m)));
    }

    function _ack(bytes32 id, uint64 amt) internal {
        INixCredo.Acknowledgement memory a = _mkAck(id, amt, INixCredo.AckType.GatewayAttested);
        nix.acknowledgeIOU(a, _sig(GATEWAY_PK, _h(a)));
    }

    function _active(bytes32 id, uint64 amt) internal {
        _create(id, amt);
        _ack(id, amt);
    }

    function _rejectIOU(bytes32 id) internal {
        INixCredo.IOURejection memory r = INixCredo.IOURejection(id, INixCredo.AckType.GatewayAttested, uint64(block.timestamp));
        nix.rejectIOU(r, _sig(GATEWAY_PK, _h(r)));
    }

    function _cancelIOU(bytes32 id) internal {
        INixCredo.IOUCancellation memory c = INixCredo.IOUCancellation(id);
        nix.cancelIOU(c, _sig(MERCHANT_PK, _h(c)));
    }

    function _propose(bytes32 rid, bytes32 id, uint64 amt) internal {
        INixCredo.Repayment memory r = _mkRep(rid, id, amt);
        nix.proposeRepayment(r, _sig(MERCHANT_PK, _h(r)));
    }

    function _confirm(bytes32 rid, bytes32 id, uint64 amt) internal {
        INixCredo.RepaymentConfirmation memory c = _mkConf(rid, id, amt, INixCredo.AckType.GatewayAttested);
        nix.confirmRepayment(c, _sig(GATEWAY_PK, _h(c)));
    }

    function _rejectRep(bytes32 rid, bytes32 id) internal {
        INixCredo.RepaymentRejection memory r =
            INixCredo.RepaymentRejection(rid, id, INixCredo.AckType.GatewayAttested, uint64(block.timestamp));
        nix.rejectRepayment(r, _sig(GATEWAY_PK, _h(r)));
    }

    function _cancelRep(bytes32 rid, bytes32 id) internal {
        INixCredo.RepaymentCancellation memory c = INixCredo.RepaymentCancellation(rid, id);
        nix.cancelRepayment(c, _sig(MERCHANT_PK, _h(c)));
    }

    // ---------------------------------------------------------------- views
    function _status(bytes32 id) internal view returns (INixCredo.IOUStatus) {
        return nix.getIOU(id).status;
    }

    function _rstatus(bytes32 rid) internal view returns (INixCredo.RepaymentStatus) {
        return nix.getRepayment(rid).status;
    }

    /// expect SignerMismatch with any recovered address (garbage signer after a tampered message)
    function _expectMismatchAny() internal {
        vm.expectPartialRevert(INixCredo.SignerMismatch.selector);
    }

    /// expect SignerMismatch(expected, recovered) exactly
    function _expectMismatch(address expected, address recovered) internal {
        vm.expectRevert(abi.encodeWithSelector(INixCredo.SignerMismatch.selector, expected, recovered));
    }
}
