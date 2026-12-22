// Canonical HTTP error codes and envelope governed by ADR 0002.
export const ERROR_STATUS_CODES = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  VALIDATION_ERROR: 400,
  ITEM_RESERVED: 409,
  GROUP_RESERVATION_CONFLICT: 409,
  ALREADY_RESERVED: 409,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  FX_UNAVAILABLE: 503,
  UNSUPPORTED_MEDIA_TYPE: 415,
  PAYLOAD_TOO_LARGE: 413,
  SERVICE_UNAVAILABLE: 503,
  INTERNAL_ERROR: 500,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS_CODES;

export interface ErrorResponseBody {
  error: {
    code: ErrorCode;
    message: string;
  };
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly statusCode: number;

  constructor(code: ErrorCode, message: string, statusCode?: number) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.statusCode = statusCode ?? ERROR_STATUS_CODES[code];
  }

  toResponseBody(): ErrorResponseBody {
    return {
      error: {
        code: this.code,
        message: this.message,
      },
    };
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Authentication required') {
    super('UNAUTHORIZED', message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Forbidden') {
    super('FORBIDDEN', message);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Resource not found') {
    super('NOT_FOUND', message);
  }
}

export class MethodNotAllowedError extends AppError {
  constructor(message = 'Method not allowed') {
    super('METHOD_NOT_ALLOWED', message);
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Validation failed') {
    super('VALIDATION_ERROR', message);
  }
}

export class ItemReservedError extends AppError {
  constructor(
    message = 'Item is currently reserved and cannot be deleted without force confirmation.',
  ) {
    super('ITEM_RESERVED', message);
  }
}

// Generic message avoids disclosing which items or visitors collided (ADR 0004 & ADR 0009).
export class GroupReservationConflictError extends AppError {
  constructor(
    message = 'Cannot group items because multiple options are already reserved.',
  ) {
    super('GROUP_RESERVATION_CONFLICT', message);
  }
}

export class AlreadyReservedError extends AppError {
  constructor(message = 'Item is already reserved') {
    super('ALREADY_RESERVED', message);
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Resource conflict') {
    super('CONFLICT', message);
  }
}

export class RateLimitedError extends AppError {
  constructor(message = 'Too many requests') {
    super('RATE_LIMITED', message);
  }
}

export class FxUnavailableError extends AppError {
  constructor(message = 'Exchange rates are currently unavailable') {
    super('FX_UNAVAILABLE', message);
  }
}

export class UnsupportedMediaTypeError extends AppError {
  constructor(message = 'Unsupported media type') {
    super('UNSUPPORTED_MEDIA_TYPE', message);
  }
}

export class PayloadTooLargeError extends AppError {
  constructor(message = 'Payload too large') {
    super('PAYLOAD_TOO_LARGE', message);
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(message = 'Service unavailable') {
    super('SERVICE_UNAVAILABLE', message);
  }
}

export class InternalError extends AppError {
  constructor(message = 'Internal server error') {
    super('INTERNAL_ERROR', message);
  }
}
