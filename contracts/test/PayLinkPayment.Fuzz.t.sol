// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {PayLinkPayment} from "../PayLinkPayment.sol";
import {PayLinkPaymentTestBase} from "./PayLinkPayment.Base.t.sol";

contract PayLinkPaymentFuzzTest is PayLinkPaymentTestBase {
    /// @dev Fires `rounds` pseudo-random payments; returns the sum of accepted payments.
    function _hammer(bytes32 id, uint256 seed, uint256 rounds, uint256 total, uint256 ceiling)
        internal
        returns (uint256 sum, uint256 accepted)
    {
        for (uint256 i; i < rounds; ++i) {
            uint256 remaining = total - sum;
            if (remaining == 0) break;
            uint256 hi = remaining + remaining / 4 + 1;
            if (hi > ceiling) hi = ceiling;
            uint256 chunk = bound(uint256(keccak256(abi.encode(seed, i))), 1, hi);
            vm.prank(i % 2 == 0 ? payer : payer2);
            try pl.pay(id, chunk) returns (uint256 rid) {
                sum += chunk;
                accepted++;
                assertEq(rid, accepted, "receipt ids sequential");
            } catch {}
        }
    }

    function testFuzz_PartialNeverExceedsAmountAndReceiptsSumToTotalPaid(uint256 amountSeed, uint256 minSeed, uint256 seed)
        public
    {
        uint256 amount = bound(amountSeed, 1, 100_000 * U);
        uint256 min = bound(minSeed, 0, amount);
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.amount = amount;
        p.allowPartial = true;
        p.minPayment = min;
        p.recipient = recipient;
        bytes32 id = _create(p);

        (uint256 sum, uint256 accepted) = _hammer(id, seed, 12, amount, type(uint256).max);

        PayLinkPayment.PaymentRequest memory r = pl.getRequest(id);
        assertLe(r.totalPaid, r.amount, "never overpaid");
        assertEq(r.totalPaid, sum);
        assertEq(r.paymentCount, accepted);
        assertEq(pl.paymentCount(), accepted);
        assertEq(usdc.balanceOf(recipient), sum, "recipient received exactly the sum");
        assertEq(usdc.balanceOf(address(pl)), 0);
        assertEq(r.completed, sum == amount);
        assertEq(pl.remainingAmount(id), amount - sum);

        uint256 receiptSum;
        for (uint256 i = 1; i <= accepted; ++i) {
            PayLinkPayment.Payment memory rec = pl.getPayment(i);
            assertEq(rec.requestId, id);
            receiptSum += rec.amount;
        }
        assertEq(receiptSum, r.totalPaid, "totalPaid == sum(receipts)");
    }

    function testFuzz_FlexibleCapNeverExceeded(uint256 capSeed, uint256 seed) public {
        uint256 cap = bound(capSeed, 1, 100_000 * U);
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.totalCap = cap;
        p.recipient = recipient;
        bytes32 id = _create(p);

        (uint256 sum, uint256 accepted) = _hammer(id, seed, 12, cap, type(uint256).max);
        PayLinkPayment.PaymentRequest memory r = pl.getRequest(id);
        assertLe(r.totalPaid, cap);
        assertEq(r.totalPaid, sum);
        assertEq(r.paymentCount, accepted);
        assertEq(usdc.balanceOf(recipient), sum);
        assertEq(r.completed, sum == cap);
    }

    function testFuzz_FixedNonPartialOnlyExactAmount(uint256 fixedSeed, uint256 payAmount) public {
        uint256 fixedAmt = bound(fixedSeed, 1, 100_000 * U);
        payAmount = bound(payAmount, 1, 200_000 * U);
        bytes32 id = _fixed(fixedAmt);
        vm.prank(payer);
        if (payAmount != fixedAmt) {
            vm.expectRevert(PayLinkPayment.IncorrectPaymentAmount.selector);
            pl.pay(id, payAmount);
            assertEq(pl.getRequest(id).totalPaid, 0);
        } else {
            pl.pay(id, payAmount);
            assertEq(pl.getRequest(id).totalPaid, fixedAmt);
            assertTrue(pl.getRequest(id).completed);
            assertEq(usdc.balanceOf(merchant), fixedAmt);
        }
        assertEq(usdc.balanceOf(address(pl)), 0);
    }

    function testFuzz_PayerRecipientDeltasExact(uint256 amount) public {
        amount = bound(amount, 1, 500_000 * U);
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.recipient = recipient;
        bytes32 id = _create(p);
        uint256 pb = usdc.balanceOf(payer);
        _pay(payer, id, amount);
        assertEq(usdc.balanceOf(payer), pb - amount);
        assertEq(usdc.balanceOf(recipient), amount);
    }
}
