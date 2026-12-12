import '@survey/shared';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AppException } from '../errors/app.exception.js';
import { ZodValidationPipe } from './zod-validation.pipe.js';

const schema = z.object({
  title: z.string().min(1, '제목을 입력해 주세요.'),
  options: z.array(z.object({ label: z.string().min(1, '보기를 입력해 주세요.') })),
});

function catchError(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error('예외가 발생해야 합니다');
}

describe('ZodValidationPipe', () => {
  it('성공하면 변환된 값을 돌려준다', () => {
    const pipe = new ZodValidationPipe(z.object({ id: z.coerce.number() }));
    expect(pipe.transform({ id: '3' })).toEqual({ id: 3 });
  });

  it('실패하면 VALIDATION_FAILED, message 는 첫 issue, details 는 경로별 전체', () => {
    const pipe = new ZodValidationPipe(schema);
    const error = catchError(() => pipe.transform({ title: '', options: [{ label: '' }, { label: 'ok' }] }));

    expect(error).toBeInstanceOf(AppException);
    if (!(error instanceof AppException)) return;
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(error.getStatus()).toBe(400);
    expect(error.message).toBe('제목을 입력해 주세요.');
    expect(error.details).toEqual({
      title: ['제목을 입력해 주세요.'],
      'options.0.label': ['보기를 입력해 주세요.'],
    });
  });

  it('onError 를 지정하면 그 코드로 던지고 details 를 숨긴다', () => {
    const pipe = new ZodValidationPipe(schema, { onError: 'INVALID_CREDENTIALS' });
    const error = catchError(() => pipe.transform({}));

    expect(error).toBeInstanceOf(AppException);
    if (!(error instanceof AppException)) return;
    expect(error.code).toBe('INVALID_CREDENTIALS');
    expect(error.getStatus()).toBe(401);
    expect(error.details).toBeUndefined();
  });

  it('루트 수준 오류는 _root 키로 모은다', () => {
    const pipe = new ZodValidationPipe(z.object({ a: z.string() }));
    const error = catchError(() => pipe.transform('not-an-object'));
    if (!(error instanceof AppException)) throw new Error('AppException 이어야 합니다');
    expect(Object.keys(error.details ?? {})).toEqual(['_root']);
  });
});
