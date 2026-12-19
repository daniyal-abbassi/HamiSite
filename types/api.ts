/** Stable, machine-readable failure codes. NEVER remove or repurpose a member —
 * frontends branch on these. Adding a member is backwards-compatible. */
export type ApiErrorCode =
  // 400
  | "BAD_REQUEST"
  | "VALIDATION_FAILED"
  | "VALIDATION_ERROR"
  | "MALFORMED_JSON"
  | "INVALID_CURRENT_PASSWORD"
  // 401
  | "AUTH_REQUIRED"
  | "INVALID_CREDENTIALS"
  | "OTP_INVALID"
  | "OTP_ATTEMPTS_EXCEEDED"
  | "OTP_RATE_LIMITED"
  | "OTP_DELIVERY_FAILED"
  | "REGISTRATION_PROOF_REQUIRED"
  // 403
  | "FORBIDDEN"
  | "FORBIDDEN_ROLE"
  | "ACCOUNT_DEACTIVATED"
  // 404 / 409
  | "NOT_FOUND"
  | "CONFLICT"
  | "DUPLICATE_ACCOUNT"
  | "ORDER_NOT_PAYABLE"
  | "MANUAL_PAYMENT_DISABLED"
  | "NO_PAYMENT_REPORT"
  // 5xx
  | "INTERNAL_ERROR"
  | "SERVICE_UNAVAILABLE"
  | "RATE_LIMITED"
  | "PAYLOAD_TOO_LARGE"
  | "UNSUPPORTED_CONTENT"
  | "OPERATION_IN_PROGRESS"
  | "OPERATION_ID_REUSED"
  | "RESULT_EXPIRED";

export type ApiSuccess<T> = {
  success: true;
  data: T;
  meta?: Record<string, unknown>;
};

export type ApiFailure = {
  success: false;
  error: {
    message: string;
    /** Always present. Branch on this, never on `message`. */
    code: ApiErrorCode;
    details?: unknown;
  };
};

export type ApiResponse<T> = ApiSuccess<T> | ApiFailure;
