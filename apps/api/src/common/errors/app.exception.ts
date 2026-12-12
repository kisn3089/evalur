import { HttpException } from '@nestjs/common';
import { ERROR_MESSAGES, ERROR_STATUS, type ErrorCode, type ErrorDetails } from '@survey/shared';

export type AppExceptionOptions = {
  /** 기본 메시지(ERROR_MESSAGES[code]) 대신 보여 줄 한국어 한 문장 */
  message?: string;
  details?: ErrorDetails;
};

/** 도메인 오류. 상태 코드는 ERROR_STATUS[code] 로 정해지므로 호출부가 숫자를 쓰지 않는다. */
export class AppException extends HttpException {
  readonly code: ErrorCode;
  readonly details?: ErrorDetails;

  constructor(code: ErrorCode, options: AppExceptionOptions = {}) {
    const message = options.message ?? ERROR_MESSAGES[code];
    super({ code, message, details: options.details }, ERROR_STATUS[code]);
    this.code = code;
    this.details = options.details;
    this.message = message;
  }
}
