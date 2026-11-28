// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {INixCredo} from "../src/INixCredo.sol";
import {NixCredoTestBase} from "./NixCredoTestBase.sol";

/// Fuzz and invariant tests over random but valid sequences.
contract NixCredoFuzzTest is NixCredoTestBase {
    uint64 constant AMT = 1_000_000;

    /// random valid sequences: balance bookkeeping stays consistent
    function testFuzz_RepaymentsNeverExceedAmount(uint64 total, uint256 seed) public {
        total = uint64(bound(total, 1, 10_000_000));
        _active(IOU1, total);

        uint256 expectedRepaid;
        uint256 expectedPending;
        bytes32[] memory ids = new bytes32[](12);
        uint64[] memory amts = new uint64[](12);
        uint8[] memory st = new uint8[](12); // 0 none, 1 proposed, 2 closed

        for (uint256 i; i < 40; i++) {
            seed = uint256(keccak256(abi.encode(seed, i)));
            uint256 slot = seed % 12;
            uint256 action = (seed >> 8) % 4;
            if (st[slot] == 0) {
                ids[slot] = keccak256(abi.encode("rep", slot));
                uint256 room = total - expectedRepaid - expectedPending;
                uint64 amt = uint64(bound(seed >> 16, 1, total));
                if (amt > room) {
                    // must be refused
                    INixCredo.Repayment memory r = _mkRep(ids[slot], IOU1, amt);
                    bytes memory sig = _sig(MERCHANT_PK, _h(r));
                    vm.expectRevert(abi.encodeWithSelector(INixCredo.Overpayment.selector, IOU1, amt, uint64(room)));
                    nix.proposeRepayment(r, sig);
                } else {
                    _propose(ids[slot], IOU1, amt);
                    amts[slot] = amt;
                    st[slot] = 1;
                    expectedPending += amt;
                }
            } else if (st[slot] == 1) {
                if (action < 2) {
                    _confirm(ids[slot], IOU1, amts[slot]);
                    expectedRepaid += amts[slot];
                } else if (action == 2) {
                    _rejectRep(ids[slot], IOU1);
                } else {
                    _cancelRep(ids[slot], IOU1);
                }
                expectedPending -= amts[slot];
                st[slot] = 2;
            }
            INixCredo.IOURecord memory rec = nix.getIOU(IOU1);
            assertEq(rec.repaidCents, expectedRepaid);
            assertEq(rec.pendingCents, expectedPending);
            assertLe(uint256(rec.repaidCents) + rec.pendingCents, rec.amountCents);
            assertEq(rec.amountCents, total);
            assertEq(nix.getOutstandingBalance(IOU1), total - expectedRepaid);
            assertEq(rec.status == INixCredo.IOUStatus.Settled, expectedRepaid == total);
            if (rec.status == INixCredo.IOUStatus.Settled) break;
        }
    }

    /// any single repayment above the room is refused; at or below the room is accepted
    function testFuzz_ProposalBoundary(uint64 total, uint64 amount) public {
        total = uint64(bound(total, 1, type(uint64).max / 2));
        amount = uint64(bound(amount, 1, type(uint64).max / 2));
        _active(IOU1, total);
        INixCredo.Repayment memory r = _mkRep(REP1, IOU1, amount);
        bytes memory sig = _sig(MERCHANT_PK, _h(r));
        if (amount > total) {
            vm.expectRevert(abi.encodeWithSelector(INixCredo.Overpayment.selector, IOU1, amount, total));
            nix.proposeRepayment(r, sig);
        } else {
            nix.proposeRepayment(r, sig);
            assertEq(nix.getIOU(IOU1).pendingCents, amount);
        }
    }

    /// any signer other than the merchant is refused for createIOU
    function testFuzz_CreateRequiresMerchantKey(uint256 pk) public {
        pk = bound(pk, 1, 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364140);
        vm.assume(pk != MERCHANT_PK);
        INixCredo.IOU memory m = _mkIOU(IOU1, 1000, address(0));
        _expectMismatch(merchant, vm.addr(pk));
        nix.createIOU(m, _sig(pk, _h(m)));
    }

    /// timestamp boundary for createdAt
    function testFuzz_CreatedAtSkew(uint64 offset) public {
        offset = uint64(bound(offset, 0, 100_000));
        INixCredo.IOU memory m = _mkIOU(IOU1, 1000, address(0));
        m.createdAt = uint64(block.timestamp + offset);
        bytes memory sig = _sig(MERCHANT_PK, _h(m));
        if (offset > 900) {
            vm.expectRevert(abi.encodeWithSelector(INixCredo.FutureTimestamp.selector, m.createdAt));
        }
        nix.createIOU(m, sig);
    }
}

