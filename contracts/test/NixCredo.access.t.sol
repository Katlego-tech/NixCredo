// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {INixCredo} from "../src/INixCredo.sol";
import {NixCredoTestBase} from "./NixCredoTestBase.sol";

/// Owner-only gateway rotation. Written from the spec, independent of the contract source.
contract NixCredoAccessTest is NixCredoTestBase {
    uint64 constant AMT = 50_000;
    uint256 constant NEW_GATEWAY_PK = 0x9E7A11;

    address internal newGw;

    function setUp() public override {
        super.setUp();
        newGw = vm.addr(NEW_GATEWAY_PK);
    }

    function _owner() internal view returns (address) {
        return Ownable(address(nix)).owner();
    }

    // ======================================================== ownership

    function test_OwnerIsDeployer() public view {
        assertEq(_owner(), address(this));
    }

    // ======================================================== setGateway: success

    function test_SetGatewayByOwnerUpdatesAndEmits() public {
        assertEq(nix.gateway(), gatewayAddr);

        vm.expectEmit(true, true, false, true, address(nix));
        emit INixCredo.GatewayUpdated(gatewayAddr, newGw);
        nix.setGateway(newGw);

        assertEq(nix.gateway(), newGw);
    }

    // ======================================================== setGateway: refusals

    function test_RevertWhen_SetGatewayByNonOwner() public {
        address random = makeAddr("random");
        vm.prank(random);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, random));
        nix.setGateway(newGw);
        assertEq(nix.gateway(), gatewayAddr);
    }

    function test_RevertWhen_SetGatewayByMerchant() public {
        vm.prank(merchant);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, merchant));
        nix.setGateway(newGw);
        assertEq(nix.gateway(), gatewayAddr);
    }

    function test_RevertWhen_SetGatewayByGatewayItself() public {
        vm.prank(gatewayAddr);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, gatewayAddr));
        nix.setGateway(newGw);
        assertEq(nix.gateway(), gatewayAddr);
    }

    function test_RevertWhen_SetGatewayZero() public {
        vm.expectRevert(INixCredo.ZeroAddress.selector);
        nix.setGateway(address(0));
        assertEq(nix.gateway(), gatewayAddr);
    }

    function test_RevertWhen_NonOwnerSetsGatewayZero_OwnerCheckComesFirst() public {
        address random = makeAddr("random");
        vm.prank(random);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, random));
        nix.setGateway(address(0));
    }

    function testFuzz_RevertWhen_NonOwnerSetsGateway(address caller) public {
        vm.assume(caller != address(this));
        vm.prank(caller);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, caller));
        nix.setGateway(newGw);
        assertEq(nix.gateway(), gatewayAddr);
    }

    // ======================================================== effect on signatures

    function test_RevertWhen_OldGatewaySignsAfterRotation() public {
        _create(IOU1, AMT);
        nix.setGateway(newGw);

        INixCredo.Acknowledgement memory a = _mkAck(IOU1, AMT, INixCredo.AckType.GatewayAttested);
        bytes memory sig = _sig(GATEWAY_PK, _h(a)); // old gateway key
        _expectMismatch(newGw, gatewayAddr);
        nix.acknowledgeIOU(a, sig);

        assertEq(uint8(_status(IOU1)), uint8(INixCredo.IOUStatus.Pending));
    }

    function test_NewGatewaySignsAfterRotation() public {
        _create(IOU1, AMT);
        nix.setGateway(newGw);

        INixCredo.Acknowledgement memory a = _mkAck(IOU1, AMT, INixCredo.AckType.GatewayAttested);
        nix.acknowledgeIOU(a, _sig(NEW_GATEWAY_PK, _h(a)));
        assertEq(uint8(_status(IOU1)), uint8(INixCredo.IOUStatus.Active));
        assertEq(nix.getOutstandingBalance(IOU1), AMT);

        _propose(REP1, IOU1, 20_000);
        INixCredo.RepaymentConfirmation memory c = _mkConf(REP1, IOU1, 20_000, INixCredo.AckType.GatewayAttested);
        nix.confirmRepayment(c, _sig(NEW_GATEWAY_PK, _h(c)));

        assertEq(uint8(_rstatus(REP1)), uint8(INixCredo.RepaymentStatus.Confirmed));
        assertEq(nix.getOutstandingBalance(IOU1), AMT - 20_000);
        assertEq(nix.getIOU(IOU1).repaidCents, 20_000);
    }

    function test_RevertWhen_OldGatewayConfirmsRepaymentAfterRotation() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 20_000);
        nix.setGateway(newGw);

        INixCredo.RepaymentConfirmation memory c = _mkConf(REP1, IOU1, 20_000, INixCredo.AckType.GatewayAttested);
        bytes memory sig = _sig(GATEWAY_PK, _h(c));
        _expectMismatch(newGw, gatewayAddr);
        nix.confirmRepayment(c, sig);

        assertEq(uint8(_rstatus(REP1)), uint8(INixCredo.RepaymentStatus.Proposed));
    }

    function test_RecordsUnchangedByRotation() public {
        _active(IOU1, AMT);
        _propose(REP1, IOU1, 20_000);
        _confirm(REP1, IOU1, 20_000);

        INixCredo.IOURecord memory beforeIou = nix.getIOU(IOU1);
        INixCredo.RepaymentRecord memory beforeRep = nix.getRepayment(REP1);
        uint64 beforeOutstanding = nix.getOutstandingBalance(IOU1);
        bytes32[] memory beforeIds = nix.getRepaymentIds(IOU1);

        nix.setGateway(newGw);

        INixCredo.IOURecord memory afterIou = nix.getIOU(IOU1);
        INixCredo.RepaymentRecord memory afterRep = nix.getRepayment(REP1);

        assertEq(afterIou.merchant, beforeIou.merchant);
        assertEq(afterIou.customerKey, beforeIou.customerKey);
        assertEq(afterIou.customerRef, beforeIou.customerRef);
        assertEq(afterIou.detailsHash, beforeIou.detailsHash);
        assertEq(afterIou.amountCents, beforeIou.amountCents);
        assertEq(afterIou.repaidCents, beforeIou.repaidCents);
        assertEq(afterIou.pendingCents, beforeIou.pendingCents);
        assertEq(afterIou.createdAt, beforeIou.createdAt);
        assertEq(afterIou.recordedAt, beforeIou.recordedAt);
        assertEq(afterIou.acknowledgedAt, beforeIou.acknowledgedAt);
        assertEq(afterIou.closedAt, beforeIou.closedAt);
        assertEq(uint8(afterIou.status), uint8(beforeIou.status));
        assertEq(uint8(afterIou.ackType), uint8(beforeIou.ackType));

        assertEq(afterRep.iouId, beforeRep.iouId);
        assertEq(afterRep.amountCents, beforeRep.amountCents);
        assertEq(afterRep.receivedAt, beforeRep.receivedAt);
        assertEq(afterRep.recordedAt, beforeRep.recordedAt);
        assertEq(afterRep.respondedAt, beforeRep.respondedAt);
        assertEq(uint8(afterRep.status), uint8(beforeRep.status));
        assertEq(uint8(afterRep.ackType), uint8(beforeRep.ackType));

        assertEq(nix.getOutstandingBalance(IOU1), beforeOutstanding);
        bytes32[] memory afterIds = nix.getRepaymentIds(IOU1);
        assertEq(afterIds.length, beforeIds.length);
        assertEq(afterIds[0], beforeIds[0]);
    }

    // ======================================================== ownership lifecycle

    function test_RevertWhen_SetGatewayAfterRenounce() public {
        Ownable(address(nix)).renounceOwnership();
        assertEq(_owner(), address(0));

        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, address(this)));
        nix.setGateway(newGw);
        assertEq(nix.gateway(), gatewayAddr);
    }

    function test_TransferOwnershipMovesTheRight() public {
        address nextOwner = makeAddr("nextOwner");
        Ownable(address(nix)).transferOwnership(nextOwner);
        assertEq(_owner(), nextOwner);

        // old owner can no longer rotate
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, address(this)));
        nix.setGateway(newGw);
        assertEq(nix.gateway(), gatewayAddr);

        // new owner can
        vm.prank(nextOwner);
        nix.setGateway(newGw);
        assertEq(nix.gateway(), newGw);
    }
}
