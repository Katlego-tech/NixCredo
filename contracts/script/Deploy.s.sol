// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {NixCredo} from "../src/NixCredo.sol";

contract Deploy is Script {
    function run() external returns (NixCredo nix) {
        address gatewayAddress = vm.envAddress("GATEWAY_ADDRESS");
        vm.startBroadcast();
        nix = new NixCredo(gatewayAddress);
        vm.stopBroadcast();
        console.log("NixCredo deployed at", address(nix));
        console.log("gateway", gatewayAddress);
    }
}