/// Handler: performs only valid-ish operations (invalid ones are tried but swallowed) on a handful of IOUs.
contract NixCredoHandler is NixCredoTestBase {
    uint256 constant N_IOU = 3;
    uint256 constant N_REP = 8;
    uint64[N_IOU] public amounts;
    bytes32[N_IOU] public iouIds;
    uint256 public nextRep;
    mapping(uint256 => bytes32) public repIouOf;
    mapping(uint256 => bytes32) public repIdOf;

    function init(address nixAddr, address gw) external {
        nix = INixCredo(nixAddr);
        merchant = vm.addr(MERCHANT_PK);
        gatewayAddr = gw;
        for (uint256 i; i < N_IOU; i++) {
            iouIds[i] = keccak256(abi.encode("handler-iou", i));
            amounts[i] = uint64(10_000 * (i + 1));
            _active(iouIds[i], amounts[i]);
        }
    }

    function setUp() public override {}

    function propose(uint256 iouSeed, uint64 amt) external {
        bytes32 id = iouIds[iouSeed % N_IOU];
        amt = uint64(bound(amt, 1, amounts[iouSeed % N_IOU]));
        bytes32 rid = keccak256(abi.encode("handler-rep", nextRep));
        INixCredo.Repayment memory r = _mkRep(rid, id, amt);
        try nix.proposeRepayment(r, _sig(MERCHANT_PK, _h(r))) {
            repIdOf[nextRep] = rid;
            repIouOf[nextRep] = id;
            nextRep++;
        } catch {}
    }

    function confirm(uint256 repSeed) external {
        if (nextRep == 0) return;
        uint256 k = repSeed % nextRep;
        INixCredo.RepaymentRecord memory rr = nix.getRepayment(repIdOf[k]);
        INixCredo.RepaymentConfirmation memory c = _mkConf(repIdOf[k], repIouOf[k], rr.amountCents, INixCredo.AckType.GatewayAttested);
        try nix.confirmRepayment(c, _sig(GATEWAY_PK, _h(c))) {} catch {}
    }

    function rejectRep(uint256 repSeed) external {
        if (nextRep == 0) return;
        uint256 k = repSeed % nextRep;
        INixCredo.RepaymentRejection memory r =
            INixCredo.RepaymentRejection(repIdOf[k], repIouOf[k], INixCredo.AckType.GatewayAttested, uint64(block.timestamp));
        try nix.rejectRepayment(r, _sig(GATEWAY_PK, _h(r))) {} catch {}
    }

    function cancelRep(uint256 repSeed) external {
        if (nextRep == 0) return;
        uint256 k = repSeed % nextRep;
        INixCredo.RepaymentCancellation memory c = INixCredo.RepaymentCancellation(repIdOf[k], repIouOf[k]);
        try nix.cancelRepayment(c, _sig(MERCHANT_PK, _h(c))) {} catch {}
    }
}

/// forge-config: default.invariant.runs = 64
/// forge-config: default.invariant.depth = 100
contract NixCredoInvariantTest is NixCredoTestBase {
    NixCredoHandler internal handler;

    function setUp() public override {
        super.setUp();
        handler = new NixCredoHandler();
        // the handler must see the same chain state: it calls the same deployed contract
        handler.init(address(nix), gatewayAddr);
        targetContract(address(handler));
        bytes4[] memory sels = new bytes4[](4);
        sels[0] = NixCredoHandler.propose.selector;
        sels[1] = NixCredoHandler.confirm.selector;
        sels[2] = NixCredoHandler.rejectRep.selector;
        sels[3] = NixCredoHandler.cancelRep.selector;
        targetSelector(FuzzSelector({addr: address(handler), selectors: sels}));
    }

    function invariant_RepaidPlusPendingLeAmount() public view {
        for (uint256 i; i < 3; i++) {
            INixCredo.IOURecord memory r = nix.getIOU(handler.iouIds(i));
            assertLe(uint256(r.repaidCents) + r.pendingCents, r.amountCents);
        }
    }

    function invariant_AmountNeverChanges() public view {
        for (uint256 i; i < 3; i++) {
            assertEq(nix.getIOU(handler.iouIds(i)).amountCents, handler.amounts(i));
        }
    }

    function invariant_OutstandingEqualsAmountMinusRepaid() public view {
        for (uint256 i; i < 3; i++) {
            INixCredo.IOURecord memory r = nix.getIOU(handler.iouIds(i));
            if (r.status == INixCredo.IOUStatus.Active || r.status == INixCredo.IOUStatus.Pending) {
                assertEq(nix.getOutstandingBalance(handler.iouIds(i)), r.amountCents - r.repaidCents);
            } else {
                assertEq(nix.getOutstandingBalance(handler.iouIds(i)), 0);
            }
        }
    }

    function invariant_SettledIffRepaidEqualsAmount() public view {
        for (uint256 i; i < 3; i++) {
            INixCredo.IOURecord memory r = nix.getIOU(handler.iouIds(i));
            assertEq(r.status == INixCredo.IOUStatus.Settled, r.repaidCents == r.amountCents);
            if (r.status == INixCredo.IOUStatus.Settled) assertTrue(r.closedAt != 0);
        }
    }

    function invariant_PendingEqualsSumOfProposed() public view {
        uint256[3] memory sum;
        for (uint256 k; k < handler.nextRep(); k++) {
            bytes32 rid = handler.repIdOf(k);
            INixCredo.RepaymentRecord memory rr = nix.getRepayment(rid);
            if (rr.status == INixCredo.RepaymentStatus.Proposed) {
                for (uint256 i; i < 3; i++) {
                    if (rr.iouId == handler.iouIds(i)) sum[i] += rr.amountCents;
                }
            }
        }
        for (uint256 i; i < 3; i++) {
            assertEq(nix.getIOU(handler.iouIds(i)).pendingCents, sum[i]);
        }
    }

    function invariant_ContractBalanceZero() public view {
        assertEq(address(nix).balance, 0);
    }
}
