// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface INixCredo {
    // ---------- enums ----------
    enum AckType { None, GatewayAttested, CustomerSigned }
    enum IOUStatus { None, Pending, Active, Settled, Rejected, Cancelled }
    enum RepaymentStatus { None, Proposed, Confirmed, Rejected, Cancelled }

    // ---------- signed messages (calldata) ----------
    struct IOU {
        bytes32 iouId;
        address merchant;
        bytes32 customerRef;
        address customerKey;
        uint64 amountCents;
        bytes32 detailsHash;
        uint64 createdAt;
    }
    struct Acknowledgement {
        bytes32 iouId;
        uint64 amountCents;
        AckType ackType;
        uint64 respondedAt;
    }
    struct IOURejection {
        bytes32 iouId;
        AckType ackType;
        uint64 respondedAt;
    }
    struct IOUCancellation {
        bytes32 iouId;
    }
    struct Repayment {
        bytes32 repaymentId;
        bytes32 iouId;
        uint64 amountCents;
        uint64 receivedAt;
    }
    struct RepaymentConfirmation {
        bytes32 repaymentId;
        bytes32 iouId;
        uint64 amountCents;
        AckType ackType;
        uint64 respondedAt;
    }
    struct RepaymentRejection {
        bytes32 repaymentId;
        bytes32 iouId;
        AckType ackType;
        uint64 respondedAt;
    }
    struct RepaymentCancellation {
        bytes32 repaymentId;
        bytes32 iouId;
    }

    // ---------- stored records (views) ----------
    struct IOURecord {
        address merchant;
        address customerKey;
        bytes32 customerRef;
        bytes32 detailsHash;
        uint64 amountCents;
        uint64 repaidCents;      // sum of Confirmed repayments
        uint64 pendingCents;     // sum of Proposed repayments
        uint64 createdAt;        // merchant device clock (signed)
        uint64 recordedAt;       // block.timestamp of createIOU
        uint64 acknowledgedAt;   // gateway/customer respondedAt (signed); 0 until acknowledged
        uint64 closedAt;         // block.timestamp of Settled/Rejected/Cancelled; 0 while open
        IOUStatus status;
        AckType ackType;         // type of the acknowledgement or rejection
    }
    struct RepaymentRecord {
        bytes32 iouId;
        uint64 amountCents;
        uint64 receivedAt;       // merchant device clock (signed)
        uint64 recordedAt;       // block.timestamp of proposeRepayment
        uint64 respondedAt;      // gateway/customer clock (signed); 0 until answered
        RepaymentStatus status;
        AckType ackType;
    }

    // ---------- events (the verifiable records; every one names its signer) ----------
    event IOUCreated(bytes32 indexed iouId, address indexed merchant, bytes32 indexed customerRef,
        uint64 amountCents, bytes32 detailsHash, uint64 createdAt);
    event IOUAcknowledged(bytes32 indexed iouId, address indexed signer, AckType ackType,
        uint64 amountCents, uint64 respondedAt);
    event IOURejected(bytes32 indexed iouId, address indexed signer, AckType ackType, uint64 respondedAt);
    event IOUCancelled(bytes32 indexed iouId, address indexed merchant);
    event RepaymentProposed(bytes32 indexed repaymentId, bytes32 indexed iouId, address indexed merchant,
        uint64 amountCents, uint64 receivedAt);
    event RepaymentConfirmed(bytes32 indexed repaymentId, bytes32 indexed iouId, address indexed signer,
        AckType ackType, uint64 amountCents, uint64 outstandingCents, uint64 respondedAt);
    event RepaymentRejected(bytes32 indexed repaymentId, bytes32 indexed iouId, address indexed signer,
        AckType ackType, uint64 respondedAt);
    event RepaymentCancelled(bytes32 indexed repaymentId, bytes32 indexed iouId, address indexed merchant);
    event IOUSettled(bytes32 indexed iouId, address indexed signer, uint64 totalRepaidCents, uint64 settledAt);
    // IOUSettled.signer = the signer of the final RepaymentConfirmation.
    event GatewayUpdated(address indexed previousGateway, address indexed newGateway);
    // Emitted at deploy (previousGateway = 0) and on every setGateway.

    // ---------- errors ----------
    error ZeroAddress();                                   // gateway = 0 (constructor or setGateway)
    error InvalidSignature();                              // tryRecover failed (bad length, high s, garbage)
    error SignerMismatch(address expected, address recovered);
    error AckTypeNotAllowed(AckType ackType);              // None, or CustomerSigned with customerKey = 0
    error ZeroAmount();
    error ZeroCustomerRef();
    error ZeroId();
    error DuplicateIOU(bytes32 iouId);
    error DuplicateRepayment(bytes32 repaymentId);
    error UnknownIOU(bytes32 iouId);
    error UnknownRepayment(bytes32 repaymentId);
    error WrongIOUStatus(bytes32 iouId, IOUStatus status);
    error WrongRepaymentStatus(bytes32 repaymentId, RepaymentStatus status);
    error IOUMismatch(bytes32 repaymentId, bytes32 iouId);  // message iouId != stored iouId
    error AmountMismatch(uint64 expected, uint64 given);
    error Overpayment(bytes32 iouId, uint64 amountCents, uint64 roomCents);
    error FutureTimestamp(uint64 timestamp);               // > block.timestamp + MAX_CLOCK_SKEW

    // ---------- writes (anyone may submit; msg.sender is never checked) ----------
    function createIOU(IOU calldata iou, bytes calldata merchantSig) external;
    function acknowledgeIOU(Acknowledgement calldata ack, bytes calldata sig) external;
    function rejectIOU(IOURejection calldata rejection, bytes calldata sig) external;
    function cancelIOU(IOUCancellation calldata cancellation, bytes calldata merchantSig) external;
    function proposeRepayment(Repayment calldata repayment, bytes calldata merchantSig) external;
    function confirmRepayment(RepaymentConfirmation calldata confirmation, bytes calldata sig) external;
    function rejectRepayment(RepaymentRejection calldata rejection, bytes calldata sig) external;
    function cancelRepayment(RepaymentCancellation calldata cancellation, bytes calldata merchantSig) external;

    // ---------- access control (owner only; OpenZeppelin Ownable, owner = deployer) ----------
    function setGateway(address newGateway) external;

    // ---------- reads ----------
    function getOutstandingBalance(bytes32 iouId) external view returns (uint64);
    function getIOU(bytes32 iouId) external view returns (IOURecord memory);
    function getRepayment(bytes32 repaymentId) external view returns (RepaymentRecord memory);
    function getRepaymentIds(bytes32 iouId) external view returns (bytes32[] memory);
    function gateway() external view returns (address);
    function MAX_CLOCK_SKEW() external view returns (uint64); // 900 seconds
}
