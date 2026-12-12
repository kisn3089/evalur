import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import {
  type ApiError,
  ERROR_MESSAGES,
  ERROR_STATUS,
  type ErrorCode,
  type ErrorDetails,
} from '@survey/shared';
import type { Request, Response } from 'express';
import { getPgError, PG } from '../../db/pg-errors.js';
import { AppException } from './app.exception.js';

type Normalized = { code: ErrorCode; message?: string; details?: ErrorDetails };

/** body-parser(express.json) 오류. HttpException 이 아니지만 status 와 type 을 가진다. */
type BodyParserError = { status: number; type: string };

const isBodyParserError = (e: unknown): e is BodyParserError =>
  typeof e === 'object' &&
  e !== null &&
  typeof Reflect.get(e, 'status') === 'number' &&
  typeof Reflect.get(e, 'type') === 'string' &&
  String(Reflect.get(e, 'type')).startsWith('entity.');

/** 프레임워크 기본 예외(라우트 404 등)의 상태 코드 → 에러 코드 */
function codeForStatus(status: number): ErrorCode {
  switch (status) {
    case 400:
      return 'VALIDATION_FAILED';
    case 401:
      return 'UNAUTHENTICATED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 409:
      return 'CONFLICT';
    case 413:
      return 'PAYLOAD_TOO_LARGE';
    default:
      return status >= 500 ? 'INTERNAL_ERROR' : 'VALIDATION_FAILED';
  }
}

/**
 * 모든 오류 응답을 apiErrorSchema 형식 하나로 통일한다.
 * message 는 사용자에게 그대로 보여 줄 수 있는 한국어 문장이어야 하므로,
 * 프레임워크 영어 문구·SQL·제약 이름이 응답에 새지 않게 코드별 기본 문장으로 바꾼다.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exception');

  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();

    const normalized = this.normalize(exception, req);
    const status = ERROR_STATUS[normalized.code];
    const body: ApiError = {
      status,
      code: normalized.code,
      message: normalized.message ?? ERROR_MESSAGES[normalized.code],
      ...(normalized.details ? { details: normalized.details } : {}),
      path: req.originalUrl ?? req.url,
      timestamp: new Date().toISOString(),
    };
    res.status(status).json(body);
  }

  private normalize(exception: unknown, req: Request): Normalized {
    if (exception instanceof AppException) {
      return { code: exception.code, message: exception.message, details: exception.details };
    }

    // Nest 는 body-parser 오류를 BadRequestException 등으로 감싸고 원본을 cause 에 둔다
    const bodyParserError = isBodyParserError(exception)
      ? exception
      : exception instanceof HttpException && isBodyParserError(exception.cause)
        ? exception.cause
        : null;
    if (bodyParserError) {
      return bodyParserError.type === 'entity.too.large'
        ? { code: 'PAYLOAD_TOO_LARGE' }
        : { code: 'VALIDATION_FAILED', message: '요청 본문의 JSON 형식이 올바르지 않습니다.' };
    }

    if (exception instanceof HttpException) {
      // 라우트 404 등. 영어 기본 문구("Cannot GET /x")는 내보내지 않는다.
      const code = codeForStatus(exception.getStatus());
      return code === 'NOT_FOUND' ? { code, message: '요청한 주소를 찾을 수 없습니다.' } : { code };
    }

    // Service 가 처리하지 않은 DB 제약 위반 (안전망)
    const pg = getPgError(exception);
    if (pg) {
      if (pg.code === PG.UNIQUE_VIOLATION || pg.code === PG.FOREIGN_KEY_VIOLATION) return { code: 'CONFLICT' };
      if (
        pg.code === PG.CHECK_VIOLATION ||
        pg.code === PG.NOT_NULL_VIOLATION ||
        pg.code === PG.INVALID_TEXT_REPRESENTATION
      ) {
        return { code: 'VALIDATION_FAILED' };
      }
    }

    this.logger.error(
      `${req.method} ${req.originalUrl ?? req.url}`,
      exception instanceof Error ? exception.stack : String(exception),
    );
    return { code: 'INTERNAL_ERROR' };
  }
}
