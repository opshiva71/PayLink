// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script, console} from "forge-std/Script.sol";
import {PayLinkPayment} from "../PayLinkPayment.sol";

/// @title DeployPayLinkMainnet
/// @notice Arc Mainnet (chain 5042) deployment of PayLinkPayment from YOUR wallet.
/// @dev Deliberately strict and separate from the generic testnet script:
///        - refuses to run on any chain other than 5042;
///        - has NO default admin and NO default tokens (both must be provided);
///        - refuses the shared Arc Studio platform wallet as admin;
///        - refuses zero, duplicate, code-less or non-ERC-20 token addresses;
///        - never reads a private key from the environment. Sign with a Foundry keystore
///          (`--account <name>`) or a hardware wallet.
///      Without `--broadcast`, Foundry only SIMULATES: nothing is sent and no address is consumed.
///      The contract address is created by the deployment itself and printed at the end.
///      It is never hard-coded here, and it is always different from every token address.
///
///      Required env:
///        PAYLINK_ADMIN   address that receives every admin role (use a multisig if you can)
///        PAYLINK_TOKENS  comma-separated ERC-20 addresses to approve (taken from Arc's published list)
///
///      Dry run (no transaction):
///        forge script contracts/script/DeployPayLinkMainnet.s.sol --rpc-url https://rpc.mainnet.arc.io
///      Real deployment (YOU run this, outside Arc Studio):
///        forge script contracts/script/DeployPayLinkMainnet.s.sol --rpc-url https://rpc.mainnet.arc.io \
///          --account <keystore-name> --broadcast
contract DeployPayLinkMainnet is Script {
    uint256 internal constant ARC_MAINNET_CHAIN_ID = 5042;
    uint256 internal constant MAX_TOKENS = 20;
    /// @dev Shared testnet-only wallet used by Arc Studio's built-in deploy tool. It must never administer a mainnet contract.
    address internal constant SHARED_PLATFORM_WALLET = 0x5B12Ce46C7194aD57d143bC22847224047b1Ef42;

    error WrongChain(uint256 actual);
    error ZeroAdmin();
    error SharedPlatformWalletAsAdmin();
    error NoTokens();
    error TooManyTokens(uint256 count);
    error ZeroToken(uint256 index);
    error DuplicateToken(address token);
    error TokenHasNoCode(address token);
    error TokenDecimalsInvalid(address token);
    error AdminIsToken(address token);
    error ContractEqualsToken(address token);
    error DeploymentFailed();

    function run() external returns (PayLinkPayment deployed) {
        address admin = vm.envAddress("PAYLINK_ADMIN");
        address[] memory tokens = vm.envAddress("PAYLINK_TOKENS", ",");
        validate(admin, tokens);

        console.log("Arc Mainnet chain id:", block.chainid);
        console.log("Admin (all roles):", admin);
        for (uint256 i; i < tokens.length; ++i) {
            console.log("Approved token:", tokens[i]);
        }

        vm.startBroadcast();
        deployed = new PayLinkPayment(admin, tokens);
        vm.stopBroadcast();

        // Post-conditions: a real contract, and never the same address as a token.
        if (address(deployed).code.length == 0) revert DeploymentFailed();
        for (uint256 i; i < tokens.length; ++i) {
            if (tokens[i] == address(deployed)) revert ContractEqualsToken(tokens[i]);
        }

        console.log("PayLinkPayment deployed at:", address(deployed));
        console.log("Next: record this address and the deployment block, then run the preflight checker.");
    }

    /// @notice Every input check, exposed so tests and a dry run exercise exactly the same logic.
    function validate(address admin, address[] memory tokens) public view {
        if (block.chainid != ARC_MAINNET_CHAIN_ID) revert WrongChain(block.chainid);
        if (admin == address(0)) revert ZeroAdmin();
        if (admin == SHARED_PLATFORM_WALLET) revert SharedPlatformWalletAsAdmin();
        if (tokens.length == 0) revert NoTokens();
        if (tokens.length > MAX_TOKENS) revert TooManyTokens(tokens.length);

        for (uint256 i; i < tokens.length; ++i) {
            address token = tokens[i];
            if (token == address(0)) revert ZeroToken(i);
            if (token == admin) revert AdminIsToken(token);
            if (token.code.length == 0) revert TokenHasNoCode(token);
            for (uint256 j; j < i; ++j) {
                if (tokens[j] == token) revert DuplicateToken(token);
            }
            (bool ok, bytes memory data) = token.staticcall(abi.encodeWithSignature("decimals()"));
            if (!ok || data.length < 32) revert TokenDecimalsInvalid(token);
            uint256 decimals = abi.decode(data, (uint256));
            if (decimals == 0 || decimals > 18) revert TokenDecimalsInvalid(token);
        }
    }
}
