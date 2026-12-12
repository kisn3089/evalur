import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';

/** 오류 메시지 안의 API 키처럼 보이는 문자열. OpenAI 는 401 메시지에 키의 앞 8자·뒤 4자를 넣는다. */
const KEY_LIKE = /\bsk-[A-Za-z0-9*_-]{4,}/g;

/**
 * LLM 호출 실패를 로그용 한 줄로 바꾼다.
 * SDK 오류는 메시지에 키 일부가 들어올 수 있어 메시지를 버리고 종류·상태 코드·요청 id 만 남긴다(요청 id 는 Provider 에 문의할 때 쓴다).
 * 그 밖의 오류(제한 시간, 빈 응답 등 우리가 만든 오류)는 메시지를 남기되 키처럼 보이는 문자열은 가린다.
 */
export function describeLlmError(error: unknown): string {
  if (error instanceof Anthropic.APIError || error instanceof OpenAI.APIError) {
    const parts = [error.constructor.name, error.status === undefined ? 'no-status' : String(error.status)];
    if (error.requestID) parts.push(`request_id=${error.requestID}`);
    return parts.join(' ');
  }
  if (error instanceof Error) return `${error.name}: ${error.message.replace(KEY_LIKE, '[redacted]')}`;
  return 'unknown error';
}
