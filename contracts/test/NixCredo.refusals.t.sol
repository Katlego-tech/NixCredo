// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {INixCredo} from "../src/INixCredo.sol";
import {NixCredoTestBase} from "./NixCredoTestBase.sol";

/// Signature and replay refusals. Each test is one attack.
contract NixCredoRefusalsTest is NixCredoTestBase {
    uint64 constant AMT = 50_000;
    INixCredo.AckType constant GW = INixCredo.AckType.GatewayAttested;
    INixCredo.AckType constant CS = INixCredo.AckType.CustomerSigned;

    // ======================================================== signature attacks

    function test_Refuses_RelayerChangesAmount() public {
        INixCredo.IOU memory m = _mkIOU(IOU1, AMT, address(0));
        bytes memory sig = _sig(MERCHANT_PK, _h(m));
        m.amountCents = AMT + 10_000; // relayer inflates the amount after signing
        _expectMismatchAny();
        nix.createIOU(m, sig);
    }

    function test_Refuses_RelayerChangesRepaymentAmount() public {
        _active(IOU1, AMT);
        INixCredo.Repayment memory r = _mkRep(REP1, IOU1, 10_000);
        bytes memory sig = _sig(MERCHANT_PK, _h(r));
        r.amountCents = 20_000;
        _expectMismatchAny();
        nix.proposeRepayment(r, sig);
    }

    function test_Refuses_RelayerChangesCustomerRef() public {
        INixCredo.IOU memory m = _mkIOU(IOU1, AMT, address(0));
        bytes memory sig = _sig(MERCHANT_PK, _h(m));
        m.customerRef = keccak256("someone else");
        _expectMismatchAny();
        nix.createIOU(m, sig);
    }

    function test_Refuses_RelayerChangesCreatedAt() public {
        INixCredo.IOU memory m = _mkIOU(IOU1, AMT, address(0));
        bytes memory sig = _sig(MERCHANT_PK, _h(m));
        m.createdAt = m.createdAt - 1;
        _expectMismatchAny();
        nix.createIOU(m, sig);
    }

    function test_Refuses_AcknowledgementAmountChanged() public {
        _create(IOU1, AMT);
        INixCredo.Acknowledgement memory a = _mkAck(IOU1, AMT, GW);
        bytes memory sig = _sig(GATEWAY_PK, _h(a));
        a.amountCents = AMT - 1;
        vm.expectRevert(abi.encodeWithSelector(INixCredo.AmountMismatch.selector, AMT, AMT - 1));
        nix.acknowledgeIOU(a, sig);
    }

    function test_Refuses_ConfirmationAmountChanged() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 20_000);
        INixCredo.RepaymentConfirmation memory c = _mkConf(REP1, IOU1, 20_000, GW);
        bytes memory sig = _sig(GATEWAY_PK, _h(c));
        c.amountCents = 10_000;
        vm.expectRevert(abi.encodeWithSelector(INixCredo.AmountMismatch.selector, uint64(20_000), uint64(10_000)));
        nix.confirmRepayment(c, sig);
    }

    function test_Refuses_ConfirmationSignedForWrongAmount() public {
        // gateway signs 10_000 for a repayment of 20_000: message is consistent with its signature but not the record
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 20_000);
        INixCredo.RepaymentConfirmation memory c = _mkConf(REP1, IOU1, 10_000, GW);
        bytes memory sig = _sig(GATEWAY_PK, _h(c));
        vm.expectRevert(abi.encodeWithSelector(INixCredo.AmountMismatch.selector, uint64(20_000), uint64(10_000)));
        nix.confirmRepayment(c, sig);
    }

    function test_Refuses_CreateSignedByOtherKey() public {
        INixCredo.IOU memory m = _mkIOU(IOU1, AMT, address(0));
        _expectMismatch(merchant, attacker);
        nix.createIOU(m, _sig(ATTACKER_PK, _h(m)));
    }

    function test_Refuses_CreateSignedByGateway() public {
        INixCredo.IOU memory m = _mkIOU(IOU1, AMT, address(0));
        _expectMismatch(merchant, gatewayAddr);
        nix.createIOU(m, _sig(GATEWAY_PK, _h(m)));
    }

    function test_Refuses_AckSignedByMerchant() public {
        _create(IOU1, AMT);
        INixCredo.Acknowledgement memory a = _mkAck(IOU1, AMT, GW);
        _expectMismatch(gatewayAddr, merchant);
        nix.acknowledgeIOU(a, _sig(MERCHANT_PK, _h(a)));
    }

    function test_Refuses_AckSignedByAttacker() public {
        _create(IOU1, AMT);
        INixCredo.Acknowledgement memory a = _mkAck(IOU1, AMT, GW);
        _expectMismatch(gatewayAddr, attacker);
        nix.acknowledgeIOU(a, _sig(ATTACKER_PK, _h(a)));
    }

    function test_Refuses_AckSignedByRelayer() public {
        _create(IOU1, AMT);
        INixCredo.Acknowledgement memory a = _mkAck(IOU1, AMT, GW);
        bytes memory sig = _sig(RELAYER_PK, _h(a));
        _expectMismatch(gatewayAddr, relayer);
        vm.prank(relayer);
        nix.acknowledgeIOU(a, sig);
    }

    function test_Refuses_AckWithAckTypeNone() public {
        _create(IOU1, AMT);
        INixCredo.Acknowledgement memory a = _mkAck(IOU1, AMT, INixCredo.AckType.None);
        vm.expectRevert(abi.encodeWithSelector(INixCredo.AckTypeNotAllowed.selector, INixCredo.AckType.None));
        nix.acknowledgeIOU(a, _sig(GATEWAY_PK, _h(a)));
    }

    function test_Refuses_RejectionWithAckTypeNone() public {
        _create(IOU1, AMT);
        INixCredo.IOURejection memory r = INixCredo.IOURejection(IOU1, INixCredo.AckType.None, uint64(block.timestamp));
        vm.expectRevert(abi.encodeWithSelector(INixCredo.AckTypeNotAllowed.selector, INixCredo.AckType.None));
        nix.rejectIOU(r, _sig(GATEWAY_PK, _h(r)));
    }

    function test_Refuses_ConfirmationWithAckTypeNone() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 1000);
        INixCredo.RepaymentConfirmation memory c = _mkConf(REP1, IOU1, 1000, INixCredo.AckType.None);
        vm.expectRevert(abi.encodeWithSelector(INixCredo.AckTypeNotAllowed.selector, INixCredo.AckType.None));
        nix.confirmRepayment(c, _sig(GATEWAY_PK, _h(c)));
    }

    function test_Refuses_CustomerSignedWhenIOUHasNoCustomerKey() public {
        _create(IOU1, AMT); // customerKey = 0
        INixCredo.Acknowledgement memory a = _mkAck(IOU1, AMT, CS);
        vm.expectRevert(abi.encodeWithSelector(INixCredo.AckTypeNotAllowed.selector, CS));
        nix.acknowledgeIOU(a, _sig(CUSTOMER_PK, _h(a)));
    }

    function test_Refuses_CustomerSignedRepaymentConfirmationWithNoCustomerKey() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 1000);
        INixCredo.RepaymentConfirmation memory c = _mkConf(REP1, IOU1, 1000, CS);
        vm.expectRevert(abi.encodeWithSelector(INixCredo.AckTypeNotAllowed.selector, CS));
        nix.confirmRepayment(c, _sig(CUSTOMER_PK, _h(c)));
    }

    function test_Refuses_CustomerSignedAckSignedByGateway() public {
        _createWithCustomerKey(IOU1, AMT);
        INixCredo.Acknowledgement memory a = _mkAck(IOU1, AMT, CS);
        _expectMismatch(customer, gatewayAddr);
        nix.acknowledgeIOU(a, _sig(GATEWAY_PK, _h(a)));
    }

    function test_Refuses_GatewayAttestedAckSignedByCustomer() public {
        _createWithCustomerKey(IOU1, AMT);
        INixCredo.Acknowledgement memory a = _mkAck(IOU1, AMT, GW);
        _expectMismatch(gatewayAddr, customer);
        nix.acknowledgeIOU(a, _sig(CUSTOMER_PK, _h(a)));
    }

    function test_Refuses_CustomerSignedAckSignedByAttacker() public {
        _createWithCustomerKey(IOU1, AMT);
        INixCredo.Acknowledgement memory a = _mkAck(IOU1, AMT, CS);
        _expectMismatch(customer, attacker);
        nix.acknowledgeIOU(a, _sig(ATTACKER_PK, _h(a)));
    }

    function test_Refuses_CustomerSignedRejectionSignedByGateway() public {
        _createWithCustomerKey(IOU1, AMT);
        INixCredo.IOURejection memory r = INixCredo.IOURejection(IOU1, CS, uint64(block.timestamp));
        _expectMismatch(customer, gatewayAddr);
        nix.rejectIOU(r, _sig(GATEWAY_PK, _h(r)));
    }

    function test_Refuses_GatewayAttestedRejectionSignedByCustomer() public {
        _createWithCustomerKey(IOU1, AMT);
        INixCredo.IOURejection memory r = INixCredo.IOURejection(IOU1, GW, uint64(block.timestamp));
        _expectMismatch(gatewayAddr, customer);
        nix.rejectIOU(r, _sig(CUSTOMER_PK, _h(r)));
    }

    function test_Refuses_CustomerSignedConfirmationSignedByGateway() public {
        _createWithCustomerKey(IOU1, AMT);
        INixCredo.Acknowledgement memory a = _mkAck(IOU1, AMT, CS);
        nix.acknowledgeIOU(a, _sig(CUSTOMER_PK, _h(a)));
        _propose(REP1, IOU1, 1000);
        INixCredo.RepaymentConfirmation memory c = _mkConf(REP1, IOU1, 1000, CS);
        _expectMismatch(customer, gatewayAddr);
        nix.confirmRepayment(c, _sig(GATEWAY_PK, _h(c)));
    }

    function test_Refuses_GatewayAttestedConfirmationSignedByCustomer() public {
        _createWithCustomerKey(IOU1, AMT);
        _ack(IOU1, AMT);
        _propose(REP1, IOU1, 1000);
        INixCredo.RepaymentConfirmation memory c = _mkConf(REP1, IOU1, 1000, GW);
        _expectMismatch(gatewayAddr, customer);
        nix.confirmRepayment(c, _sig(CUSTOMER_PK, _h(c)));
    }

    function test_Refuses_ConfirmationSignedByMerchant() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 1000);
        INixCredo.RepaymentConfirmation memory c = _mkConf(REP1, IOU1, 1000, GW);
        _expectMismatch(gatewayAddr, merchant);
        nix.confirmRepayment(c, _sig(MERCHANT_PK, _h(c)));
    }

    function test_Refuses_ConfirmationSignedByAttacker() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 1000);
        INixCredo.RepaymentConfirmation memory c = _mkConf(REP1, IOU1, 1000, GW);
        _expectMismatch(gatewayAddr, attacker);
        nix.confirmRepayment(c, _sig(ATTACKER_PK, _h(c)));
    }

    function test_Refuses_IOURejectionSignedByMerchant() public {
        _create(IOU1, AMT);
        INixCredo.IOURejection memory r = INixCredo.IOURejection(IOU1, GW, uint64(block.timestamp));
        _expectMismatch(gatewayAddr, merchant);
        nix.rejectIOU(r, _sig(MERCHANT_PK, _h(r)));
    }

    function test_Refuses_RepaymentRejectionSignedByAttacker() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 1000);
        INixCredo.RepaymentRejection memory r = INixCredo.RepaymentRejection(REP1, IOU1, GW, uint64(block.timestamp));
        _expectMismatch(gatewayAddr, attacker);
        nix.rejectRepayment(r, _sig(ATTACKER_PK, _h(r)));
    }

    function test_Refuses_RepaymentRejectionSignedByMerchant() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 1000);
        INixCredo.RepaymentRejection memory r = INixCredo.RepaymentRejection(REP1, IOU1, GW, uint64(block.timestamp));
        _expectMismatch(gatewayAddr, merchant);
        nix.rejectRepayment(r, _sig(MERCHANT_PK, _h(r)));
    }

    function test_Refuses_CancelIOUSignedByNonMerchant() public {
        _create(IOU1, AMT);
        INixCredo.IOUCancellation memory c = INixCredo.IOUCancellation(IOU1);
        _expectMismatch(merchant, attacker);
        nix.cancelIOU(c, _sig(ATTACKER_PK, _h(c)));
    }

    function test_Refuses_CancelIOUSignedByGateway() public {
        _create(IOU1, AMT);
        INixCredo.IOUCancellation memory c = INixCredo.IOUCancellation(IOU1);
        _expectMismatch(merchant, gatewayAddr);
        nix.cancelIOU(c, _sig(GATEWAY_PK, _h(c)));
    }

    function test_Refuses_CancelRepaymentSignedByNonMerchant() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 1000);
        INixCredo.RepaymentCancellation memory c = INixCredo.RepaymentCancellation(REP1, IOU1);
        _expectMismatch(merchant, attacker);
        nix.cancelRepayment(c, _sig(ATTACKER_PK, _h(c)));
    }

    function test_Refuses_ProposeRepaymentSignedByNonMerchant() public {
        _active(IOU1, AMT);
        INixCredo.Repayment memory r = _mkRep(REP1, IOU1, 1000);
        _expectMismatch(merchant, attacker);
        nix.proposeRepayment(r, _sig(ATTACKER_PK, _h(r)));
    }

    function test_Refuses_ProposeRepaymentSignedByGateway() public {
        _active(IOU1, AMT);
        INixCredo.Repayment memory r = _mkRep(REP1, IOU1, 1000);
        _expectMismatch(merchant, gatewayAddr);
        nix.proposeRepayment(r, _sig(GATEWAY_PK, _h(r)));
    }

    function test_Refuses_IOUWithMerchantFieldOfAnotherKey() public {
        // attacker names the real merchant but signs with own key
        INixCredo.IOU memory m = _mkIOU(IOU1, AMT, address(0));
        _expectMismatch(merchant, attacker);
        nix.createIOU(m, _sig(ATTACKER_PK, _h(m)));
    }

    function test_Refuses_SignatureForOtherContract() public {
        INixCredo.IOU memory m = _mkIOU(IOU1, AMT, address(0));
        bytes memory sig = _sigAt(MERCHANT_PK, _h(m), block.chainid, address(0xDEAD));
        _expectMismatchAny();
        nix.createIOU(m, sig);
    }

    function test_Refuses_SignatureForOtherChainId() public {
        INixCredo.IOU memory m = _mkIOU(IOU1, AMT, address(0));
        bytes memory sig = _sigAt(MERCHANT_PK, _h(m), 43113, address(nix)); // Fuji; tests run on chain 31337
        assertTrue(block.chainid != 43113);
        _expectMismatchAny();
        nix.createIOU(m, sig);
    }

    function test_Refuses_AckSignedForOtherContract() public {
        _create(IOU1, AMT);
        INixCredo.Acknowledgement memory a = _mkAck(IOU1, AMT, GW);
        bytes memory sig = _sigAt(GATEWAY_PK, _h(a), block.chainid, address(0xBEEF));
        _expectMismatchAny();
        nix.acknowledgeIOU(a, sig);
    }

    function test_Refuses_ConfirmationSignedForOtherChainId() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 1000);
        INixCredo.RepaymentConfirmation memory c = _mkConf(REP1, IOU1, 1000, GW);
        bytes memory sig = _sigAt(GATEWAY_PK, _h(c), block.chainid + 1, address(nix));
        _expectMismatchAny();
        nix.confirmRepayment(c, sig);
    }

    function test_Refuses_SignatureWithWrongDomainName() public {
        INixCredo.IOU memory m = _mkIOU(IOU1, AMT, address(0));
        bytes32 badSep = keccak256(abi.encode(T_DOMAIN, keccak256("Other"), keccak256("1"), block.chainid, address(nix)));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(MERCHANT_PK, keccak256(abi.encodePacked("\x19\x01", badSep, _h(m))));
        _expectMismatchAny();
        nix.createIOU(m, abi.encodePacked(r, s, v));
    }

    function test_Refuses_AckReplayedOnOtherIOU() public {
        _create(IOU1, AMT);
        _create(IOU2, AMT);
        INixCredo.Acknowledgement memory a = _mkAck(IOU1, AMT, GW);
        bytes memory sig = _sig(GATEWAY_PK, _h(a));
        nix.acknowledgeIOU(a, sig);
        a.iouId = IOU2;
        _expectMismatchAny();
        nix.acknowledgeIOU(a, sig);
        assertEq(uint8(_status(IOU2)), uint8(INixCredo.IOUStatus.Pending));
    }

    function test_Refuses_RejectionReplayedOnOtherIOU() public {
        _create(IOU1, AMT);
        _create(IOU2, AMT);
        INixCredo.IOURejection memory r = INixCredo.IOURejection(IOU1, GW, uint64(block.timestamp));
        bytes memory sig = _sig(GATEWAY_PK, _h(r));
        nix.rejectIOU(r, sig);
        r.iouId = IOU2;
        _expectMismatchAny();
        nix.rejectIOU(r, sig);
    }

    function test_Refuses_CancellationReplayedOnOtherIOU() public {
        _create(IOU1, AMT);
        _create(IOU2, AMT);
        INixCredo.IOUCancellation memory c = INixCredo.IOUCancellation(IOU1);
        bytes memory sig = _sig(MERCHANT_PK, _h(c));
        nix.cancelIOU(c, sig);
        c.iouId = IOU2;
        _expectMismatchAny();
        nix.cancelIOU(c, sig);
    }

    function test_Refuses_ConfirmationReusedForDifferentRepayment() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 10_000);
        _propose(REP2, IOU1, 10_000); // same amount, same IOU: only the id differs
        INixCredo.RepaymentConfirmation memory c = _mkConf(REP1, IOU1, 10_000, GW);
        bytes memory sig = _sig(GATEWAY_PK, _h(c));
        nix.confirmRepayment(c, sig);
        c.repaymentId = REP2;
        _expectMismatchAny();
        nix.confirmRepayment(c, sig);
        assertEq(uint8(_rstatus(REP2)), uint8(INixCredo.RepaymentStatus.Proposed));
    }

    function test_Refuses_RepaymentRejectionReusedForDifferentRepayment() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 10_000);
        _propose(REP2, IOU1, 10_000);
        INixCredo.RepaymentRejection memory r = INixCredo.RepaymentRejection(REP1, IOU1, GW, uint64(block.timestamp));
        bytes memory sig = _sig(GATEWAY_PK, _h(r));
        nix.rejectRepayment(r, sig);
        r.repaymentId = REP2;
        _expectMismatchAny();
        nix.rejectRepayment(r, sig);
    }

    function test_Refuses_RepaymentCancellationReusedForDifferentRepayment() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 10_000);
        _propose(REP2, IOU1, 10_000);
        INixCredo.RepaymentCancellation memory c = INixCredo.RepaymentCancellation(REP1, IOU1);
        bytes memory sig = _sig(MERCHANT_PK, _h(c));
        nix.cancelRepayment(c, sig);
        c.repaymentId = REP2;
        _expectMismatchAny();
        nix.cancelRepayment(c, sig);
    }

    function test_Refuses_ProposalReplayedWithNewId() public {
        _active(IOU1, AMT);
        INixCredo.Repayment memory r = _mkRep(REP1, IOU1, 10_000);
        bytes memory sig = _sig(MERCHANT_PK, _h(r));
        nix.proposeRepayment(r, sig);
        r.repaymentId = REP2;
        _expectMismatchAny();
        nix.proposeRepayment(r, sig);
    }

    // ======================================================== malformed signatures

    function test_Refuses_SignatureTooShort() public {
        INixCredo.IOU memory m = _mkIOU(IOU1, AMT, address(0));
        bytes memory sig = _sig(MERCHANT_PK, _h(m));
        bytes memory shortSig = new bytes(64);
        for (uint256 i; i < 64; i++) shortSig[i] = sig[i];
        vm.expectRevert(INixCredo.InvalidSignature.selector);
        nix.createIOU(m, shortSig);
    }

    function test_Refuses_EmptySignature() public {
        INixCredo.IOU memory m = _mkIOU(IOU1, AMT, address(0));
        vm.expectRevert(INixCredo.InvalidSignature.selector);
        nix.createIOU(m, "");
    }

    function test_Refuses_SignatureTooLong() public {
        INixCredo.IOU memory m = _mkIOU(IOU1, AMT, address(0));
        bytes memory sig = abi.encodePacked(_sig(MERCHANT_PK, _h(m)), bytes1(0x00));
        vm.expectRevert(INixCredo.InvalidSignature.selector);
        nix.createIOU(m, sig);
    }

    function test_Refuses_GarbageSignature() public {
        INixCredo.IOU memory m = _mkIOU(IOU1, AMT, address(0));
        vm.expectRevert(INixCredo.InvalidSignature.selector);
        nix.createIOU(m, new bytes(65)); // r = s = 0, v = 0
    }

    function test_Refuses_HighSSignature() public {
        INixCredo.IOU memory m = _mkIOU(IOU1, AMT, address(0));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(MERCHANT_PK, _digestAt(_h(m), block.chainid, address(nix)));
        uint256 n = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141;
        bytes32 highS = bytes32(n - uint256(s));
        uint8 flippedV = v == 27 ? 28 : 27;
        // the same signer's malleated twin signature
        vm.expectRevert(INixCredo.InvalidSignature.selector);
        nix.createIOU(m, abi.encodePacked(r, highS, flippedV));
    }

    function test_Accepts_LowSOriginalOfHighSTwin() public {
        INixCredo.IOU memory m = _mkIOU(IOU1, AMT, address(0));
        nix.createIOU(m, _sig(MERCHANT_PK, _h(m)));
        assertEq(uint8(_status(IOU1)), uint8(INixCredo.IOUStatus.Pending));
    }

    // ======================================================== replay of every message type

    function test_Refuses_ReplayedCreate() public {
        INixCredo.IOU memory m = _mkIOU(IOU1, AMT, address(0));
        bytes memory sig = _sig(MERCHANT_PK, _h(m));
        nix.createIOU(m, sig);
        vm.expectRevert(abi.encodeWithSelector(INixCredo.DuplicateIOU.selector, IOU1));
        nix.createIOU(m, sig);
    }

    function test_Refuses_ReplayedAcknowledgement() public {
        _create(IOU1, AMT);
        INixCredo.Acknowledgement memory a = _mkAck(IOU1, AMT, GW);
        bytes memory sig = _sig(GATEWAY_PK, _h(a));
        nix.acknowledgeIOU(a, sig);
        vm.expectRevert(abi.encodeWithSelector(INixCredo.WrongIOUStatus.selector, IOU1, INixCredo.IOUStatus.Active));
        nix.acknowledgeIOU(a, sig);
    }

    function test_Refuses_ReplayedIOURejection() public {
        _create(IOU1, AMT);
        INixCredo.IOURejection memory r = INixCredo.IOURejection(IOU1, GW, uint64(block.timestamp));
        bytes memory sig = _sig(GATEWAY_PK, _h(r));
        nix.rejectIOU(r, sig);
        vm.expectRevert(abi.encodeWithSelector(INixCredo.WrongIOUStatus.selector, IOU1, INixCredo.IOUStatus.Rejected));
        nix.rejectIOU(r, sig);
    }

    function test_Refuses_ReplayedIOUCancellation() public {
        _create(IOU1, AMT);
        INixCredo.IOUCancellation memory c = INixCredo.IOUCancellation(IOU1);
        bytes memory sig = _sig(MERCHANT_PK, _h(c));
        nix.cancelIOU(c, sig);
        vm.expectRevert(abi.encodeWithSelector(INixCredo.WrongIOUStatus.selector, IOU1, INixCredo.IOUStatus.Cancelled));
        nix.cancelIOU(c, sig);
    }

    function test_Refuses_ReplayedRepaymentProposal() public {
        _active(IOU1, AMT);
        INixCredo.Repayment memory r = _mkRep(REP1, IOU1, 10_000);
        bytes memory sig = _sig(MERCHANT_PK, _h(r));
        nix.proposeRepayment(r, sig);
        vm.expectRevert(abi.encodeWithSelector(INixCredo.DuplicateRepayment.selector, REP1));
        nix.proposeRepayment(r, sig);
        assertEq(nix.getIOU(IOU1).pendingCents, 10_000);
    }

    function test_Refuses_ReplayedRepaymentConfirmation() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 10_000);
        INixCredo.RepaymentConfirmation memory c = _mkConf(REP1, IOU1, 10_000, GW);
        bytes memory sig = _sig(GATEWAY_PK, _h(c));
        nix.confirmRepayment(c, sig);
        vm.expectRevert(
            abi.encodeWithSelector(INixCredo.WrongRepaymentStatus.selector, REP1, INixCredo.RepaymentStatus.Confirmed)
        );
        nix.confirmRepayment(c, sig);
        assertEq(nix.getIOU(IOU1).repaidCents, 10_000);
    }

    function test_Refuses_ReplayedRepaymentRejection() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 10_000);
        INixCredo.RepaymentRejection memory r = INixCredo.RepaymentRejection(REP1, IOU1, GW, uint64(block.timestamp));
        bytes memory sig = _sig(GATEWAY_PK, _h(r));
        nix.rejectRepayment(r, sig);
        vm.expectRevert(
            abi.encodeWithSelector(INixCredo.WrongRepaymentStatus.selector, REP1, INixCredo.RepaymentStatus.Rejected)
        );
        nix.rejectRepayment(r, sig);
    }

    function test_Refuses_ReplayedRepaymentCancellation() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 10_000);
        INixCredo.RepaymentCancellation memory c = INixCredo.RepaymentCancellation(REP1, IOU1);
        bytes memory sig = _sig(MERCHANT_PK, _h(c));
        nix.cancelRepayment(c, sig);
        vm.expectRevert(
            abi.encodeWithSelector(INixCredo.WrongRepaymentStatus.selector, REP1, INixCredo.RepaymentStatus.Cancelled)
        );
        nix.cancelRepayment(c, sig);
    }

    function test_Refuses_ReplayedFinalConfirmationAfterSettled() public {
        // ambiguous in the spec which error wins (repayment Confirmed vs IOU Settled): any revert is acceptable
        _active(IOU1, AMT);
        _propose(REP1, IOU1, AMT);
        INixCredo.RepaymentConfirmation memory c = _mkConf(REP1, IOU1, AMT, GW);
        bytes memory sig = _sig(GATEWAY_PK, _h(c));
        nix.confirmRepayment(c, sig);
        vm.expectRevert();
        nix.confirmRepayment(c, sig);
        assertEq(nix.getIOU(IOU1).repaidCents, AMT);
    }

    // ======================================================== mismatched ids

    function test_Refuses_ConfirmWithWrongIouId() public {
        _active(IOU1, AMT);
        _active(IOU2, AMT);
        _propose(REP1, IOU1, 10_000);
        INixCredo.RepaymentConfirmation memory c = _mkConf(REP1, IOU2, 10_000, GW);
        vm.expectPartialRevert(INixCredo.IOUMismatch.selector);
        nix.confirmRepayment(c, _sig(GATEWAY_PK, _h(c)));
    }

    function test_Refuses_RejectRepaymentWithWrongIouId() public {
        _active(IOU1, AMT);
        _active(IOU2, AMT);
        _propose(REP1, IOU1, 10_000);
        INixCredo.RepaymentRejection memory r = INixCredo.RepaymentRejection(REP1, IOU2, GW, uint64(block.timestamp));
        vm.expectPartialRevert(INixCredo.IOUMismatch.selector);
        nix.rejectRepayment(r, _sig(GATEWAY_PK, _h(r)));
    }

    function test_Refuses_CancelRepaymentWithWrongIouId() public {
        _active(IOU1, AMT);
        _active(IOU2, AMT);
        _propose(REP1, IOU1, 10_000);
        INixCredo.RepaymentCancellation memory c = INixCredo.RepaymentCancellation(REP1, IOU2);
        vm.expectPartialRevert(INixCredo.IOUMismatch.selector);
        nix.cancelRepayment(c, _sig(MERCHANT_PK, _h(c)));
    }

    // ======================================================== relayer identity

    function test_RelayerIdentityIrrelevant() public {
        address[3] memory senders = [relayer, attacker, address(0x1234)];
        INixCredo.IOU memory m = _mkIOU(IOU1, AMT, address(0));
        vm.prank(senders[0]);
        nix.createIOU(m, _sig(MERCHANT_PK, _h(m)));

        INixCredo.Acknowledgement memory a = _mkAck(IOU1, AMT, GW);
        vm.prank(senders[1]);
        nix.acknowledgeIOU(a, _sig(GATEWAY_PK, _h(a)));

        INixCredo.Repayment memory r = _mkRep(REP1, IOU1, 1000);
        vm.prank(senders[2]);
        nix.proposeRepayment(r, _sig(MERCHANT_PK, _h(r)));

        INixCredo.RepaymentConfirmation memory c = _mkConf(REP1, IOU1, 1000, GW);
        vm.prank(merchant); // even the merchant themselves may submit the gateway's signed confirmation
        nix.confirmRepayment(c, _sig(GATEWAY_PK, _h(c)));
        assertEq(nix.getIOU(IOU1).repaidCents, 1000);
    }
}
