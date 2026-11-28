// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {DeployPayLinkMainnet} from "../script/DeployPayLinkMainnet.s.sol";
import {PayLinkPayment} from "../PayLinkPayment.sol";
import {MockToken, NotAToken} from "./PayLinkMocks.sol";

/// Exercises the Mainnet deployment script on a local chain. Nothing here touches a real network.
contract DeployPayLinkMainnetTest is Test {
    DeployPayLinkMainnet internal script;
    MockToken internal usdc;
    MockToken internal eurc;
    address internal admin = makeAddr("mainnet-admin");
    address internal constant SHARED = 0x5B12Ce46C7194aD57d143bC22847224047b1Ef42;

    function setUp() public {
        vm.chainId(5042);
        script = new DeployPayLinkMainnet();
        usdc = new MockToken("USD Coin", "USDC", 6);
        eurc = new MockToken("Euro Coin", "EURC", 6);
    }

    function _one() internal view returns (address[] memory t) {
        t = new address[](1);
        t[0] = address(usdc);
    }

    function test_validInputsPass() public view {
        script.validate(admin, _one());
    }

    function test_refusesAnyChainOtherThanArcMainnet() public {
        uint256[3] memory wrong = [uint256(1), 5042002, 8453];
        for (uint256 i; i < wrong.length; ++i) {
            vm.chainId(wrong[i]);
            vm.expectRevert(abi.encodeWithSelector(DeployPayLinkMainnet.WrongChain.selector, wrong[i]));
            script.validate(admin, _one());
        }
    }

    function test_refusesZeroAdmin() public {
        vm.expectRevert(DeployPayLinkMainnet.ZeroAdmin.selector);
        script.validate(address(0), _one());
    }

    function test_refusesSharedPlatformWalletAsAdmin() public {
        vm.expectRevert(DeployPayLinkMainnet.SharedPlatformWalletAsAdmin.selector);
        script.validate(SHARED, _one());
    }

    function test_refusesEmptyTokenList() public {
        vm.expectRevert(DeployPayLinkMainnet.NoTokens.selector);
        script.validate(admin, new address[](0));
    }

    function test_refusesTooManyTokens() public {
        address[] memory t = new address[](21);
        vm.expectRevert(abi.encodeWithSelector(DeployPayLinkMainnet.TooManyTokens.selector, 21));
        script.validate(admin, t);
    }

    function test_refusesZeroToken() public {
        address[] memory t = new address[](2);
        t[0] = address(usdc);
        vm.expectRevert(abi.encodeWithSelector(DeployPayLinkMainnet.ZeroToken.selector, 1));
        script.validate(admin, t);
    }

    function test_refusesDuplicateToken() public {
        address[] memory t = new address[](2);
        t[0] = address(usdc);
        t[1] = address(usdc);
        vm.expectRevert(abi.encodeWithSelector(DeployPayLinkMainnet.DuplicateToken.selector, address(usdc)));
        script.validate(admin, t);
    }

    function test_refusesAddressWithoutCode() public {
        address[] memory t = new address[](1);
        t[0] = makeAddr("an-eoa");
        vm.expectRevert(abi.encodeWithSelector(DeployPayLinkMainnet.TokenHasNoCode.selector, t[0]));
        script.validate(admin, t);
    }

    function test_refusesContractThatIsNotAnErc20() public {
        address[] memory t = new address[](1);
        t[0] = address(new NotAToken());
        vm.expectRevert(abi.encodeWithSelector(DeployPayLinkMainnet.TokenDecimalsInvalid.selector, t[0]));
        script.validate(admin, t);
    }

    function test_refusesAdminThatIsAToken() public {
        vm.expectRevert(abi.encodeWithSelector(DeployPayLinkMainnet.AdminIsToken.selector, address(usdc)));
        script.validate(address(usdc), _one());
    }

    function test_refusesZeroDecimalsToken() public {
        MockToken bad = new MockToken("Bad", "BAD", 0);
        address[] memory t = new address[](1);
        t[0] = address(bad);
        vm.expectRevert(abi.encodeWithSelector(DeployPayLinkMainnet.TokenDecimalsInvalid.selector, t[0]));
        script.validate(admin, t);
    }

    /// Dry-run style execution: the script deploys a distinct contract and gives the admin every role.
    function test_runDeploysADistinctContractWithTheRightAdmin() public {
        vm.setEnv("PAYLINK_ADMIN", vm.toString(admin));
        vm.setEnv("PAYLINK_TOKENS", string.concat(vm.toString(address(usdc)), ",", vm.toString(address(eurc))));

        PayLinkPayment deployed = script.run();

        assertGt(address(deployed).code.length, 0, "no code");
        assertTrue(address(deployed) != address(usdc), "equals USDC");
        assertTrue(address(deployed) != address(eurc), "equals EURC");
        assertTrue(deployed.hasRole(deployed.DEFAULT_ADMIN_ROLE(), admin));
        assertTrue(deployed.hasRole(deployed.PAUSER_ROLE(), admin));
        assertTrue(deployed.hasRole(deployed.TOKEN_MANAGER_ROLE(), admin));
        assertFalse(deployed.paused());
        assertEq(deployed.getSupportedTokens().length, 2);
        assertEq(deployed.tokenInfo(address(usdc)).decimals, 6);
        assertEq(deployed.tokenInfo(address(deployed)).token, address(0), "contract registered as token");
    }

    function test_runRefusesOnTheTestnetChain() public {
        vm.chainId(5042002);
        vm.setEnv("PAYLINK_ADMIN", vm.toString(admin));
        vm.setEnv("PAYLINK_TOKENS", vm.toString(address(usdc)));
        vm.expectRevert(abi.encodeWithSelector(DeployPayLinkMainnet.WrongChain.selector, 5042002));
        script.run();
    }
}
