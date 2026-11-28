// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script, console} from "forge-std/Script.sol";
import {PayLinkPayment} from "../PayLinkPayment.sol";

/// @notice Deploys PayLinkPayment from YOUR wallet.
/// @dev Required env: PAYLINK_ADMIN (receives all admin roles) and PAYLINK_TOKENS (comma-separated ERC-20 addresses).
///      Sign with a Foundry keystore (`--account <name>`), never a raw key on the command line.
///      Example (testnet):
///        forge script contracts/script/DeployPayLink.s.sol --rpc-url https://rpc.testnet.arc.io --account <keystore> --broadcast
contract DeployPayLink is Script {
    function run() external returns (PayLinkPayment deployed) {
        address admin = vm.envAddress("PAYLINK_ADMIN");
        address[] memory tokens = vm.envAddress("PAYLINK_TOKENS", ",");
        require(admin != address(0), "PAYLINK_ADMIN is zero");
        require(tokens.length > 0, "PAYLINK_TOKENS is empty");

        vm.startBroadcast();
        deployed = new PayLinkPayment(admin, tokens);
        vm.stopBroadcast();

        console.log("PayLinkPayment deployed at", address(deployed));
        console.log("chainid", block.chainid);
    }
}
