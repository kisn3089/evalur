import { type ApiError, apiErrorSchema, ERROR_MESSAGES, type ErrorCode } from '@survey/shared';

/** api 에러 응답을 apiErrorSchema 로 읽는다. 형식이 다르면(프록시 오류 등) 상태 코드로 대체 에러를 만든다. */
export async function readApiError(res: Response, path: string): Promise<ApiError> {
  const json: unknown = await res.json().catch(() => null);
  const parsed = apiErrorSchema.safeParse(json);
  if (parsed.success) return parsed.data;

  const code: ErrorCode =
    res.status === 401 ? 'UNAUTHENTICATED' : res.status === 403 ? 'FORBIDDEN' : res.status === 404 ? 'NOT_FOUND' : 'INTERNAL_ERROR';
  return { status: res.status, code, message: ERROR_MESSAGES[code], path, timestamp: new Date().toISOString() };
}

/** 서버 컴포넌트에서 처리하지 못한 api 오류. error.tsx 가 받는다. */
export class ApiRequestError extends Error {
  constructor(readonly apiError: ApiError) {
    super(apiError.message);
    this.name = 'ApiRequestError';
  }
}
