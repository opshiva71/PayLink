// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {PayLinkPayment} from "../PayLinkPayment.sol";
import {PayLinkPaymentTestBase} from "./PayLinkPayment.Base.t.sol";
import {FeeOnTransferToken, ReentrantToken} from "./PayLinkMocks.sol";

/// pay(): successes, partials, flexible bounds, status gating, hostile tokens.
contract PayLinkPaymentPayTest is PayLinkPaymentTestBase {
    PayLinkPayment.RequestStatus internal constant COMPLETED = PayLinkPayment.RequestStatus.Completed;
    PayLinkPayment.RequestStatus internal constant EXPIRED = PayLinkPayment.RequestStatus.Expired;
    PayLinkPayment.RequestStatus internal constant CANCELLED = PayLinkPayment.RequestStatus.Cancelled;

    // ---------- success ----------

    function test_PayFixed_BalanceDeltasAndReceipt() public {
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.amount = 100 * U;
        p.recipient = recipient;
        bytes32 id = _create(p);

        uint256 payerBefore = usdc.balanceOf(payer);
        uint256 recBefore = usdc.balanceOf(recipient);

        vm.expectEmit(true, true, true, true, address(pl));
        emit PayLinkPayment.PaymentCompleted(id, 1, payer, recipient, address(usdc), 100 * U, 100 * U, true, uint64(START));
        uint256 rid = _pay(payer, id, 100 * U);

        assertEq(rid, 1);
        assertEq(usdc.balanceOf(payer), payerBefore - 100 * U);
        assertEq(usdc.balanceOf(recipient), recBefore + 100 * U);
        assertEq(usdc.balanceOf(address(pl)), 0, "contract holds nothing");

        PayLinkPayment.Payment memory r = pl.getPayment(1);
        assertEq(r.requestId, id);
        assertEq(r.payer, payer);
        assertEq(r.recipient, recipient);
        assertEq(r.token, address(usdc));
        assertEq(r.amount, 100 * U);
        assertEq(r.timestamp, START);

        PayLinkPayment.PaymentRequest memory req = pl.getRequest(id);
        assertEq(req.totalPaid, 100 * U);
        assertEq(req.paymentCount, 1);
        assertTrue(req.completed);
        assertEq(uint8(pl.requestStatus(id)), uint8(COMPLETED));
        assertEq(pl.remainingAmount(id), 0);
        assertEq(pl.paymentCount(), 1);
    }

    function test_PayFixed_DefaultRecipientIsMerchant() public {
        bytes32 id = _fixed(10 * U);
        uint256 before_ = usdc.balanceOf(merchant);
        _pay(payer, id, 10 * U);
        assertEq(usdc.balanceOf(merchant), before_ + 10 * U);
    }

    function test_Pay18DecimalToken() public {
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.token = address(dai);
        p.amount = 3e18;
        p.recipient = recipient;
        bytes32 id = _create(p);
        _pay(payer, id, 3e18);
        assertEq(dai.balanceOf(recipient), 3e18);
        assertEq(dai.balanceOf(address(pl)), 0);
        assertEq(pl.getPayment(1).token, address(dai));
    }

    function test_ReceiptIdsSequentialAcrossRequests() public {
        bytes32 a = _fixed(U);
        bytes32 b = _flex(0, 0, 0, false);
        assertEq(_pay(payer, a, U), 1);
        assertEq(_pay(payer, b, 5), 2);
        assertEq(_pay(payer2, b, 6), 3);
        assertEq(pl.paymentCount(), 3);
        assertEq(pl.getPayment(3).payer, payer2);
        assertEq(pl.getPayment(3).requestId, b);
    }

    function test_GetPaymentOutOfRangeReverts() public {
        vm.expectRevert(abi.encodeWithSelector(PayLinkPayment.PaymentNotFound.selector, 0));
        pl.getPayment(0);
        vm.expectRevert(abi.encodeWithSelector(PayLinkPayment.PaymentNotFound.selector, 1));
        pl.getPayment(1);
    }

    function test_PayEmitsNotCompletedFlagForPartial() public {
        bytes32 id = _fixedPartial(100 * U, 0, 0);
        vm.expectEmit(true, true, true, true, address(pl));
        emit PayLinkPayment.PaymentCompleted(id, 1, payer, merchant, address(usdc), 40 * U, 40 * U, false, uint64(START));
        _pay(payer, id, 40 * U);
    }

    // ---------- partial ----------

    function test_PartialInstallmentsToCompletion() public {
        bytes32 id = _fixedPartial(100 * U, 30 * U, 0);
        uint256 recBefore = usdc.balanceOf(merchant);

        _pay(payer, id, 40 * U);
        assertEq(pl.remainingAmount(id), 60 * U);
        assertEq(uint8(pl.requestStatus(id)), uint8(PayLinkPayment.RequestStatus.Active));
        _pay(payer2, id, 50 * U);
        assertEq(pl.remainingAmount(id), 10 * U);
        assertFalse(pl.getRequest(id).completed);
        // last remainder (10) is below min (30) but allowed
        _pay(payer, id, 10 * U);

        PayLinkPayment.PaymentRequest memory r = pl.getRequest(id);
        assertEq(r.totalPaid, 100 * U);
        assertEq(r.paymentCount, 3);
        assertTrue(r.completed);
        assertEq(usdc.balanceOf(merchant), recBefore + 100 * U);
        assertEq(usdc.balanceOf(address(pl)), 0);

        vm.prank(payer);
        vm.expectRevert(_notActive(id, COMPLETED));
        pl.pay(id, 1);
    }

    function test_RevertPartial_BelowMinimum() public {
        bytes32 id = _fixedPartial(100 * U, 30 * U, 0);
        vm.prank(payer);
        vm.expectRevert(PayLinkPayment.PaymentBelowMinimum.selector);
        pl.pay(id, 30 * U - 1);
    }

    function test_RevertPartial_BelowMinimumNotFinalRemainder() public {
        bytes32 id = _fixedPartial(100 * U, 30 * U, 0);
        _pay(payer, id, 60 * U); // remaining 40
        vm.prank(payer);
        vm.expectRevert(PayLinkPayment.PaymentBelowMinimum.selector);
        pl.pay(id, 20 * U); // 20 < min and != remaining(40)
    }

    function test_RevertPartial_Overpay() public {
        bytes32 id = _fixedPartial(100 * U, 0, 0);
        vm.prank(payer);
        vm.expectRevert(PayLinkPayment.PaymentExceedsRemaining.selector);
        pl.pay(id, 100 * U + 1);
        _pay(payer, id, 70 * U);
        vm.prank(payer);
        vm.expectRevert(PayLinkPayment.PaymentExceedsRemaining.selector);
        pl.pay(id, 30 * U + 1);
    }

    function test_RevertPartial_AboveMax() public {
        bytes32 id = _fixedPartial(100 * U, 0, 50 * U);
        vm.prank(payer);
        vm.expectRevert(PayLinkPayment.PaymentAboveMaximum.selector);
        pl.pay(id, 50 * U + 1);
        _pay(payer, id, 50 * U);
    }

    // ---------- fixed non-partial ----------

    function test_RevertFixed_WrongAmount() public {
        bytes32 id = _fixed(100 * U);
        vm.prank(payer);
        vm.expectRevert(PayLinkPayment.IncorrectPaymentAmount.selector);
        pl.pay(id, 100 * U - 1);
        vm.prank(payer);
        vm.expectRevert(PayLinkPayment.IncorrectPaymentAmount.selector);
        pl.pay(id, 100 * U + 1);
    }

    // ---------- flexible ----------

    function test_FlexibleMinMax() public {
        bytes32 id = _flex(5 * U, 50 * U, 0, false);
        vm.prank(payer);
        vm.expectRevert(PayLinkPayment.PaymentBelowMinimum.selector);
        pl.pay(id, 5 * U - 1);
        vm.prank(payer);
        vm.expectRevert(PayLinkPayment.PaymentAboveMaximum.selector);
        pl.pay(id, 50 * U + 1);
        _pay(payer, id, 5 * U);
        _pay(payer, id, 50 * U);
        // uncapped flexible never completes
        assertEq(uint8(pl.requestStatus(id)), uint8(PayLinkPayment.RequestStatus.Active));
        assertEq(pl.getRequest(id).totalPaid, 55 * U);
        assertEq(pl.getRequest(id).paymentCount, 2);
    }

    function test_FlexibleZeroMinAllowsOneBaseUnit() public {
        bytes32 id = _flex(0, 0, 0, false);
        _pay(payer, id, 1);
        assertEq(pl.getRequest(id).totalPaid, 1);
    }

    function test_FlexibleTotalCap() public {
        bytes32 id = _flex(30 * U, 0, 100 * U, false);
        _pay(payer, id, 50 * U);
        _pay(payer, id, 40 * U); // remaining 10
        vm.prank(payer);
        vm.expectRevert(PayLinkPayment.PaymentExceedsRemaining.selector);
        pl.pay(id, 20 * U);
        vm.prank(payer);
        vm.expectRevert(PayLinkPayment.PaymentBelowMinimum.selector);
        pl.pay(id, 5 * U);
        _pay(payer, id, 10 * U); // exact remainder below min ok
        assertTrue(pl.getRequest(id).completed);
        assertEq(pl.remainingAmount(id), 0);
        vm.prank(payer);
        vm.expectRevert(_notActive(id, COMPLETED));
        pl.pay(id, 1);
    }

    function test_FlexibleCapWithMaxPayment() public {
        bytes32 id = _flex(0, 40 * U, 100 * U, false);
        vm.prank(payer);
        vm.expectRevert(PayLinkPayment.PaymentAboveMaximum.selector);
        pl.pay(id, 41 * U);
        vm.prank(payer);
        vm.expectRevert(PayLinkPayment.PaymentExceedsRemaining.selector);
        pl.pay(id, 101 * U);
    }

    function test_FlexibleSinglePayment() public {
        bytes32 id = _flex(U, 0, 0, true);
        _pay(payer, id, 7 * U);
        assertTrue(pl.getRequest(id).completed);
        // duplicate payment on single-payment request
        vm.prank(payer2);
        vm.expectRevert(_notActive(id, COMPLETED));
        pl.pay(id, 7 * U);
        assertEq(pl.paymentCount(), 1);
    }

    function test_DuplicatePaymentOnFullyPaidFixed() public {
        bytes32 id = _fixed(10 * U);
        _pay(payer, id, 10 * U);
        vm.prank(payer);
        vm.expectRevert(_notActive(id, COMPLETED));
        pl.pay(id, 10 * U);
        assertEq(usdc.balanceOf(address(pl)), 0);
    }

    // ---------- status gating ----------

    function test_RevertPay_UnknownRequest() public {
        vm.prank(payer);
        vm.expectRevert(abi.encodeWithSelector(PayLinkPayment.RequestNotFound.selector, bytes32(uint256(5))));
        pl.pay(bytes32(uint256(5)), U);
    }

    function test_RevertPay_Expired() public {
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.amount = U;
        p.expiresAt = uint64(START + 1000);
        bytes32 id = _create(p);
        vm.warp(START + 999);
        _pay(payer, id, U); // last valid second

        PayLinkPayment.CreateRequestParams memory q = p;
        q.expiresAt = uint64(START + 2000);
        bytes32 id2 = _create(q);
        vm.warp(START + 2000);
        assertEq(uint8(pl.requestStatus(id2)), uint8(EXPIRED));
        vm.prank(payer);
        vm.expectRevert(_notActive(id2, EXPIRED));
        pl.pay(id2, U);
        vm.warp(START + 9999);
        vm.prank(payer);
        vm.expectRevert(_notActive(id2, EXPIRED));
        pl.pay(id2, U);
    }

    function test_RevertPay_Cancelled() public {
        bytes32 id = _fixed(U);
        vm.prank(merchant);
        pl.cancelRequest(id);
        vm.prank(payer);
        vm.expectRevert(_notActive(id, CANCELLED));
        pl.pay(id, U);
    }

    function test_RevertPay_ZeroAmount() public {
        bytes32 id = _fixed(U);
        vm.prank(payer);
        vm.expectRevert(PayLinkPayment.ZeroPayment.selector);
        pl.pay(id, 0);
    }

    function test_RevertPay_SelfPaymentExplicitRecipient() public {
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.amount = U;
        p.recipient = payer;
        bytes32 id = _create(p);
        vm.prank(payer);
        vm.expectRevert(PayLinkPayment.SelfPayment.selector);
        pl.pay(id, U);
    }

    function test_RevertPay_SelfPaymentMerchantDefaultRecipient() public {
        bytes32 id = _fixed(U);
        vm.prank(merchant);
        vm.expectRevert(PayLinkPayment.SelfPayment.selector);
        pl.pay(id, U);
    }

    function test_RevertPay_DisabledTokenAtPayTime() public {
        bytes32 id = _fixed(U);
        vm.prank(admin);
        pl.setTokenEnabled(address(usdc), false);
        vm.prank(payer);
        vm.expectRevert(abi.encodeWithSelector(PayLinkPayment.TokenDisabled.selector, address(usdc)));
        pl.pay(id, U);
        // re-enable makes it payable again
        vm.prank(admin);
        pl.setTokenEnabled(address(usdc), true);
        _pay(payer, id, U);
    }

    function test_RevertPay_InsufficientAllowance() public {
        bytes32 id = _fixed(U);
        vm.prank(stranger);
        vm.expectRevert();
        pl.pay(id, U);
        assertEq(pl.paymentCount(), 0);
        assertEq(pl.getRequest(id).totalPaid, 0);
    }

    // ---------- hostile tokens ----------

    function test_RevertPay_FeeOnTransferToken() public {
        FeeOnTransferToken fee = new FeeOnTransferToken();
        vm.prank(admin);
        pl.addToken(address(fee));
        fee.mint(payer, 1000 * U);
        vm.prank(payer);
        fee.approve(address(pl), type(uint256).max);

        PayLinkPayment.CreateRequestParams memory p = _p();
        p.token = address(fee);
        p.amount = 100 * U;
        p.recipient = recipient;
        bytes32 id = _create(p);

        vm.prank(payer);
        vm.expectRevert(PayLinkPayment.UnexpectedTransferAmount.selector);
        pl.pay(id, 100 * U);
        // everything rolled back
        assertEq(fee.balanceOf(recipient), 0);
        assertEq(fee.balanceOf(payer), 1000 * U);
        assertEq(pl.paymentCount(), 0);
        assertEq(pl.getRequest(id).totalPaid, 0);
    }

    function _reentrantSetup() internal returns (ReentrantToken re, bytes32 id) {
        re = new ReentrantToken();
        vm.prank(admin);
        pl.addToken(address(re));
        re.mint(payer, 1000 * U);
        vm.prank(payer);
        re.approve(address(pl), type(uint256).max);
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.token = address(re);
        p.recipient = recipient;
        id = _create(p); // flexible, uncapped
    }

    function test_RevertPay_ReentrancyFromTransferFrom() public {
        (ReentrantToken re, bytes32 id) = _reentrantSetup();
        re.arm(address(pl), id, U, false);
        vm.prank(payer);
        vm.expectRevert(ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        pl.pay(id, 10 * U);
        assertEq(pl.paymentCount(), 0);
        assertEq(re.balanceOf(recipient), 0);
        assertEq(re.balanceOf(address(pl)), 0);
    }

    function test_ReentrancySwallowedStillBlocked() public {
        (ReentrantToken re, bytes32 id) = _reentrantSetup();
        re.arm(address(pl), id, U, true);
        _pay(payer, id, 10 * U);
        assertTrue(re.reentryAttempted());
        assertFalse(re.reentrySucceeded(), "reentrant pay must not succeed");
        assertEq(pl.paymentCount(), 1);
        assertEq(pl.getRequest(id).totalPaid, 10 * U);
        assertEq(re.balanceOf(recipient), 10 * U);
    }

    function test_RevertPay_WhenPaused() public {
        bytes32 id = _fixed(U);
        vm.prank(admin);
        pl.pause();
        vm.prank(payer);
        vm.expectRevert(bytes4(keccak256("EnforcedPause()")));
        pl.pay(id, U);
    }
}
