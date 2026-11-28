// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title PayLinkPayment
/// @notice Payment-link registry with direct ERC-20 settlement and non-transferable receipt records.
/// @dev No custody, token issuance, native-currency entry point, or withdrawal facility.
///      Uses OpenZeppelin 5.x.
contract PayLinkPayment is AccessControl, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");
    bytes32 public constant TOKEN_MANAGER_ROLE = keccak256("TOKEN_MANAGER_ROLE");

    struct TokenInfo {
        address token;
        uint8 decimals;
        bool enabled;
    }

    enum RequestStatus { None, Active, Completed, Expired, Cancelled }

    struct CreateRequestParams {
        address recipient;
        address token;
        uint256 amount;
        uint256 minPayment;
        uint256 maxPayment;
        uint256 totalCap;
        uint64 expiresAt;
        bool allowPartial;
        bool singlePayment;
        bytes32 metadataHash;
    }

    struct PaymentRequest {
        address merchant;
        address recipient;
        address token;
        uint8 tokenDecimals;
        uint256 amount;
        uint256 minPayment;
        uint256 maxPayment;
        uint256 totalCap;
        uint256 totalPaid;
        uint64 createdAt;
        uint64 expiresAt;
        uint32 paymentCount;
        bool allowPartial;
        bool singlePayment;
        bool cancelled;
        bool completed;
        bytes32 metadataHash;
    }

    struct Payment {
        bytes32 requestId;
        address payer;
        address recipient;
        address token;
        uint256 amount;
        uint64 timestamp;
    }

    error ZeroAdmin();
    error ZeroToken();
    error TokenHasNoCode(address token);
    error TokenAlreadyAdded(address token);
    error InvalidTokenDecimals(address token);
    error TokenNotSupported(address token);
    error TokenDisabled(address token);
    error InvalidRecipient();
    error InvalidConfig();
    error InvalidPaymentBounds();
    error MinimumExceedsTarget();
    error InvalidExpiry();
    error RequestNotFound(bytes32 id);
    error RequestNotActive(bytes32 id, RequestStatus status);
    error NotMerchant();
    error RequestAlreadyCompleted();
    error RequestAlreadyCancelled();
    error ZeroPayment();
    error SelfPayment();
    error IncorrectPaymentAmount();
    error PaymentBelowMinimum();
    error PaymentAboveMaximum();
    error PaymentExceedsRemaining();
    error PaymentNotFound(uint256 receiptId);
    error UnexpectedTransferAmount();
    error TimestampOverflow();

    event PaymentRequestCreated(bytes32 indexed id, address indexed merchant, address indexed recipient, address token, uint256 amount, uint256 minPayment, uint256 maxPayment, uint256 totalCap, uint64 expiresAt, bool allowPartial, bool singlePayment, bytes32 metadataHash);
    event PaymentCompleted(bytes32 indexed requestId, uint256 indexed receiptId, address indexed payer, address recipient, address token, uint256 amount, uint256 totalPaid, bool requestCompleted, uint64 timestamp);
    event PaymentRequestCancelled(bytes32 indexed id, address indexed merchant);
    event TokenAdded(address indexed token, uint8 decimals);
    event TokenStatusChanged(address indexed token, bool enabled);

    mapping(address => TokenInfo) private _tokens;
    address[] private _tokenAddresses;
    mapping(bytes32 => PaymentRequest) private _requests;
    mapping(uint256 => Payment) private _payments;
    mapping(address => uint256) private _merchantNonces;
    uint256 private _receiptCount;

    /// @notice Grants all administrative roles to admin and validates initial supported tokens.
    constructor(address admin, address[] memory initialTokens) {
        if (admin == address(0)) revert ZeroAdmin();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(PAUSER_ROLE, admin);
        _grantRole(TOKEN_MANAGER_ROLE, admin);
        for (uint256 i; i < initialTokens.length; ++i) _addToken(initialTokens[i]);
    }

    /// @notice Adds a token with callable decimals in the range 1 through 18.
    function addToken(address token) external onlyRole(TOKEN_MANAGER_ROLE) {
        _addToken(token);
    }

    /// @notice Enables or disables an already registered token for creation and payment.
    function setTokenEnabled(address token, bool enabled) external onlyRole(TOKEN_MANAGER_ROLE) {
        if (_tokens[token].token == address(0)) revert TokenNotSupported(token);
        _tokens[token].enabled = enabled;
        emit TokenStatusChanged(token, enabled);
    }

    /// @notice Returns every registered token in insertion order, including disabled tokens.
    function getSupportedTokens() external view returns (TokenInfo[] memory tokens) {
        tokens = new TokenInfo[](_tokenAddresses.length);
        for (uint256 i; i < tokens.length; ++i) tokens[i] = _tokens[_tokenAddresses[i]];
    }

    /// @notice Returns token configuration, or a zero-valued struct for an unknown token.
    function tokenInfo(address token) external view returns (TokenInfo memory) {
        return _tokens[token];
    }

    /// @notice Creates a fixed or flexible payment request; a zero recipient means the merchant.
    /// @dev A zero minimum is stored unchanged and enforced as one base unit for payments.
    function createRequest(CreateRequestParams calldata p) external whenNotPaused returns (bytes32 id) {
        address recipient = p.recipient == address(0) ? msg.sender : p.recipient;
        if (recipient == address(this)) revert InvalidRecipient();
        _requireEnabledToken(p.token);
        uint256 minimum = p.minPayment == 0 ? 1 : p.minPayment;
        if (p.amount != 0) {
            if (p.singlePayment || p.totalCap != 0) revert InvalidConfig();
            if (minimum > p.amount) revert MinimumExceedsTarget();
            // A one-shot fixed request must be payable in a single transfer.
            if (!p.allowPartial && p.maxPayment != 0 && p.maxPayment < p.amount) revert InvalidPaymentBounds();
        } else {
            if (p.allowPartial) revert InvalidConfig();
            if (p.totalCap != 0 && minimum > p.totalCap) revert MinimumExceedsTarget();
        }
        if (p.maxPayment != 0 && p.maxPayment < minimum) revert InvalidPaymentBounds();
        if (p.expiresAt != 0 && p.expiresAt <= block.timestamp) revert InvalidExpiry();

        uint256 nonce = _merchantNonces[msg.sender];
        _merchantNonces[msg.sender] = nonce + 1;
        id = keccak256(abi.encode(block.chainid, address(this), msg.sender, nonce));
        PaymentRequest storage r = _requests[id];
        r.merchant = msg.sender;
        r.recipient = recipient;
        r.token = p.token;
        r.tokenDecimals = _tokens[p.token].decimals;
        r.amount = p.amount;
        r.minPayment = p.minPayment;
        r.maxPayment = p.maxPayment;
        r.totalCap = p.totalCap;
        r.createdAt = _timestamp();
        r.expiresAt = p.expiresAt;
        r.allowPartial = p.allowPartial;
        r.singlePayment = p.singlePayment;
        r.metadataHash = p.metadataHash;
        _emitRequestCreated(id, r);
    }

    /// @notice Pays a request directly from the caller to its recipient and records a receipt.
    /// @dev Effects precede transferFrom; an inexact recipient balance increase reverts everything.
    function pay(bytes32 id, uint256 amount) external whenNotPaused nonReentrant returns (uint256 receiptId) {
        PaymentRequest storage r = _existingRequest(id);
        RequestStatus status = requestStatus(id);
        if (status != RequestStatus.Active) revert RequestNotActive(id, status);
        if (amount == 0) revert ZeroPayment();
        if (msg.sender == r.recipient) revert SelfPayment();
        _requireEnabledToken(r.token);
        _validatePayment(r, amount);

        r.totalPaid += amount;
        r.paymentCount += 1;
        r.completed = r.amount != 0
            ? r.totalPaid == r.amount
            : r.singlePayment || (r.totalCap != 0 && r.totalPaid == r.totalCap);
        receiptId = ++_receiptCount;
        uint64 timestamp = _timestamp();
        _payments[receiptId] = Payment(id, msg.sender, r.recipient, r.token, amount, timestamp);

        IERC20 token = IERC20(r.token);
        uint256 beforeBalance = token.balanceOf(r.recipient);
        token.safeTransferFrom(msg.sender, r.recipient, amount);
        uint256 afterBalance = token.balanceOf(r.recipient);
        if (afterBalance < beforeBalance || afterBalance - beforeBalance != amount) {
            revert UnexpectedTransferAmount();
        }
        emit PaymentCompleted(id, receiptId, msg.sender, r.recipient, r.token, amount, r.totalPaid, r.completed, timestamp);
    }

    /// @notice Lets the merchant cancel an unfinished request, including while paused or expired.
    function cancelRequest(bytes32 id) external {
        PaymentRequest storage r = _existingRequest(id);
        if (msg.sender != r.merchant) revert NotMerchant();
        if (r.completed) revert RequestAlreadyCompleted();
        if (r.cancelled) revert RequestAlreadyCancelled();
        r.cancelled = true;
        emit PaymentRequestCancelled(id, msg.sender);
    }

    /// @notice Returns a request; reverts when the identifier is unknown.
    function getRequest(bytes32 id) external view returns (PaymentRequest memory) {
        return _existingRequest(id);
    }

    /// @notice Returns a receipt record; receipt identifiers begin at one.
    function getPayment(uint256 receiptId) external view returns (Payment memory) {
        if (receiptId == 0 || receiptId > _receiptCount) revert PaymentNotFound(receiptId);
        return _payments[receiptId];
    }

    /// @notice Returns the current status; expiry is derived rather than persisted.
    function requestStatus(bytes32 id) public view returns (RequestStatus) {
        PaymentRequest storage r = _requests[id];
        if (r.merchant == address(0)) return RequestStatus.None;
        if (r.completed) return RequestStatus.Completed;
        if (r.cancelled) return RequestStatus.Cancelled;
        if (r.expiresAt != 0 && block.timestamp >= r.expiresAt) return RequestStatus.Expired;
        return RequestStatus.Active;
    }

    /// @notice Returns the unpaid target/cap, or uint256 maximum for an uncapped flexible request.
    /// @dev This numeric allowance is independent of request status.
    function remainingAmount(bytes32 id) external view returns (uint256) {
        PaymentRequest storage r = _existingRequest(id);
        if (r.amount != 0) return r.amount - r.totalPaid;
        if (r.totalCap != 0) return r.totalCap - r.totalPaid;
        return type(uint256).max;
    }

    /// @notice Returns the merchant's next nonce, equal to its number of requests created.
    function merchantRequestCount(address merchant) external view returns (uint256) {
        return _merchantNonces[merchant];
    }

    /// @notice Returns the total number of successful payment receipts issued.
    function paymentCount() external view returns (uint256) {
        return _receiptCount;
    }

    /// @notice Pauses request creation and payments without preventing cancellation.
    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    /// @notice Resumes request creation and payments.
    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    function _addToken(address token) internal {
        if (token == address(0)) revert ZeroToken();
        if (token.code.length == 0) revert TokenHasNoCode(token);
        if (_tokens[token].token != address(0)) revert TokenAlreadyAdded(token);
        (bool success, bytes memory result) = token.staticcall(abi.encodeCall(IERC20Metadata.decimals, ()));
        if (!success || result.length < 32) revert InvalidTokenDecimals(token);
        uint256 decimals = abi.decode(result, (uint256));
        if (decimals == 0 || decimals > 18) revert InvalidTokenDecimals(token);
        _tokens[token] = TokenInfo(token, uint8(decimals), true);
        _tokenAddresses.push(token);
        emit TokenAdded(token, uint8(decimals));
    }

    function _requireEnabledToken(address token) private view {
        TokenInfo storage info = _tokens[token];
        if (info.token == address(0)) revert TokenNotSupported(token);
        if (!info.enabled) revert TokenDisabled(token);
    }

    function _existingRequest(bytes32 id) private view returns (PaymentRequest storage r) {
        r = _requests[id];
        if (r.merchant == address(0)) revert RequestNotFound(id);
    }

    function _validatePayment(PaymentRequest storage r, uint256 amount) private view {
        uint256 minimum = r.minPayment == 0 ? 1 : r.minPayment;
        if (r.amount != 0) {
            if (!r.allowPartial) {
                if (amount != r.amount) revert IncorrectPaymentAmount();
            } else {
                uint256 remaining = r.amount - r.totalPaid;
                if (amount > remaining) revert PaymentExceedsRemaining();
                if (amount < minimum && amount != remaining) revert PaymentBelowMinimum();
            }
        } else {
            if (r.totalCap != 0) {
                uint256 remaining = r.totalCap - r.totalPaid;
                if (amount > remaining) revert PaymentExceedsRemaining();
                if (amount < minimum && amount != remaining) revert PaymentBelowMinimum();
            } else if (amount < minimum) {
                revert PaymentBelowMinimum();
            }
        }
        if (r.maxPayment != 0 && amount > r.maxPayment) revert PaymentAboveMaximum();
    }

    function _timestamp() private view returns (uint64) {
        if (block.timestamp > type(uint64).max) revert TimestampOverflow();
        return uint64(block.timestamp);
    }

    function _emitRequestCreated(bytes32 id, PaymentRequest storage r) private {
        emit PaymentRequestCreated(
            id, r.merchant, r.recipient, r.token, r.amount, r.minPayment,
            r.maxPayment, r.totalCap, r.expiresAt, r.allowPartial, r.singlePayment, r.metadataHash
        );
    }
}
