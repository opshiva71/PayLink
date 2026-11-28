// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {PayLinkPayment} from "../PayLinkPayment.sol";
import {PayLinkPaymentTestBase} from "./PayLinkPayment.Base.t.sol";
import {MockToken} from "./PayLinkMocks.sol";

/// Request creation + invalid configs.
contract PayLinkPaymentCreateTest is PayLinkPaymentTestBase {
    bytes32 internal constant META = keccak256("meta");

    function _expectedId(address m, uint256 nonce) internal view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(pl), m, nonce));
    }

    // ---------- happy path ----------

    function test_CreateFixedRequest() public {
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.amount = 100 * U;
        p.metadataHash = META;
        p.expiresAt = uint64(START + 1 days);
        bytes32 id = _create(p);

        PayLinkPayment.PaymentRequest memory r = pl.getRequest(id);
        assertEq(r.merchant, merchant);
        assertEq(r.recipient, merchant, "recipient defaults to merchant");
        assertEq(r.token, address(usdc));
        assertEq(r.tokenDecimals, 6);
        assertEq(r.amount, 100 * U);
        assertEq(r.totalPaid, 0);
        assertEq(r.createdAt, START);
        assertEq(r.expiresAt, START + 1 days);
        assertEq(r.paymentCount, 0);
        assertFalse(r.allowPartial);
        assertFalse(r.cancelled);
        assertFalse(r.completed);
        assertEq(r.metadataHash, META);
        assertEq(uint8(pl.requestStatus(id)), uint8(PayLinkPayment.RequestStatus.Active));
        assertEq(pl.remainingAmount(id), 100 * U);
    }

    function test_CreateFlexibleRequest() public {
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.token = address(dai);
        p.minPayment = 5e18;
        p.maxPayment = 50e18;
        p.totalCap = 500e18;
        bytes32 id = _create(p);
        PayLinkPayment.PaymentRequest memory r = pl.getRequest(id);
        assertEq(r.amount, 0);
        assertEq(r.tokenDecimals, 18);
        assertEq(r.minPayment, 5e18);
        assertEq(r.maxPayment, 50e18);
        assertEq(r.totalCap, 500e18);
        assertEq(pl.remainingAmount(id), 500e18);
    }

    function test_FlexibleUncappedRemainingIsMax() public {
        bytes32 id = _flex(0, 0, 0, false);
        assertEq(pl.remainingAmount(id), type(uint256).max);
        // zero min is stored unchanged
        assertEq(pl.getRequest(id).minPayment, 0);
    }

    function test_ExplicitRecipientStored() public {
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.amount = U;
        p.recipient = recipient;
        bytes32 id = _create(p);
        assertEq(pl.getRequest(id).recipient, recipient);
        assertEq(pl.getRequest(id).merchant, merchant);
    }

    function test_UniqueIdsAndNonceCount() public {
        assertEq(pl.merchantRequestCount(merchant), 0);
        bytes32 a = _fixed(U);
        bytes32 b = _fixed(U);
        bytes32 c = _flex(0, 0, 0, false);
        assertTrue(a != b && b != c && a != c);
        assertEq(pl.merchantRequestCount(merchant), 3);
        assertEq(pl.merchantRequestCount(merchant2), 0);

        vm.prank(merchant2);
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.amount = U;
        bytes32 d = pl.createRequest(p);
        assertTrue(d != a && d != b && d != c);
        assertEq(pl.merchantRequestCount(merchant2), 1);
        assertEq(pl.merchantRequestCount(merchant), 3);
    }

    function test_CreateEmitsEventWithArgs() public {
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.amount = 100 * U;
        p.recipient = recipient;
        p.allowPartial = true;
        p.minPayment = 10 * U;
        p.maxPayment = 60 * U;
        p.expiresAt = uint64(START + 100);
        p.metadataHash = META;

        bytes32 id = _expectedId(merchant, 0);
        vm.expectEmit(true, true, true, true, address(pl));
        emit PayLinkPayment.PaymentRequestCreated(
            id, merchant, recipient, address(usdc), 100 * U, 10 * U, 60 * U, 0, uint64(START + 100), true, false, META
        );
        bytes32 got = _create(p);
        assertEq(got, id);
    }

    function test_CreateFlexibleSingleEmitsEvent() public {
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.singlePayment = true;
        p.totalCap = 40 * U;
        bytes32 id = _expectedId(merchant, 0);
        vm.expectEmit(true, true, true, true, address(pl));
        emit PayLinkPayment.PaymentRequestCreated(id, merchant, merchant, address(usdc), 0, 0, 0, 40 * U, 0, false, true, bytes32(0));
        _create(p);
    }

    function test_GetRequestUnknownReverts() public {
        vm.expectRevert(abi.encodeWithSelector(PayLinkPayment.RequestNotFound.selector, bytes32(uint256(1))));
        pl.getRequest(bytes32(uint256(1)));
        assertEq(uint8(pl.requestStatus(bytes32(uint256(1)))), uint8(PayLinkPayment.RequestStatus.None));
    }

    // ---------- invalid configs ----------

    function test_RevertCreate_ZeroToken() public {
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.token = address(0);
        p.amount = U;
        vm.prank(merchant);
        vm.expectRevert(abi.encodeWithSelector(PayLinkPayment.TokenNotSupported.selector, address(0)));
        pl.createRequest(p);
    }

    function test_RevertCreate_UnsupportedToken() public {
        MockToken other = new MockToken("O", "O", 6);
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.token = address(other);
        p.amount = U;
        vm.prank(merchant);
        vm.expectRevert(abi.encodeWithSelector(PayLinkPayment.TokenNotSupported.selector, address(other)));
        pl.createRequest(p);
    }

    function test_RevertCreate_DisabledToken() public {
        vm.prank(admin);
        pl.setTokenEnabled(address(usdc), false);
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.amount = U;
        vm.prank(merchant);
        vm.expectRevert(abi.encodeWithSelector(PayLinkPayment.TokenDisabled.selector, address(usdc)));
        pl.createRequest(p);
    }

    function test_RevertCreate_RecipientIsContract() public {
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.amount = U;
        p.recipient = address(pl);
        vm.prank(merchant);
        vm.expectRevert(PayLinkPayment.InvalidRecipient.selector);
        pl.createRequest(p);
    }

    function test_RevertCreate_MinGreaterThanFixedAmount() public {
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.amount = 10 * U;
        p.allowPartial = true;
        p.minPayment = 10 * U + 1;
        vm.prank(merchant);
        vm.expectRevert(PayLinkPayment.MinimumExceedsTarget.selector);
        pl.createRequest(p);
    }

    function test_RevertCreate_MinGreaterThanCap() public {
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.totalCap = 10 * U;
        p.minPayment = 10 * U + 1;
        vm.prank(merchant);
        vm.expectRevert(PayLinkPayment.MinimumExceedsTarget.selector);
        pl.createRequest(p);
    }

    function test_RevertCreate_MaxBelowMin() public {
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.minPayment = 10 * U;
        p.maxPayment = 10 * U - 1;
        vm.prank(merchant);
        vm.expectRevert(PayLinkPayment.InvalidPaymentBounds.selector);
        pl.createRequest(p);
    }

    function test_FlexibleMaxOfOneWithZeroMinOk() public {
        // zero min is treated as 1, so max == 1 is the smallest valid bound
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.maxPayment = 1;
        bytes32 id = _create(p);
        assertEq(pl.getRequest(id).maxPayment, 1);
    }

    function test_RevertCreate_PastExpiry() public {
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.amount = U;
        p.expiresAt = uint64(START - 1);
        vm.prank(merchant);
        vm.expectRevert(PayLinkPayment.InvalidExpiry.selector);
        pl.createRequest(p);
    }

    function test_RevertCreate_ExpiryEqualsNow() public {
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.amount = U;
        p.expiresAt = uint64(START);
        vm.prank(merchant);
        vm.expectRevert(PayLinkPayment.InvalidExpiry.selector);
        pl.createRequest(p);
    }

    function test_RevertCreate_FixedPlusSinglePayment() public {
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.amount = U;
        p.singlePayment = true;
        vm.prank(merchant);
        vm.expectRevert(PayLinkPayment.InvalidConfig.selector);
        pl.createRequest(p);
    }

    function test_RevertCreate_FixedPlusTotalCap() public {
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.amount = U;
        p.totalCap = U;
        vm.prank(merchant);
        vm.expectRevert(PayLinkPayment.InvalidConfig.selector);
        pl.createRequest(p);
    }

    function test_RevertCreate_FlexiblePlusAllowPartial() public {
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.allowPartial = true;
        vm.prank(merchant);
        vm.expectRevert(PayLinkPayment.InvalidConfig.selector);
        pl.createRequest(p);
    }

    function test_RevertCreate_FixedNonPartialMaxBelowAmount() public {
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.amount = 100 * U;
        p.maxPayment = 100 * U - 1;
        vm.prank(merchant);
        vm.expectRevert(PayLinkPayment.InvalidPaymentBounds.selector);
        pl.createRequest(p);
    }

    function test_FixedNonPartialMaxEqualOrAboveAmountOk() public {
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.amount = 100 * U;
        p.maxPayment = 100 * U;
        _create(p);
        p.maxPayment = 200 * U;
        _create(p);
        assertEq(pl.merchantRequestCount(merchant), 2);
    }

    function test_FixedPartialMaxBelowAmountOk() public {
        bytes32 id = _fixedPartial(100 * U, 0, 10 * U);
        assertEq(pl.getRequest(id).maxPayment, 10 * U);
    }

    function test_RevertCreate_WhenPaused() public {
        vm.prank(admin);
        pl.pause();
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.amount = U;
        vm.prank(merchant);
        vm.expectRevert(bytes4(keccak256("EnforcedPause()")));
        pl.createRequest(p);
    }
}
