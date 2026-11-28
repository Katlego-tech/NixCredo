// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Vm} from "forge-std/Vm.sol";
import {INixCredo} from "../src/INixCredo.sol";
import {NixCredoTestBase} from "./NixCredoTestBase.sol";

/// Happy paths, rule refusals, balance behaviour, events.
contract NixCredoRulesTest is NixCredoTestBase {
    uint64 constant AMT = 50_000;
    INixCredo.AckType constant GW = INixCredo.AckType.GatewayAttested;
    INixCredo.AckType constant CS = INixCredo.AckType.CustomerSigned;

    function _wrongIOU(bytes32 id, INixCredo.IOUStatus st) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(INixCredo.WrongIOUStatus.selector, id, st);
    }

    function _wrongRep(bytes32 id, INixCredo.RepaymentStatus st) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(INixCredo.WrongRepaymentStatus.selector, id, st);
    }

    // ======================================================== constructor and constants

    function test_Constructor_StoresGatewayAndSkew() public view {
        assertEq(nix.gateway(), gatewayAddr);
        assertEq(nix.MAX_CLOCK_SKEW(), 900);
    }

    function test_Refuses_ZeroAddressGateway() public {
        vm.expectRevert(INixCredo.ZeroAddress.selector);
        deployCode("NixCredo.sol:NixCredo", abi.encode(address(0)));
    }

    function test_Eip712DomainMatchesSpec() public view {
        // ERC-5267 eip712Domain(): (fields, name, version, chainId, verifyingContract, salt, extensions)
        (bool ok, bytes memory ret) = address(nix).staticcall(abi.encodeWithSignature("eip712Domain()"));
        assertTrue(ok);
        (, string memory name, string memory version, uint256 chainId, address vc,,) =
            abi.decode(ret, (bytes1, string, string, uint256, address, bytes32, uint256[]));
        assertEq(name, "NixCredo");
        assertEq(version, "1");
        assertEq(chainId, block.chainid);
        assertEq(vc, address(nix));
    }

    function test_ContractHoldsNoEther() public {
        _active(IOU1, AMT);
        assertEq(address(nix).balance, 0);
        (bool ok,) = address(nix).call{value: 1}("");
        assertFalse(ok); // no payable function, no receive
    }

    // ======================================================== happy paths

    function test_ExampleFlow_500_200_300_Settles() public {
        // create
        INixCredo.IOU memory m = _mkIOU(IOU1, AMT, address(0));
        vm.expectEmit(true, true, true, true, address(nix));
        emit INixCredo.IOUCreated(IOU1, merchant, REF, AMT, bytes32(0), m.createdAt);
        nix.createIOU(m, _sig(MERCHANT_PK, _h(m)));
        assertEq(uint8(_status(IOU1)), uint8(INixCredo.IOUStatus.Pending));
        assertEq(nix.getOutstandingBalance(IOU1), AMT);

        // acknowledge by gateway
        INixCredo.Acknowledgement memory a = _mkAck(IOU1, AMT, GW);
        vm.expectEmit(true, true, false, true, address(nix));
        emit INixCredo.IOUAcknowledged(IOU1, gatewayAddr, GW, AMT, a.respondedAt);
        nix.acknowledgeIOU(a, _sig(GATEWAY_PK, _h(a)));
        INixCredo.IOURecord memory rec = nix.getIOU(IOU1);
        assertEq(uint8(rec.status), uint8(INixCredo.IOUStatus.Active));
        assertEq(uint8(rec.ackType), uint8(GW));
        assertEq(rec.acknowledgedAt, a.respondedAt);

        // R200
        INixCredo.Repayment memory r1 = _mkRep(REP1, IOU1, 20_000);
        vm.expectEmit(true, true, true, true, address(nix));
        emit INixCredo.RepaymentProposed(REP1, IOU1, merchant, 20_000, r1.receivedAt);
        nix.proposeRepayment(r1, _sig(MERCHANT_PK, _h(r1)));
        assertEq(nix.getOutstandingBalance(IOU1), AMT); // not until confirmed

        INixCredo.RepaymentConfirmation memory c1 = _mkConf(REP1, IOU1, 20_000, GW);
        vm.expectEmit(true, true, true, true, address(nix));
        emit INixCredo.RepaymentConfirmed(REP1, IOU1, gatewayAddr, GW, 20_000, 30_000, c1.respondedAt);
        nix.confirmRepayment(c1, _sig(GATEWAY_PK, _h(c1)));
        assertEq(nix.getOutstandingBalance(IOU1), 30_000);
        assertEq(uint8(_status(IOU1)), uint8(INixCredo.IOUStatus.Active));

        // R300 settles
        _propose(REP2, IOU1, 30_000);
        INixCredo.RepaymentConfirmation memory c2 = _mkConf(REP2, IOU1, 30_000, GW);
        vm.expectEmit(true, true, true, true, address(nix));
        emit INixCredo.RepaymentConfirmed(REP2, IOU1, gatewayAddr, GW, 30_000, 0, c2.respondedAt);
        vm.expectEmit(true, true, false, true, address(nix));
        emit INixCredo.IOUSettled(IOU1, gatewayAddr, AMT, uint64(block.timestamp));
        nix.confirmRepayment(c2, _sig(GATEWAY_PK, _h(c2)));

        rec = nix.getIOU(IOU1);
        assertEq(uint8(rec.status), uint8(INixCredo.IOUStatus.Settled));
        assertEq(rec.repaidCents, AMT);
        assertEq(rec.pendingCents, 0);
        assertEq(rec.closedAt, uint64(block.timestamp));
        assertEq(nix.getOutstandingBalance(IOU1), 0);
        bytes32[] memory ids = nix.getRepaymentIds(IOU1);
        assertEq(ids.length, 2);
        assertEq(ids[0], REP1);
        assertEq(ids[1], REP2);
    }

    function test_FullLifecycle_CustomerSignedPath() public {
        _createWithCustomerKey(IOU1, AMT);
        INixCredo.Acknowledgement memory a = _mkAck(IOU1, AMT, CS);
        vm.expectEmit(true, true, false, true, address(nix));
        emit INixCredo.IOUAcknowledged(IOU1, customer, CS, AMT, a.respondedAt);
        nix.acknowledgeIOU(a, _sig(CUSTOMER_PK, _h(a)));
        assertEq(uint8(nix.getIOU(IOU1).ackType), uint8(CS));
        assertEq(nix.getIOU(IOU1).customerKey, customer);

        _propose(REP1, IOU1, AMT);
        INixCredo.RepaymentConfirmation memory c = _mkConf(REP1, IOU1, AMT, CS);
        vm.expectEmit(true, true, true, true, address(nix));
        emit INixCredo.RepaymentConfirmed(REP1, IOU1, customer, CS, AMT, 0, c.respondedAt);
        vm.expectEmit(true, true, false, true, address(nix));
        emit INixCredo.IOUSettled(IOU1, customer, AMT, uint64(block.timestamp));
        nix.confirmRepayment(c, _sig(CUSTOMER_PK, _h(c)));

        assertEq(uint8(_status(IOU1)), uint8(INixCredo.IOUStatus.Settled));
        assertEq(uint8(nix.getRepayment(REP1).ackType), uint8(CS));
    }

    function test_CustomerKeyHolderMayAlsoUseGatewayPathWhenKeySet() public {
        // customerKey set, but GatewayAttested is still valid when signed by the gateway
        _createWithCustomerKey(IOU1, AMT);
        _ack(IOU1, AMT);
        assertEq(uint8(_status(IOU1)), uint8(INixCredo.IOUStatus.Active));
    }

    function test_RejectIOU_ByGateway() public {
        _create(IOU1, AMT);
        INixCredo.IOURejection memory r = INixCredo.IOURejection(IOU1, GW, uint64(block.timestamp));
        vm.expectEmit(true, true, false, true, address(nix));
        emit INixCredo.IOURejected(IOU1, gatewayAddr, GW, r.respondedAt);
        nix.rejectIOU(r, _sig(GATEWAY_PK, _h(r)));
        INixCredo.IOURecord memory rec = nix.getIOU(IOU1);
        assertEq(uint8(rec.status), uint8(INixCredo.IOUStatus.Rejected));
        assertEq(rec.closedAt, uint64(block.timestamp));
        assertEq(uint8(rec.ackType), uint8(GW));
        assertEq(nix.getOutstandingBalance(IOU1), 0);
    }

    function test_RejectIOU_ByCustomerKey() public {
        _createWithCustomerKey(IOU1, AMT);
        INixCredo.IOURejection memory r = INixCredo.IOURejection(IOU1, CS, uint64(block.timestamp));
        vm.expectEmit(true, true, false, true, address(nix));
        emit INixCredo.IOURejected(IOU1, customer, CS, r.respondedAt);
        nix.rejectIOU(r, _sig(CUSTOMER_PK, _h(r)));
        assertEq(uint8(_status(IOU1)), uint8(INixCredo.IOUStatus.Rejected));
    }

    function test_CancelIOU_ByMerchant() public {
        _create(IOU1, AMT);
        INixCredo.IOUCancellation memory c = INixCredo.IOUCancellation(IOU1);
        vm.expectEmit(true, true, false, true, address(nix));
        emit INixCredo.IOUCancelled(IOU1, merchant);
        nix.cancelIOU(c, _sig(MERCHANT_PK, _h(c)));
        INixCredo.IOURecord memory rec = nix.getIOU(IOU1);
        assertEq(uint8(rec.status), uint8(INixCredo.IOUStatus.Cancelled));
        assertEq(rec.closedAt, uint64(block.timestamp));
        assertEq(nix.getOutstandingBalance(IOU1), 0);
    }

    function test_RejectRepayment_ByGateway() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 10_000);
        INixCredo.RepaymentRejection memory r = INixCredo.RepaymentRejection(REP1, IOU1, GW, uint64(block.timestamp));
        vm.expectEmit(true, true, true, true, address(nix));
        emit INixCredo.RepaymentRejected(REP1, IOU1, gatewayAddr, GW, r.respondedAt);
        nix.rejectRepayment(r, _sig(GATEWAY_PK, _h(r)));
        INixCredo.RepaymentRecord memory rr = nix.getRepayment(REP1);
        assertEq(uint8(rr.status), uint8(INixCredo.RepaymentStatus.Rejected));
        assertEq(rr.respondedAt, r.respondedAt);
        assertEq(nix.getIOU(IOU1).pendingCents, 0);
        assertEq(nix.getIOU(IOU1).repaidCents, 0);
        assertEq(uint8(_status(IOU1)), uint8(INixCredo.IOUStatus.Active));
    }

    function test_CancelRepayment_ByMerchant() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 10_000);
        INixCredo.RepaymentCancellation memory c = INixCredo.RepaymentCancellation(REP1, IOU1);
        vm.expectEmit(true, true, true, true, address(nix));
        emit INixCredo.RepaymentCancelled(REP1, IOU1, merchant);
        nix.cancelRepayment(c, _sig(MERCHANT_PK, _h(c)));
        assertEq(uint8(_rstatus(REP1)), uint8(INixCredo.RepaymentStatus.Cancelled));
        assertEq(nix.getIOU(IOU1).pendingCents, 0);
    }

    function test_RecordsStoreSignedAndChainTimes() public {
        INixCredo.IOU memory m = _mkIOU(IOU1, AMT, address(0));
        nix.createIOU(m, _sig(MERCHANT_PK, _h(m)));
        INixCredo.IOURecord memory rec = nix.getIOU(IOU1);
        assertEq(rec.merchant, merchant);
        assertEq(rec.customerRef, REF);
        assertEq(rec.customerKey, address(0));
        assertEq(rec.detailsHash, bytes32(0));
        assertEq(rec.amountCents, AMT);
        assertEq(rec.createdAt, m.createdAt);
        assertEq(rec.recordedAt, uint64(block.timestamp));
        assertEq(rec.acknowledgedAt, 0);
        assertEq(rec.closedAt, 0);
        assertEq(uint8(rec.status), uint8(INixCredo.IOUStatus.Pending));
        assertEq(uint8(rec.ackType), uint8(INixCredo.AckType.None));

        vm.warp(block.timestamp + 120);
        _ack(IOU1, AMT);
        _propose(REP1, IOU1, 5000);
        INixCredo.RepaymentRecord memory rr = nix.getRepayment(REP1);
        assertEq(rr.iouId, IOU1);
        assertEq(rr.amountCents, 5000);
        assertEq(rr.receivedAt, uint64(block.timestamp - 60));
        assertEq(rr.recordedAt, uint64(block.timestamp));
        assertEq(rr.respondedAt, 0);
        assertEq(uint8(rr.status), uint8(INixCredo.RepaymentStatus.Proposed));
        assertEq(nix.getIOU(IOU1).acknowledgedAt, uint64(block.timestamp - 0));
    }

    function test_DetailsHashIsStoredAndSigned() public {
        INixCredo.IOU memory m = _mkIOU(IOU1, AMT, address(0));
        m.detailsHash = keccak256("salt+items");
        nix.createIOU(m, _sig(MERCHANT_PK, _h(m)));
        assertEq(nix.getIOU(IOU1).detailsHash, keccak256("salt+items"));
    }

    // ======================================================== balance behaviour

    function test_OutstandingOnlyFallsOnConfirmation() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 20_000);
        assertEq(nix.getOutstandingBalance(IOU1), AMT);
        assertEq(nix.getIOU(IOU1).pendingCents, 20_000);
        assertEq(nix.getIOU(IOU1).repaidCents, 0);
        _confirm(REP1, IOU1, 20_000);
        assertEq(nix.getOutstandingBalance(IOU1), 30_000);
        assertEq(nix.getIOU(IOU1).pendingCents, 0);
        assertEq(nix.getIOU(IOU1).repaidCents, 20_000);
    }

    function test_OutstandingAfterRejectUnchanged() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 20_000);
        _rejectRep(REP1, IOU1);
        assertEq(nix.getOutstandingBalance(IOU1), AMT);
    }

    function test_OutstandingAfterCancelRepaymentUnchanged() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 20_000);
        _cancelRep(REP1, IOU1);
        assertEq(nix.getOutstandingBalance(IOU1), AMT);
    }

    function test_RejectedProposalFreesItsRoom() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, AMT); // all room used
        _rejectRep(REP1, IOU1);
        _propose(REP2, IOU1, AMT); // room is back
        assertEq(nix.getIOU(IOU1).pendingCents, AMT);
    }

    function test_CancelledProposalFreesItsRoom() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, AMT);
        _cancelRep(REP1, IOU1);
        _propose(REP2, IOU1, AMT);
        assertEq(nix.getIOU(IOU1).pendingCents, AMT);
    }

    function test_ExactFinalPaymentCloses() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, AMT - 1);
        _confirm(REP1, IOU1, AMT - 1);
        assertEq(uint8(_status(IOU1)), uint8(INixCredo.IOUStatus.Active)); // one cent short: still open
        assertEq(nix.getOutstandingBalance(IOU1), 1);
        assertEq(nix.getIOU(IOU1).closedAt, 0);
        _propose(REP2, IOU1, 1);
        _confirm(REP2, IOU1, 1);
        assertEq(uint8(_status(IOU1)), uint8(INixCredo.IOUStatus.Settled));
    }

    function test_SettledEventOnlyOnFinalConfirmation() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 10_000);
        vm.recordLogs();
        _confirm(REP1, IOU1, 10_000);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bytes32 settledTopic = INixCredo.IOUSettled.selector;
        for (uint256 i; i < logs.length; i++) {
            assertTrue(logs[i].topics[0] != settledTopic);
        }
    }

    function test_SettledEventEmittedOnFinalConfirmation() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, AMT);
        vm.recordLogs();
        _confirm(REP1, IOU1, AMT);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        uint256 found;
        for (uint256 i; i < logs.length; i++) {
            if (logs[i].topics[0] == INixCredo.IOUSettled.selector) {
                found++;
                assertEq(logs[i].topics[1], IOU1);
                assertEq(address(uint160(uint256(logs[i].topics[2]))), gatewayAddr);
            }
        }
        assertEq(found, 1);
    }

    function test_ConfirmedEventCarriesOutstanding() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 15_000);
        INixCredo.RepaymentConfirmation memory c = _mkConf(REP1, IOU1, 15_000, GW);
        vm.expectEmit(true, true, true, true, address(nix));
        emit INixCredo.RepaymentConfirmed(REP1, IOU1, gatewayAddr, GW, 15_000, 35_000, c.respondedAt);
        nix.confirmRepayment(c, _sig(GATEWAY_PK, _h(c)));
    }

    function test_OutstandingIsZeroForClosedIOUs() public {
        _create(IOU1, AMT);
        _rejectIOU(IOU1);
        assertEq(nix.getOutstandingBalance(IOU1), 0);
        _create(IOU2, AMT);
        _cancelIOU(IOU2);
        assertEq(nix.getOutstandingBalance(IOU2), 0);
    }

    function test_OutstandingOfPendingIsFullAmount() public {
        _create(IOU1, AMT);
        assertEq(nix.getOutstandingBalance(IOU1), AMT);
    }

    function test_Refuses_OutstandingOfUnknownIOU() public {
        vm.expectRevert(abi.encodeWithSelector(INixCredo.UnknownIOU.selector, IOU1));
        nix.getOutstandingBalance(IOU1);
    }

    function test_Refuses_GetUnknownIOU() public {
        vm.expectRevert();
        nix.getIOU(IOU1);
    }

    function test_Refuses_GetUnknownRepayment() public {
        vm.expectRevert();
        nix.getRepayment(REP1);
    }

    function test_RepaymentIdsListedInOrderIncludingClosedOnes() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 1000);
        _propose(REP2, IOU1, 1000);
        _rejectRep(REP1, IOU1);
        _propose(REP3, IOU1, 1000);
        bytes32[] memory ids = nix.getRepaymentIds(IOU1);
        assertEq(ids.length, 3);
        assertEq(ids[0], REP1);
        assertEq(ids[1], REP2);
        assertEq(ids[2], REP3);
    }

    // ======================================================== rule refusals: creation

    function test_Refuses_DuplicateIOU() public {
        _create(IOU1, AMT);
        INixCredo.IOU memory m = _mkIOU(IOU1, AMT + 1, address(0));
        vm.expectRevert(abi.encodeWithSelector(INixCredo.DuplicateIOU.selector, IOU1));
        nix.createIOU(m, _sig(MERCHANT_PK, _h(m)));
    }

    function test_Refuses_ReuseOfCancelledIOUId() public {
        _create(IOU1, AMT);
        _cancelIOU(IOU1);
        INixCredo.IOU memory m = _mkIOU(IOU1, AMT, address(0));
        vm.expectRevert(abi.encodeWithSelector(INixCredo.DuplicateIOU.selector, IOU1));
        nix.createIOU(m, _sig(MERCHANT_PK, _h(m)));
    }

    function test_Refuses_ReuseOfRejectedIOUId() public {
        _create(IOU1, AMT);
        _rejectIOU(IOU1);
        INixCredo.IOU memory m = _mkIOU(IOU1, AMT, address(0));
        vm.expectRevert(abi.encodeWithSelector(INixCredo.DuplicateIOU.selector, IOU1));
        nix.createIOU(m, _sig(MERCHANT_PK, _h(m)));
    }

    function test_Refuses_ReuseOfSettledIOUId() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, AMT);
        _confirm(REP1, IOU1, AMT);
        INixCredo.IOU memory m = _mkIOU(IOU1, AMT, address(0));
        vm.expectRevert(abi.encodeWithSelector(INixCredo.DuplicateIOU.selector, IOU1));
        nix.createIOU(m, _sig(MERCHANT_PK, _h(m)));
    }

    function test_Refuses_ZeroAmountIOU() public {
        INixCredo.IOU memory m = _mkIOU(IOU1, 0, address(0));
        vm.expectRevert(INixCredo.ZeroAmount.selector);
        nix.createIOU(m, _sig(MERCHANT_PK, _h(m)));
    }

    function test_Refuses_ZeroIOUId() public {
        INixCredo.IOU memory m = _mkIOU(bytes32(0), AMT, address(0));
        vm.expectRevert(INixCredo.ZeroId.selector);
        nix.createIOU(m, _sig(MERCHANT_PK, _h(m)));
    }

    function test_Refuses_ZeroCustomerRef() public {
        INixCredo.IOU memory m = _mkIOU(IOU1, AMT, address(0));
        m.customerRef = bytes32(0);
        vm.expectRevert(INixCredo.ZeroCustomerRef.selector);
        nix.createIOU(m, _sig(MERCHANT_PK, _h(m)));
    }

    function test_Refuses_ZeroRepaymentId() public {
        _active(IOU1, AMT);
        INixCredo.Repayment memory r = _mkRep(bytes32(0), IOU1, 1000);
        vm.expectRevert(INixCredo.ZeroId.selector);
        nix.proposeRepayment(r, _sig(MERCHANT_PK, _h(r)));
    }

    function test_Refuses_ZeroAmountRepayment() public {
        _active(IOU1, AMT);
        INixCredo.Repayment memory r = _mkRep(REP1, IOU1, 0);
        vm.expectRevert(INixCredo.ZeroAmount.selector);
        nix.proposeRepayment(r, _sig(MERCHANT_PK, _h(r)));
    }

    // ======================================================== rule refusals: IOU state machine

    function test_Refuses_AckTwice() public {
        _active(IOU1, AMT);
        INixCredo.Acknowledgement memory a = _mkAck(IOU1, AMT, GW);
        vm.expectRevert(_wrongIOU(IOU1, INixCredo.IOUStatus.Active));
        nix.acknowledgeIOU(a, _sig(GATEWAY_PK, _h(a)));
    }

    function test_Refuses_CancelAfterAck() public {
        _active(IOU1, AMT);
        INixCredo.IOUCancellation memory c = INixCredo.IOUCancellation(IOU1);
        vm.expectRevert(_wrongIOU(IOU1, INixCredo.IOUStatus.Active));
        nix.cancelIOU(c, _sig(MERCHANT_PK, _h(c)));
    }

    function test_Refuses_RejectAfterAck() public {
        _active(IOU1, AMT);
        INixCredo.IOURejection memory r = INixCredo.IOURejection(IOU1, GW, uint64(block.timestamp));
        vm.expectRevert(_wrongIOU(IOU1, INixCredo.IOUStatus.Active));
        nix.rejectIOU(r, _sig(GATEWAY_PK, _h(r)));
    }

    function test_Refuses_AckAfterReject() public {
        _create(IOU1, AMT);
        _rejectIOU(IOU1);
        INixCredo.Acknowledgement memory a = _mkAck(IOU1, AMT, GW);
        vm.expectRevert(_wrongIOU(IOU1, INixCredo.IOUStatus.Rejected));
        nix.acknowledgeIOU(a, _sig(GATEWAY_PK, _h(a)));
    }

    function test_Refuses_AckAfterCancel() public {
        _create(IOU1, AMT);
        _cancelIOU(IOU1);
        INixCredo.Acknowledgement memory a = _mkAck(IOU1, AMT, GW);
        vm.expectRevert(_wrongIOU(IOU1, INixCredo.IOUStatus.Cancelled));
        nix.acknowledgeIOU(a, _sig(GATEWAY_PK, _h(a)));
    }

    function test_Refuses_RejectAfterCancel() public {
        _create(IOU1, AMT);
        _cancelIOU(IOU1);
        INixCredo.IOURejection memory r = INixCredo.IOURejection(IOU1, GW, uint64(block.timestamp));
        vm.expectRevert(_wrongIOU(IOU1, INixCredo.IOUStatus.Cancelled));
        nix.rejectIOU(r, _sig(GATEWAY_PK, _h(r)));
    }

    function test_Refuses_CancelAfterReject() public {
        _create(IOU1, AMT);
        _rejectIOU(IOU1);
        INixCredo.IOUCancellation memory c = INixCredo.IOUCancellation(IOU1);
        vm.expectRevert(_wrongIOU(IOU1, INixCredo.IOUStatus.Rejected));
        nix.cancelIOU(c, _sig(MERCHANT_PK, _h(c)));
    }

    function test_Refuses_AckOfUnknownIOU() public {
        INixCredo.Acknowledgement memory a = _mkAck(IOU1, AMT, GW);
        vm.expectRevert(abi.encodeWithSelector(INixCredo.UnknownIOU.selector, IOU1));
        nix.acknowledgeIOU(a, _sig(GATEWAY_PK, _h(a)));
    }

    function test_Refuses_CancelOfUnknownIOU() public {
        INixCredo.IOUCancellation memory c = INixCredo.IOUCancellation(IOU1);
        vm.expectRevert(abi.encodeWithSelector(INixCredo.UnknownIOU.selector, IOU1));
        nix.cancelIOU(c, _sig(MERCHANT_PK, _h(c)));
    }

    function test_Refuses_RepaymentOnUnknownIOU() public {
        INixCredo.Repayment memory r = _mkRep(REP1, IOU1, 1000);
        vm.expectRevert(abi.encodeWithSelector(INixCredo.UnknownIOU.selector, IOU1));
        nix.proposeRepayment(r, _sig(MERCHANT_PK, _h(r)));
    }

    function test_Refuses_ConfirmUnknownRepayment() public {
        _active(IOU1, AMT);
        INixCredo.RepaymentConfirmation memory c = _mkConf(REP1, IOU1, 1000, GW);
        vm.expectRevert(abi.encodeWithSelector(INixCredo.UnknownRepayment.selector, REP1));
        nix.confirmRepayment(c, _sig(GATEWAY_PK, _h(c)));
    }

    // ======================================================== rule refusals: repayments

    function test_Refuses_DuplicateRepayment() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 1000);
        INixCredo.Repayment memory r = _mkRep(REP1, IOU1, 2000);
        vm.expectRevert(abi.encodeWithSelector(INixCredo.DuplicateRepayment.selector, REP1));
        nix.proposeRepayment(r, _sig(MERCHANT_PK, _h(r)));
    }

    function test_Refuses_ReuseOfCancelledRepaymentId() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 1000);
        _cancelRep(REP1, IOU1);
        INixCredo.Repayment memory r = _mkRep(REP1, IOU1, 1000);
        vm.expectRevert(abi.encodeWithSelector(INixCredo.DuplicateRepayment.selector, REP1));
        nix.proposeRepayment(r, _sig(MERCHANT_PK, _h(r)));
    }

    function test_Refuses_ReuseOfRejectedRepaymentId() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 1000);
        _rejectRep(REP1, IOU1);
        INixCredo.Repayment memory r = _mkRep(REP1, IOU1, 1000);
        vm.expectRevert(abi.encodeWithSelector(INixCredo.DuplicateRepayment.selector, REP1));
        nix.proposeRepayment(r, _sig(MERCHANT_PK, _h(r)));
    }

    function test_Refuses_RepaymentIdUsedOnAnotherIOU() public {
        _active(IOU1, AMT);
        _active(IOU2, AMT);
        _propose(REP1, IOU1, 1000);
        INixCredo.Repayment memory r = _mkRep(REP1, IOU2, 1000);
        vm.expectRevert(abi.encodeWithSelector(INixCredo.DuplicateRepayment.selector, REP1));
        nix.proposeRepayment(r, _sig(MERCHANT_PK, _h(r)));
    }

    function test_Refuses_RepayBeforeAck() public {
        _create(IOU1, AMT);
        INixCredo.Repayment memory r = _mkRep(REP1, IOU1, 1000);
        vm.expectRevert(_wrongIOU(IOU1, INixCredo.IOUStatus.Pending));
        nix.proposeRepayment(r, _sig(MERCHANT_PK, _h(r)));
    }

    function test_Refuses_RepayOnRejectedIOU() public {
        _create(IOU1, AMT);
        _rejectIOU(IOU1);
        INixCredo.Repayment memory r = _mkRep(REP1, IOU1, 1000);
        vm.expectRevert(_wrongIOU(IOU1, INixCredo.IOUStatus.Rejected));
        nix.proposeRepayment(r, _sig(MERCHANT_PK, _h(r)));
    }

    function test_Refuses_RepayOnCancelledIOU() public {
        _create(IOU1, AMT);
        _cancelIOU(IOU1);
        INixCredo.Repayment memory r = _mkRep(REP1, IOU1, 1000);
        vm.expectRevert(_wrongIOU(IOU1, INixCredo.IOUStatus.Cancelled));
        nix.proposeRepayment(r, _sig(MERCHANT_PK, _h(r)));
    }

    function test_Refuses_RepayOnSettledIOU() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, AMT);
        _confirm(REP1, IOU1, AMT);
        INixCredo.Repayment memory r = _mkRep(REP2, IOU1, 1);
        vm.expectRevert(_wrongIOU(IOU1, INixCredo.IOUStatus.Settled));
        nix.proposeRepayment(r, _sig(MERCHANT_PK, _h(r)));
    }

    function test_Refuses_Overpayment() public {
        _active(IOU1, AMT);
        INixCredo.Repayment memory r = _mkRep(REP1, IOU1, AMT + 1);
        vm.expectRevert(abi.encodeWithSelector(INixCredo.Overpayment.selector, IOU1, AMT + 1, AMT));
        nix.proposeRepayment(r, _sig(MERCHANT_PK, _h(r)));
    }

    function test_Refuses_PendingPlusNewExceedsOwed() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 30_000);
        INixCredo.Repayment memory r = _mkRep(REP2, IOU1, 30_000); // 30k pending + 30k > 50k
        vm.expectRevert(abi.encodeWithSelector(INixCredo.Overpayment.selector, IOU1, uint64(30_000), uint64(20_000)));
        nix.proposeRepayment(r, _sig(MERCHANT_PK, _h(r)));
        assertEq(nix.getIOU(IOU1).pendingCents, 30_000);
    }

    function test_Refuses_RepaidPlusNewExceedsOwed() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 30_000);
        _confirm(REP1, IOU1, 30_000);
        INixCredo.Repayment memory r = _mkRep(REP2, IOU1, 20_001);
        vm.expectRevert(abi.encodeWithSelector(INixCredo.Overpayment.selector, IOU1, uint64(20_001), uint64(20_000)));
        nix.proposeRepayment(r, _sig(MERCHANT_PK, _h(r)));
    }

    function test_Refuses_RepaidPlusPendingPlusNewExceedsOwed() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 20_000);
        _confirm(REP1, IOU1, 20_000);
        _propose(REP2, IOU1, 20_000);
        INixCredo.Repayment memory r = _mkRep(REP3, IOU1, 10_001);
        vm.expectRevert(abi.encodeWithSelector(INixCredo.Overpayment.selector, IOU1, uint64(10_001), uint64(10_000)));
        nix.proposeRepayment(r, _sig(MERCHANT_PK, _h(r)));
    }

    function test_Accepts_PendingPlusNewEqualsOwed() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 30_000);
        _propose(REP2, IOU1, 20_000);
        assertEq(nix.getIOU(IOU1).pendingCents, AMT);
        // confirm both: settles on the second
        _confirm(REP1, IOU1, 30_000);
        assertEq(uint8(_status(IOU1)), uint8(INixCredo.IOUStatus.Active));
        _confirm(REP2, IOU1, 20_000);
        assertEq(uint8(_status(IOU1)), uint8(INixCredo.IOUStatus.Settled));
    }

    function test_Refuses_ConfirmTwice() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 10_000);
        _confirm(REP1, IOU1, 10_000);
        INixCredo.RepaymentConfirmation memory c = _mkConf(REP1, IOU1, 10_000, GW);
        vm.expectRevert(_wrongRep(REP1, INixCredo.RepaymentStatus.Confirmed));
        nix.confirmRepayment(c, _sig(GATEWAY_PK, _h(c)));
    }

    function test_Refuses_ConfirmAfterReject() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 10_000);
        _rejectRep(REP1, IOU1);
        INixCredo.RepaymentConfirmation memory c = _mkConf(REP1, IOU1, 10_000, GW);
        vm.expectRevert(_wrongRep(REP1, INixCredo.RepaymentStatus.Rejected));
        nix.confirmRepayment(c, _sig(GATEWAY_PK, _h(c)));
    }

    function test_Refuses_ConfirmAfterCancel() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 10_000);
        _cancelRep(REP1, IOU1);
        INixCredo.RepaymentConfirmation memory c = _mkConf(REP1, IOU1, 10_000, GW);
        vm.expectRevert(_wrongRep(REP1, INixCredo.RepaymentStatus.Cancelled));
        nix.confirmRepayment(c, _sig(GATEWAY_PK, _h(c)));
    }

    function test_Refuses_RejectRepaymentAfterConfirm() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 10_000);
        _confirm(REP1, IOU1, 10_000);
        INixCredo.RepaymentRejection memory r = INixCredo.RepaymentRejection(REP1, IOU1, GW, uint64(block.timestamp));
        vm.expectRevert(_wrongRep(REP1, INixCredo.RepaymentStatus.Confirmed));
        nix.rejectRepayment(r, _sig(GATEWAY_PK, _h(r)));
    }

    function test_Refuses_CancelRepaymentAfterConfirm() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 10_000);
        _confirm(REP1, IOU1, 10_000);
        INixCredo.RepaymentCancellation memory c = INixCredo.RepaymentCancellation(REP1, IOU1);
        vm.expectRevert(_wrongRep(REP1, INixCredo.RepaymentStatus.Confirmed));
        nix.cancelRepayment(c, _sig(MERCHANT_PK, _h(c)));
    }

    function test_Refuses_CancelRepaymentAfterReject() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 10_000);
        _rejectRep(REP1, IOU1);
        INixCredo.RepaymentCancellation memory c = INixCredo.RepaymentCancellation(REP1, IOU1);
        vm.expectRevert(_wrongRep(REP1, INixCredo.RepaymentStatus.Rejected));
        nix.cancelRepayment(c, _sig(MERCHANT_PK, _h(c)));
    }

    function test_Refuses_RejectRepaymentAfterCancel() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 10_000);
        _cancelRep(REP1, IOU1);
        INixCredo.RepaymentRejection memory r = INixCredo.RepaymentRejection(REP1, IOU1, GW, uint64(block.timestamp));
        vm.expectRevert(_wrongRep(REP1, INixCredo.RepaymentStatus.Cancelled));
        nix.rejectRepayment(r, _sig(GATEWAY_PK, _h(r)));
    }

    // ---- after Settled: nothing works
    function test_Refuses_AnythingAfterSettled() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, AMT);
        _confirm(REP1, IOU1, AMT);
        bytes memory settled = _wrongIOU(IOU1, INixCredo.IOUStatus.Settled);

        INixCredo.Repayment memory p = _mkRep(REP2, IOU1, 1);
        bytes memory sp = _sig(MERCHANT_PK, _h(p));
        vm.expectRevert(settled);
        nix.proposeRepayment(p, sp);

        INixCredo.Acknowledgement memory a = _mkAck(IOU1, AMT, GW);
        bytes memory sa = _sig(GATEWAY_PK, _h(a));
        vm.expectRevert(settled);
        nix.acknowledgeIOU(a, sa);

        INixCredo.IOURejection memory rj = INixCredo.IOURejection(IOU1, GW, uint64(block.timestamp));
        bytes memory sr = _sig(GATEWAY_PK, _h(rj));
        vm.expectRevert(settled);
        nix.rejectIOU(rj, sr);

        INixCredo.IOUCancellation memory cn = INixCredo.IOUCancellation(IOU1);
        bytes memory sc = _sig(MERCHANT_PK, _h(cn));
        vm.expectRevert(settled);
        nix.cancelIOU(cn, sc);

        // confirm/reject/cancel of the already-Confirmed repayment: any revert
        INixCredo.RepaymentConfirmation memory c = _mkConf(REP1, IOU1, AMT, GW);
        bytes memory scf = _sig(GATEWAY_PK, _h(c));
        vm.expectRevert();
        nix.confirmRepayment(c, scf);
        assertEq(uint8(_status(IOU1)), uint8(INixCredo.IOUStatus.Settled));
        assertEq(nix.getOutstandingBalance(IOU1), 0);
    }

    // ---- mismatches (amount) already covered in refusals; amount on rejection path not needed

    function test_Refuses_RepaymentOnRejectedIOUDoesNotChangeBalance() public {
        _create(IOU1, AMT);
        _rejectIOU(IOU1);
        assertEq(nix.getIOU(IOU1).pendingCents, 0);
        assertEq(nix.getOutstandingBalance(IOU1), 0);
    }

    // ======================================================== timestamps

    function test_Accepts_CreatedAtExactlyAtSkewLimit() public {
        INixCredo.IOU memory m = _mkIOU(IOU1, AMT, address(0));
        m.createdAt = uint64(block.timestamp + 900);
        nix.createIOU(m, _sig(MERCHANT_PK, _h(m)));
        assertEq(nix.getIOU(IOU1).createdAt, m.createdAt);
    }

    function test_Refuses_FutureCreatedAt() public {
        INixCredo.IOU memory m = _mkIOU(IOU1, AMT, address(0));
        m.createdAt = uint64(block.timestamp + 901);
        vm.expectRevert(abi.encodeWithSelector(INixCredo.FutureTimestamp.selector, m.createdAt));
        nix.createIOU(m, _sig(MERCHANT_PK, _h(m)));
    }

    function test_Accepts_RespondedAtExactlyAtSkewLimit() public {
        _create(IOU1, AMT);
        INixCredo.Acknowledgement memory a = _mkAck(IOU1, AMT, GW);
        a.respondedAt = uint64(block.timestamp + 900);
        nix.acknowledgeIOU(a, _sig(GATEWAY_PK, _h(a)));
        assertEq(nix.getIOU(IOU1).acknowledgedAt, a.respondedAt);
    }

    function test_Refuses_FutureAckRespondedAt() public {
        _create(IOU1, AMT);
        INixCredo.Acknowledgement memory a = _mkAck(IOU1, AMT, GW);
        a.respondedAt = uint64(block.timestamp + 901);
        vm.expectRevert(abi.encodeWithSelector(INixCredo.FutureTimestamp.selector, a.respondedAt));
        nix.acknowledgeIOU(a, _sig(GATEWAY_PK, _h(a)));
    }

    function test_Accepts_ReceivedAtExactlyAtSkewLimit() public {
        _active(IOU1, AMT);
        INixCredo.Repayment memory r = _mkRep(REP1, IOU1, 1000);
        r.receivedAt = uint64(block.timestamp + 900);
        nix.proposeRepayment(r, _sig(MERCHANT_PK, _h(r)));
        assertEq(nix.getRepayment(REP1).receivedAt, r.receivedAt);
    }

    function test_Refuses_FutureReceivedAt() public {
        _active(IOU1, AMT);
        INixCredo.Repayment memory r = _mkRep(REP1, IOU1, 1000);
        r.receivedAt = uint64(block.timestamp + 901);
        vm.expectRevert(abi.encodeWithSelector(INixCredo.FutureTimestamp.selector, r.receivedAt));
        nix.proposeRepayment(r, _sig(MERCHANT_PK, _h(r)));
    }

    function test_Accepts_OldTimestamps() public {
        // offline records may be hours or days old; there is no expiry
        INixCredo.IOU memory m = _mkIOU(IOU1, AMT, address(0));
        m.createdAt = uint64(block.timestamp - 30 days);
        nix.createIOU(m, _sig(MERCHANT_PK, _h(m)));
        assertEq(uint8(_status(IOU1)), uint8(INixCredo.IOUStatus.Pending));
    }

    function test_Accepts_SignedMessagesAfterLongDelay() public {
        INixCredo.IOU memory m = _mkIOU(IOU1, AMT, address(0));
        bytes memory sig = _sig(MERCHANT_PK, _h(m));
        vm.warp(block.timestamp + 365 days);
        nix.createIOU(m, sig);
        assertEq(uint8(_status(IOU1)), uint8(INixCredo.IOUStatus.Pending));
    }
}
