// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {PayLinkPayment} from "../PayLinkPayment.sol";
import {PayLinkPaymentTestBase} from "./PayLinkPayment.Base.t.sol";
import {MockToken} from "./PayLinkMocks.sol";

/// Drives random create / pay / cancel / warp sequences as merchant+payer.
contract PayLinkHandler is Test {
    PayLinkPayment public pl;
    MockToken public usdc;
    MockToken public dai;
    address public recipient;

    bytes32[] public ids;
    uint256 public ghostReceipts;
    uint256 public ghostPaidUsdc;
    uint256 public ghostPaidDai;

    constructor(PayLinkPayment _pl, MockToken _usdc, MockToken _dai, address _recipient) {
        pl = _pl;
        usdc = _usdc;
        dai = _dai;
        recipient = _recipient;
        usdc.mint(address(this), type(uint128).max);
        dai.mint(address(this), type(uint128).max);
        usdc.approve(address(pl), type(uint256).max);
        dai.approve(address(pl), type(uint256).max);
    }

    function idsLength() external view returns (uint256) {
        return ids.length;
    }

    function create(uint256 mode, uint256 amount, uint256 min, uint256 useDai, uint256 ttl) external {
        PayLinkPayment.CreateRequestParams memory p;
        p.token = useDai % 2 == 0 ? address(usdc) : address(dai);
        p.recipient = recipient;
        amount = bound(amount, 1, 1e12);
        min = bound(min, 0, amount);
        if (bound(ttl, 0, 1) == 1) p.expiresAt = uint64(block.timestamp + bound(ttl, 1, 1 days));
        mode = bound(mode, 0, 3);
        if (mode == 0) {
            p.amount = amount;
        } else if (mode == 1) {
            p.amount = amount;
            p.allowPartial = true;
            p.minPayment = min;
        } else if (mode == 2) {
            p.totalCap = amount;
            p.minPayment = min;
        } else {
            p.singlePayment = true;
            p.minPayment = min;
        }
        try pl.createRequest(p) returns (bytes32 id) {
            ids.push(id);
        } catch {}
    }

    function pay(uint256 idx, uint256 amount, uint256 exact) external {
        if (ids.length == 0) return;
        bytes32 id = ids[idx % ids.length];
        PayLinkPayment.PaymentRequest memory r = pl.getRequest(id);
        uint256 rem = pl.remainingAmount(id);
        if (exact % 2 == 0 && rem != type(uint256).max) amount = rem;
        else amount = bound(amount, 1, rem == type(uint256).max ? 1e12 : rem + 1);
        try pl.pay(id, amount) {
            ghostReceipts++;
            if (r.token == address(usdc)) ghostPaidUsdc += amount;
            else ghostPaidDai += amount;
        } catch {}
    }

    function cancel(uint256 idx) external {
        if (ids.length == 0) return;
        try pl.cancelRequest(ids[idx % ids.length]) {} catch {}
    }

    function warp(uint256 dt) external {
        vm.warp(block.timestamp + bound(dt, 0, 6 hours));
    }
}

contract PayLinkPaymentInvariantTest is PayLinkPaymentTestBase {
    PayLinkHandler internal handler;

    function setUp() public override {
        super.setUp();
        handler = new PayLinkHandler(pl, usdc, dai, recipient);
        targetContract(address(handler));
    }

    /// The contract never custodies tokens.
    function invariant_ContractTokenBalanceIsZero() public view {
        assertEq(usdc.balanceOf(address(pl)), 0);
        assertEq(dai.balanceOf(address(pl)), 0);
    }

    /// Everything the recipient received equals what successful pay() calls reported.
    function invariant_RecipientReceivedEqualsAcceptedPayments() public view {
        assertEq(usdc.balanceOf(recipient), handler.ghostPaidUsdc());
        assertEq(dai.balanceOf(recipient), handler.ghostPaidDai());
        assertEq(pl.paymentCount(), handler.ghostReceipts());
    }

    /// Targeted requests are never overpaid.
    function invariant_NoRequestOverpaid() public view {
        uint256 n = handler.idsLength();
        for (uint256 i; i < n; ++i) {
            PayLinkPayment.PaymentRequest memory r = pl.getRequest(handler.ids(i));
            if (r.amount != 0) assertLe(r.totalPaid, r.amount);
            if (r.totalCap != 0) assertLe(r.totalPaid, r.totalCap);
        }
    }
}
