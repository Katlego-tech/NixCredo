// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {NixCredo} from "../src/NixCredo.sol";
import {INixCredo} from "../src/INixCredo.sol";

contract SmokeTest is Test {
    NixCredo nix;
    uint256 merchantPk = 0xA11CE;
    uint256 gatewayPk = 0xB0B;
    address merchant;
    address gw;

    function setUp() public {
        vm.warp(1_795_860_000);
        merchant = vm.addr(merchantPk);
        gw = vm.addr(gatewayPk);
        nix = new NixCredo(gw);
    }

    function _sign(uint256 pk, bytes32 structHash) internal view returns (bytes memory) {
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", _domainSeparator(), structHash));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    function _domainSeparator() internal view returns (bytes32) {
        (, string memory name, string memory version, uint256 chainId, address verifying,,) = nix.eip712Domain();
        return keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256(bytes(name)),
                keccak256(bytes(version)),
                chainId,
                verifying
            )
        );
    }

    function _propose(bytes32 iouId, bytes32 repId, uint64 amount) internal {
        INixCredo.Repayment memory rep = INixCredo.Repayment(repId, iouId, amount, uint64(block.timestamp));
        bytes32 h = keccak256(
            abi.encode(
                keccak256("Repayment(bytes32 repaymentId,bytes32 iouId,uint64 amountCents,uint64 receivedAt)"),
                rep.repaymentId, rep.iouId, rep.amountCents, rep.receivedAt
            )
        );
        nix.proposeRepayment(rep, _sign(merchantPk, h));
    }

    function _confirm(bytes32 iouId, bytes32 repId, uint64 amount) internal {
        INixCredo.RepaymentConfirmation memory c = INixCredo.RepaymentConfirmation(
            repId, iouId, amount, INixCredo.AckType.GatewayAttested, uint64(block.timestamp)
        );
        bytes32 h = keccak256(
            abi.encode(
                keccak256(
                    "RepaymentConfirmation(bytes32 repaymentId,bytes32 iouId,uint64 amountCents,uint8 ackType,uint64 respondedAt)"
                ),
                c.repaymentId, c.iouId, c.amountCents, uint8(c.ackType), c.respondedAt
            )
        );
        nix.confirmRepayment(c, _sign(gatewayPk, h));
    }

    function test_happyPath() public {
        bytes32 iouId = keccak256("iou-1");
        INixCredo.IOU memory iou = INixCredo.IOU(
            iouId, merchant, keccak256("customer-ref"), address(0), 50_000, bytes32(0), uint64(block.timestamp)
        );
        bytes32 h = keccak256(
            abi.encode(
                keccak256(
                    "IOU(bytes32 iouId,address merchant,bytes32 customerRef,address customerKey,uint64 amountCents,bytes32 detailsHash,uint64 createdAt)"
                ),
                iou.iouId, iou.merchant, iou.customerRef, iou.customerKey, iou.amountCents, iou.detailsHash, iou.createdAt
            )
        );
        vm.prank(address(0xDEAD)); // any relayer
        nix.createIOU(iou, _sign(merchantPk, h));
        assertEq(uint8(nix.getIOU(iouId).status), uint8(INixCredo.IOUStatus.Pending));

        INixCredo.Acknowledgement memory ack =
            INixCredo.Acknowledgement(iouId, 50_000, INixCredo.AckType.GatewayAttested, uint64(block.timestamp));
        h = keccak256(
            abi.encode(
                keccak256("Acknowledgement(bytes32 iouId,uint64 amountCents,uint8 ackType,uint64 respondedAt)"),
                ack.iouId, ack.amountCents, uint8(ack.ackType), ack.respondedAt
            )
        );
        nix.acknowledgeIOU(ack, _sign(gatewayPk, h));
        assertEq(uint8(nix.getIOU(iouId).status), uint8(INixCredo.IOUStatus.Active));
        assertEq(nix.getOutstandingBalance(iouId), 50_000);

        _propose(iouId, keccak256("rep-1"), 20_000);
        assertEq(nix.getIOU(iouId).pendingCents, 20_000);
        _confirm(iouId, keccak256("rep-1"), 20_000);
        assertEq(nix.getOutstandingBalance(iouId), 30_000);

        _propose(iouId, keccak256("rep-2"), 30_000);
        _confirm(iouId, keccak256("rep-2"), 30_000);

        INixCredo.IOURecord memory rec = nix.getIOU(iouId);
        assertEq(uint8(rec.status), uint8(INixCredo.IOUStatus.Settled));
        assertEq(rec.repaidCents, 50_000);
        assertEq(rec.pendingCents, 0);
        assertEq(rec.closedAt, uint64(block.timestamp));
        assertEq(nix.getOutstandingBalance(iouId), 0);
        assertEq(nix.getRepaymentIds(iouId).length, 2);
    }
}
