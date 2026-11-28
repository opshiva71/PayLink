// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @dev Plain ERC-20 with configurable decimals and open mint.
contract MockToken is ERC20 {
    uint8 private immutable _dec;

    constructor(string memory n, string memory s, uint8 d) ERC20(n, s) {
        _dec = d;
    }

    function decimals() public view override returns (uint8) {
        return _dec;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

/// @dev Burns 1% of every transfer between two non-zero accounts (recipient receives less).
contract FeeOnTransferToken is ERC20 {
    constructor() ERC20("Fee Token", "FEE") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function _update(address from, address to, uint256 value) internal override {
        if (from != address(0) && to != address(0)) {
            uint256 fee = value / 100;
            super._update(from, address(0), fee);
            super._update(from, to, value - fee);
        } else {
            super._update(from, to, value);
        }
    }
}

interface IPayTarget {
    function pay(bytes32 id, uint256 amount) external returns (uint256);
}

/// @dev On the first transferFrom, tries to reenter target.pay(). If `swallow` is false the
///      reentrancy revert is bubbled up; otherwise it is recorded and the transfer proceeds.
contract ReentrantToken is ERC20 {
    IPayTarget public target;
    bytes32 public reenterId;
    uint256 public reenterAmount;
    bool public armed;
    bool public swallow;
    bool public reentrySucceeded;
    bool public reentryAttempted;

    constructor() ERC20("Reentrant", "RE") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function arm(address _target, bytes32 id, uint256 amount, bool _swallow) external {
        target = IPayTarget(_target);
        reenterId = id;
        reenterAmount = amount;
        swallow = _swallow;
        armed = true;
    }

    function transferFrom(address from, address to, uint256 value) public override returns (bool) {
        if (armed) {
            armed = false;
            reentryAttempted = true;
            try target.pay(reenterId, reenterAmount) {
                reentrySucceeded = true;
            } catch (bytes memory reason) {
                if (!swallow) {
                    assembly {
                        revert(add(reason, 32), mload(reason))
                    }
                }
            }
        }
        return super.transferFrom(from, to, value);
    }
}

/// @dev A contract with code but no decimals(): fallback accepts anything and returns nothing.
contract NotAToken {
    fallback() external {}
}

/// @dev A contract that reverts on everything.
contract RevertingContract {
    fallback() external {
        revert("nope");
    }
}
