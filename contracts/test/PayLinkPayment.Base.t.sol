// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {PayLinkPayment} from "../PayLinkPayment.sol";
import {MockToken, FeeOnTransferToken, ReentrantToken, NotAToken} from "./PayLinkMocks.sol";

abstract contract PayLinkPaymentTestBase is Test {
    PayLinkPayment internal pl;
    MockToken internal usdc; // 6 decimals
    MockToken internal dai; // 18 decimals

    address internal admin = makeAddr("admin");
    address internal merchant = makeAddr("merchant");
    address internal merchant2 = makeAddr("merchant2");
    address internal payer = makeAddr("payer");
    address internal payer2 = makeAddr("payer2");
    address internal recipient = makeAddr("recipient");
    address internal stranger = makeAddr("stranger");

    uint256 internal constant U = 1e6;
    uint256 internal constant START = 1_000_000;

    function setUp() public virtual {
        vm.warp(START);
        usdc = new MockToken("USD Coin", "USDC", 6);
        dai = new MockToken("Dai", "DAI", 18);
        address[] memory toks = new address[](2);
        toks[0] = address(usdc);
        toks[1] = address(dai);
        pl = new PayLinkPayment(admin, toks);

        address[2] memory users = [payer, payer2];
        for (uint256 i; i < users.length; ++i) {
            usdc.mint(users[i], 1_000_000 * U);
            dai.mint(users[i], 1_000_000e18);
            vm.startPrank(users[i]);
            usdc.approve(address(pl), type(uint256).max);
            dai.approve(address(pl), type(uint256).max);
            vm.stopPrank();
        }
    }

    // ---- helpers ----

    /// @dev Blank params on USDC; tests set the fields they need.
    function _p() internal view returns (PayLinkPayment.CreateRequestParams memory p) {
        p.token = address(usdc);
    }

    function _create(PayLinkPayment.CreateRequestParams memory p) internal returns (bytes32 id) {
        vm.prank(merchant);
        id = pl.createRequest(p);
    }

    function _fixed(uint256 amount) internal returns (bytes32) {
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.amount = amount;
        return _create(p);
    }

    function _fixedPartial(uint256 amount, uint256 min, uint256 max) internal returns (bytes32) {
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.amount = amount;
        p.allowPartial = true;
        p.minPayment = min;
        p.maxPayment = max;
        return _create(p);
    }

    function _flex(uint256 min, uint256 max, uint256 cap, bool single) internal returns (bytes32) {
        PayLinkPayment.CreateRequestParams memory p = _p();
        p.minPayment = min;
        p.maxPayment = max;
        p.totalCap = cap;
        p.singlePayment = single;
        return _create(p);
    }

    function _pay(address who, bytes32 id, uint256 amt) internal returns (uint256 rid) {
        vm.prank(who);
        rid = pl.pay(id, amt);
    }

    function _sel(bytes4 s) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(s);
    }

    function _notActive(bytes32 id, PayLinkPayment.RequestStatus st) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(PayLinkPayment.RequestNotActive.selector, id, st);
    }
}
