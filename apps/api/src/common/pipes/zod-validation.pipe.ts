import { type PipeTransform } from '@nestjs/common';
import type { ErrorCode, ErrorDetails } from '@survey/shared';
import type { z } from 'zod';
import { AppException } from '../errors/app.exception.js';

export type ZodValidationPipeOptions = {
  /**
   * 검증 실패 시 VALIDATION_FAILED 대신 던질 코드.
   * 지정하면 상세 사유(details)를 응답에 담지 않는다. 로그인처럼 실패 사유가 단서가 되는 곳에서 쓴다.
   */
  onError?: ErrorCode;
};

/** issue 목록 → { "questions.0.title": ["…"] }. 경로가 없는 루트 오류는 "_root" 로 모은다. */
export function toErrorDetails(issues: readonly z.core.$ZodIssue[]): ErrorDetails {
  const details: ErrorDetails = {};
  for (const issue of issues) {
    const key = issue.path.length > 0 ? issue.path.map(String).join('.') : '_root';
    (details[key] ??= []).push(issue.message);
  }
  return details;
}

/**
 * shared 의 Zod 스키마로 @Body / @Param / @Query 를 검증하고 변환된 값을 넘긴다.
 * message 는 첫 번째 issue 문장, details 는 경로별 전체 목록.
 */
export class ZodValidationPipe<S extends z.ZodType> implements PipeTransform<unknown, z.output<S>> {
  constructor(
    private readonly schema: S,
    private readonly options: ZodValidationPipeOptions = {},
  ) {}

  transform(value: unknown): z.output<S> {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;

    if (this.options.onError) {
      throw new AppException(this.options.onError);
    }
    const issues = result.error.issues;
    throw new AppException('VALIDATION_FAILED', {
      message: issues[0]?.message,
      details: toErrorDetails(issues),
    });
  }
}
