// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {PayLinkPayment} from "../PayLinkPayment.sol";
import {PayLinkPaymentTestBase} from "./PayLinkPayment.Base.t.sol";

/// The PayLink contract is a registry and settlement router. It must never be usable as, or mistaken for, a payment token.
contract PayLinkPaymentSeparationTest is PayLinkPaymentTestBase {
    function test_contractAddressIsNotAnyApprovedToken() public view {
        PayLinkPayment.TokenInfo[] memory list = pl.getSupportedTokens();
        for (uint256 i; i < list.length; ++i) {
            assertTrue(list[i].token != address(pl));
        }
        assertEq(pl.tokenInfo(address(pl)).token, address(0));
    }

    function test_contractCannotBeRegisteredAsAToken() public {
        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(PayLinkPayment.InvalidTokenDecimals.selector, address(pl)));
        pl.addToken(address(pl));
    }

    function test_contractCannotBeUsedAsTheTokenOfARequest() public {
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.token = address(pl);
        p.amount = 1e6;
        vm.prank(merchant);
        vm.expectRevert(abi.encodeWithSelector(PayLinkPayment.TokenNotSupported.selector, address(pl)));
        pl.createRequest(p);
    }

    function test_contractCannotBeTheRecipient() public {
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.amount = 1e6;
        p.recipient = address(pl);
        vm.prank(merchant);
        vm.expectRevert(PayLinkPayment.InvalidRecipient.selector);
        pl.createRequest(p);
    }

    function test_contractNeverHoldsAnyTokenOrNativeBalance() public {
        bytes32 id = _fixed(10 * U);
        vm.prank(payer);
        pl.pay(id, 10 * U);
        assertEq(usdc.balanceOf(address(pl)), 0);
        assertEq(dai.balanceOf(address(pl)), 0);
        assertEq(address(pl).balance, 0);
    }

    function test_contractRejectsNativeTransfers() public {
        vm.deal(stranger, 1 ether);
        vm.prank(stranger);
        (bool ok,) = address(pl).call{value: 1 ether}("");
        assertFalse(ok);
        assertEq(address(pl).balance, 0);
    }
}
