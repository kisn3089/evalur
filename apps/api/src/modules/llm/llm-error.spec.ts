import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { describe, expect, it } from 'vitest';
import { describeLlmError } from './llm-error.js';

describe('describeLlmError — 로그에 키를 남기지 않는다', () => {
  it('OpenAI 401 은 메시지(키 일부 포함)를 버리고 종류·상태·요청 id 만 남긴다', () => {
    const error = OpenAI.APIError.generate(
      401,
      { error: { message: 'Incorrect API key provided: sk-proj-ab********************wxyz.' } },
      undefined,
      new Headers({ 'x-request-id': 'req_abc' }),
    );
    const line = describeLlmError(error);
    expect(line).toBe('AuthenticationError 401 request_id=req_abc');
    expect(line).not.toContain('sk-');
  });

  it('Anthropic 오류도 메시지 없이 종류·상태만', () => {
    const error = Anthropic.APIError.generate(404, { type: 'error', error: { type: 'not_found_error', message: 'model: x' } }, undefined, new Headers());
    expect(describeLlmError(error)).toBe('NotFoundError 404');
  });

  it('연결 오류처럼 상태가 없으면 no-status', () => {
    expect(describeLlmError(new OpenAI.APIConnectionError({ message: 'Connection error.' }))).toBe('APIConnectionError no-status');
  });

  it('직접 만든 오류는 메시지를 남기되 키처럼 보이는 문자열은 가린다', () => {
    expect(describeLlmError(new Error('첫 응답 20000ms 초과'))).toBe('Error: 첫 응답 20000ms 초과');
    expect(describeLlmError(new Error('bad key sk-ant-api03-abcdEFGH_1234'))).toBe('Error: bad key [redacted]');
    expect(describeLlmError('문자열')).toBe('unknown error');
  });
});
