// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {INixCredo} from "../src/INixCredo.sol";

/// @notice Sends the first two records to a deployed NixCredo: a synthetic R500.00 IOU signed by a
///         fresh merchant key (createIOU), then the gateway's acknowledgement of it (acknowledgeIOU).
///         The relayer key pays the fees; the contract never checks who sends.
/// Env: NIXCREDO_ADDRESS, RELAYER_PRIVATE_KEY, GATEWAY_PRIVATE_KEY. Keys are read from the
///      environment by forge, never passed on the command line.
contract FirstRecords is Script {
    bytes32 private constant T_IOU = keccak256(
        "IOU(bytes32 iouId,address merchant,bytes32 customerRef,address customerKey,uint64 amountCents,bytes32 detailsHash,uint64 createdAt)"
    );
    bytes32 private constant T_ACK =
        keccak256("Acknowledgement(bytes32 iouId,uint64 amountCents,uint8 ackType,uint64 respondedAt)");
    bytes32 private constant T_DOMAIN =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");

    uint64 private constant AMOUNT_CENTS = 50_000; // R500.00

    function run() external {
        INixCredo nix = INixCredo(vm.envAddress("NIXCREDO_ADDRESS"));
        uint256 relayerPk = vm.envUint("RELAYER_PRIVATE_KEY");
        uint256 gatewayPk = vm.envUint("GATEWAY_PRIVATE_KEY");
        require(vm.addr(gatewayPk) == nix.gateway(), "GATEWAY_PRIVATE_KEY is not the contract's gateway");

        // Fresh, single-use ids and a throwaway merchant key: this is a synthetic demo record.
        bytes32 seed = keccak256(abi.encode(block.timestamp, block.prevrandao, address(nix), vm.addr(relayerPk)));
        uint256 merchantPk = uint256(keccak256(abi.encode(seed, "merchant"))) % type(uint248).max + 1;
        bytes32 domain = keccak256(
            abi.encode(T_DOMAIN, keccak256("NixCredo"), keccak256("1"), block.chainid, address(nix))
        );

        (INixCredo.IOU memory iou, bytes memory merchantSig) = _iou(seed, merchantPk, domain);
        (INixCredo.Acknowledgement memory ack, bytes memory gatewaySig) = _ack(iou, gatewayPk, domain);

        vm.startBroadcast(relayerPk);
        nix.createIOU(iou, merchantSig);
        nix.acknowledgeIOU(ack, gatewaySig);
        vm.stopBroadcast();

        require(nix.getIOU(iou.iouId).status == INixCredo.IOUStatus.Active, "IOU is not Active after acknowledgement");
        console.log("iouId");
        console.logBytes32(iou.iouId);
    }

    function _iou(bytes32 seed, uint256 merchantPk, bytes32 domain)
        private
        view
        returns (INixCredo.IOU memory iou, bytes memory sig)
    {
        iou = INixCredo.IOU({
            iouId: keccak256(abi.encode(seed, "iou")),
            merchant: vm.addr(merchantPk),
            customerRef: keccak256(abi.encode(seed, "customerRef")),
            customerKey: address(0),
            amountCents: AMOUNT_CENTS,
            detailsHash: bytes32(0),
            createdAt: uint64(block.timestamp)
        });
        sig = _sign(
            merchantPk,
            domain,
            keccak256(
                abi.encode(
                    T_IOU, iou.iouId, iou.merchant, iou.customerRef, iou.customerKey, iou.amountCents,
                    iou.detailsHash, iou.createdAt
                )
            )
        );
    }

    function _ack(INixCredo.IOU memory iou, uint256 gatewayPk, bytes32 domain)
        private
        view
        returns (INixCredo.Acknowledgement memory ack, bytes memory sig)
    {
        ack = INixCredo.Acknowledgement({
            iouId: iou.iouId,
            amountCents: iou.amountCents,
            ackType: INixCredo.AckType.GatewayAttested,
            respondedAt: uint64(block.timestamp)
        });
        sig = _sign(
            gatewayPk,
            domain,
            keccak256(abi.encode(T_ACK, ack.iouId, ack.amountCents, uint8(ack.ackType), ack.respondedAt))
        );
    }

    function _sign(uint256 pk, bytes32 domain, bytes32 structHash) private pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, keccak256(abi.encodePacked("\x19\x01", domain, structHash)));
        return abi.encodePacked(r, s, v);
    }
}
