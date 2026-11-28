// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {PayLinkPayment} from "../PayLinkPayment.sol";
import {PayLinkPaymentTestBase} from "./PayLinkPayment.Base.t.sol";
import {MockToken, NotAToken, RevertingContract} from "./PayLinkMocks.sol";

/// Constructor, token registry, roles, pause, cancel.
contract PayLinkPaymentAdminTest is PayLinkPaymentTestBase {
    bytes32 internal constant TM_ROLE = keccak256("TOKEN_MANAGER_ROLE");
    bytes32 internal constant P_ROLE = keccak256("PAUSER_ROLE");
    bytes4 internal constant ENFORCED_PAUSE = bytes4(keccak256("EnforcedPause()"));
    bytes4 internal constant EXPECTED_PAUSE = bytes4(keccak256("ExpectedPause()"));

    function _unauth(address who, bytes32 role) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, who, role);
    }

    // ---------- constructor ----------

    function test_ConstructorGrantsRolesAndRegistersTokens() public view {
        assertTrue(pl.hasRole(pl.DEFAULT_ADMIN_ROLE(), admin));
        assertTrue(pl.hasRole(pl.PAUSER_ROLE(), admin));
        assertTrue(pl.hasRole(pl.TOKEN_MANAGER_ROLE(), admin));
        assertFalse(pl.hasRole(pl.PAUSER_ROLE(), stranger));
        assertEq(pl.getSupportedTokens().length, 2);
        assertFalse(pl.paused());
    }

    function test_RevertConstructor_ZeroAdmin() public {
        address[] memory none = new address[](0);
        vm.expectRevert(PayLinkPayment.ZeroAdmin.selector);
        new PayLinkPayment(address(0), none);
    }

    function test_RevertConstructor_BadInitialToken() public {
        address[] memory toks = new address[](1);
        toks[0] = stranger; // EOA
        vm.expectRevert(abi.encodeWithSelector(PayLinkPayment.TokenHasNoCode.selector, stranger));
        new PayLinkPayment(admin, toks);
    }

    function test_RevertConstructor_DuplicateInitialToken() public {
        address[] memory toks = new address[](2);
        toks[0] = address(usdc);
        toks[1] = address(usdc);
        vm.expectRevert(abi.encodeWithSelector(PayLinkPayment.TokenAlreadyAdded.selector, address(usdc)));
        new PayLinkPayment(admin, toks);
    }

    // ---------- addToken ----------

    function test_AddToken_Success() public {
        MockToken t = new MockToken("T", "T", 8);
        vm.expectEmit(true, false, false, true, address(pl));
        emit PayLinkPayment.TokenAdded(address(t), 8);
        vm.prank(admin);
        pl.addToken(address(t));
        PayLinkPayment.TokenInfo memory i = pl.tokenInfo(address(t));
        assertEq(i.token, address(t));
        assertEq(i.decimals, 8);
        assertTrue(i.enabled);
        assertEq(pl.getSupportedTokens().length, 3);
    }

    function test_AddToken_Decimals1And18Ok() public {
        MockToken a = new MockToken("A", "A", 1);
        MockToken b = new MockToken("B", "B", 18);
        vm.startPrank(admin);
        pl.addToken(address(a));
        pl.addToken(address(b));
        vm.stopPrank();
        assertEq(pl.tokenInfo(address(a)).decimals, 1);
        assertEq(pl.tokenInfo(address(b)).decimals, 18);
    }

    function test_RevertAddToken_Zero() public {
        vm.prank(admin);
        vm.expectRevert(PayLinkPayment.ZeroToken.selector);
        pl.addToken(address(0));
    }

    function test_RevertAddToken_NoCode() public {
        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(PayLinkPayment.TokenHasNoCode.selector, stranger));
        pl.addToken(stranger);
    }

    function test_RevertAddToken_DecimalsZero() public {
        MockToken t = new MockToken("Z", "Z", 0);
        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(PayLinkPayment.InvalidTokenDecimals.selector, address(t)));
        pl.addToken(address(t));
    }

    function test_RevertAddToken_DecimalsAbove18() public {
        MockToken t = new MockToken("H", "H", 19);
        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(PayLinkPayment.InvalidTokenDecimals.selector, address(t)));
        pl.addToken(address(t));
    }

    function test_RevertAddToken_Duplicate() public {
        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(PayLinkPayment.TokenAlreadyAdded.selector, address(usdc)));
        pl.addToken(address(usdc));
    }

    function test_RevertAddToken_ContractWithoutDecimals() public {
        NotAToken n = new NotAToken();
        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(PayLinkPayment.InvalidTokenDecimals.selector, address(n)));
        pl.addToken(address(n));
    }

    function test_RevertAddToken_RevertingContract() public {
        RevertingContract n = new RevertingContract();
        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(PayLinkPayment.InvalidTokenDecimals.selector, address(n)));
        pl.addToken(address(n));
        // the pay contract itself is a non-ERC20 contract
        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(PayLinkPayment.InvalidTokenDecimals.selector, address(pl)));
        pl.addToken(address(pl));
    }

    function test_RevertAddToken_Unauthorized() public {
        vm.prank(stranger);
        vm.expectRevert(_unauth(stranger, TM_ROLE));
        pl.addToken(address(usdc));
        // even admin-less pauser role is not enough
        vm.prank(admin);
        pl.grantRole(P_ROLE, stranger);
        MockToken t = new MockToken("T", "T", 6);
        vm.prank(stranger);
        vm.expectRevert(_unauth(stranger, TM_ROLE));
        pl.addToken(address(t));
    }

    // ---------- setTokenEnabled / views ----------

    function test_SetTokenEnabled_ToggleAndEvent() public {
        vm.expectEmit(true, false, false, true, address(pl));
        emit PayLinkPayment.TokenStatusChanged(address(usdc), false);
        vm.prank(admin);
        pl.setTokenEnabled(address(usdc), false);
        assertFalse(pl.tokenInfo(address(usdc)).enabled);

        vm.expectEmit(true, false, false, true, address(pl));
        emit PayLinkPayment.TokenStatusChanged(address(usdc), true);
        vm.prank(admin);
        pl.setTokenEnabled(address(usdc), true);
        assertTrue(pl.tokenInfo(address(usdc)).enabled);
    }

    function test_RevertSetTokenEnabled_Unauthorized() public {
        vm.prank(stranger);
        vm.expectRevert(_unauth(stranger, TM_ROLE));
        pl.setTokenEnabled(address(usdc), false);
    }

    function test_RevertSetTokenEnabled_UnknownToken() public {
        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(PayLinkPayment.TokenNotSupported.selector, stranger));
        pl.setTokenEnabled(stranger, true);
    }

    function test_GetSupportedTokensOrderAndDisabledIncluded() public {
        vm.prank(admin);
        pl.setTokenEnabled(address(usdc), false);
        PayLinkPayment.TokenInfo[] memory t = pl.getSupportedTokens();
        assertEq(t.length, 2);
        assertEq(t[0].token, address(usdc));
        assertEq(t[0].decimals, 6);
        assertFalse(t[0].enabled);
        assertEq(t[1].token, address(dai));
        assertEq(t[1].decimals, 18);
        assertTrue(t[1].enabled);
    }

    function test_TokenInfoUnknownIsZero() public view {
        PayLinkPayment.TokenInfo memory i = pl.tokenInfo(stranger);
        assertEq(i.token, address(0));
        assertEq(i.decimals, 0);
        assertFalse(i.enabled);
    }

    // ---------- pause ----------

    function test_PauseUnpause_Success() public {
        vm.prank(admin);
        pl.pause();
        assertTrue(pl.paused());
        vm.prank(admin);
        pl.unpause();
        assertFalse(pl.paused());
        _fixed(U); // creation works again
    }

    function test_RevertPause_Unauthorized() public {
        vm.prank(stranger);
        vm.expectRevert(_unauth(stranger, P_ROLE));
        pl.pause();
    }

    function test_RevertUnpause_Unauthorized() public {
        vm.prank(admin);
        pl.pause();
        vm.prank(stranger);
        vm.expectRevert(_unauth(stranger, P_ROLE));
        pl.unpause();
    }

    function test_RevertPause_AlreadyPausedAndUnpauseWhenNotPaused() public {
        vm.prank(admin);
        vm.expectRevert(EXPECTED_PAUSE);
        pl.unpause();
        vm.startPrank(admin);
        pl.pause();
        vm.expectRevert(ENFORCED_PAUSE);
        pl.pause();
        vm.stopPrank();
    }

    function test_PauseAllowsCancel() public {
        bytes32 id = _fixed(U);
        vm.prank(admin);
        pl.pause();
        vm.expectEmit(true, true, false, true, address(pl));
        emit PayLinkPayment.PaymentRequestCancelled(id, merchant);
        vm.prank(merchant);
        pl.cancelRequest(id);
        assertEq(uint8(pl.requestStatus(id)), uint8(PayLinkPayment.RequestStatus.Cancelled));
    }

    // ---------- cancel ----------

    function test_Cancel_Success() public {
        bytes32 id = _fixed(U);
        vm.expectEmit(true, true, false, true, address(pl));
        emit PayLinkPayment.PaymentRequestCancelled(id, merchant);
        vm.prank(merchant);
        pl.cancelRequest(id);
        assertTrue(pl.getRequest(id).cancelled);
        assertEq(uint8(pl.requestStatus(id)), uint8(PayLinkPayment.RequestStatus.Cancelled));
    }

    function test_Cancel_PartiallyPaidKeepsPaidTotal() public {
        bytes32 id = _fixedPartial(100 * U, 0, 0);
        _pay(payer, id, 40 * U);
        vm.prank(merchant);
        pl.cancelRequest(id);
        assertEq(pl.getRequest(id).totalPaid, 40 * U);
    }

    function test_Cancel_ExpiredRequestAllowed() public {
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.amount = U;
        p.expiresAt = uint64(START + 10);
        bytes32 id = _create(p);
        vm.warp(START + 10);
        vm.prank(merchant);
        pl.cancelRequest(id);
        // cancelled takes precedence over expired
        assertEq(uint8(pl.requestStatus(id)), uint8(PayLinkPayment.RequestStatus.Cancelled));
    }

    function test_RevertCancel_NotMerchant() public {
        bytes32 id = _fixed(U);
        vm.prank(stranger);
        vm.expectRevert(PayLinkPayment.NotMerchant.selector);
        pl.cancelRequest(id);
        // admin cannot cancel either, and recipient != merchant
        vm.prank(admin);
        vm.expectRevert(PayLinkPayment.NotMerchant.selector);
        pl.cancelRequest(id);
    }

    function test_RevertCancel_AlreadyCancelled() public {
        bytes32 id = _fixed(U);
        vm.startPrank(merchant);
        pl.cancelRequest(id);
        vm.expectRevert(PayLinkPayment.RequestAlreadyCancelled.selector);
        pl.cancelRequest(id);
        vm.stopPrank();
    }

    function test_RevertCancel_Completed() public {
        bytes32 id = _fixed(U);
        _pay(payer, id, U);
        vm.prank(merchant);
        vm.expectRevert(PayLinkPayment.RequestAlreadyCompleted.selector);
        pl.cancelRequest(id);
    }

    function test_RevertCancel_Unknown() public {
        vm.prank(merchant);
        vm.expectRevert(abi.encodeWithSelector(PayLinkPayment.RequestNotFound.selector, bytes32(uint256(9))));
        pl.cancelRequest(bytes32(uint256(9)));
    }

    function test_RemainingAmountUnknownReverts() public {
        vm.expectRevert(abi.encodeWithSelector(PayLinkPayment.RequestNotFound.selector, bytes32(uint256(9))));
        pl.remainingAmount(bytes32(uint256(9)));
    }
}
