import type { Role } from '@survey/shared';

/** 역할별 기본 화면 */
export const homePathFor = (role: Role): string => (role === 'admin' ? '/admin/surveys' : '/surveys');

/**
 * 로그인 후 이동할 ?next= 값 검사. 같은 사이트의 경로만 허용한다(오픈 리다이렉트 방지).
 * "/x" 는 허용, "//evil.com", "/\\evil.com", "https://…", "javascript:…" 는 거부.
 */
export function safeNextPath(next: string | null | undefined): string | null {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return null;
  if (next.startsWith('/login') || next.startsWith('/api')) return null;
  return next;
}
