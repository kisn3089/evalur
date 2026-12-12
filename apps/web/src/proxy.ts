import { AUTH_COOKIE_NAME } from '@survey/shared';
import { type NextRequest, NextResponse } from 'next/server';

/**
 * ① 1차 차단(편의용): 인증 쿠키(JWT)가 아예 없으면 /login?next=… 으로 보낸다. 서명 검증·DB 조회는 하지 않는다(JWT_SECRET 은 api 에만 있다).
 * 실제 권한 판단은 (app)/layout 의 /auth/me 와 api Guard 가 한다.
 * /login 은 여기서 쿠키 유무로 판단하지 않는다 — 만료된 쿠키가 있으면 무한 리다이렉트가 생기기 때문.
 */
export function proxy(request: NextRequest) {
  if (request.cookies.has(AUTH_COOKIE_NAME)) return NextResponse.next();

  const url = request.nextUrl.clone();
  const next = `${request.nextUrl.pathname}${request.nextUrl.search}`;
  url.pathname = '/login';
  url.search = next === '/' ? '' : `?next=${encodeURIComponent(next)}`;
  return NextResponse.redirect(url);
}

export const config = {
  // /login, /api(rewrite), /health, Next 내부·정적 파일은 제외.
  // 세그먼트 경계(/ 또는 끝)까지 맞춰야 /apis, /login-help 같은 화면 경로가 함께 빠지지 않는다.
  matcher: ['/((?!(?:login|api|health)(?:/|$)|_next/static|_next/image|favicon\\.ico$|robots\\.txt$).*)'],
};
