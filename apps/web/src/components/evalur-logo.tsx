import type { SVGProps } from 'react';

/** 브랜드 고정색. 테마 토큰이 아니라 로고 자산의 일부라 여기에만 둔다. */
const BRAND_COLOR = '#3B4FD8';

/** 펼친 사이드바용 "Evalur" 워드마크. 글꼴은 앱 글꼴을 그대로 쓴다. */
export function EvalurWordmark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 104 28" width={104} height={28} overflow="visible" role="img" aria-label="Evalur" {...props}>
      <text
        x="0"
        y="22"
        fill={BRAND_COLOR}
        fontFamily="inherit"
        fontSize="24"
        fontWeight={800}
        letterSpacing="-0.4">
        Evalur
      </text>
    </svg>
  );
}

/** 접힌 사이드바용 마크 (A 모노그램). */
export function EvalurMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 32 32" width={28} height={28} role="img" aria-label="Evalur" {...props}>
      <rect width="32" height="32" rx="7" fill={BRAND_COLOR} />
      <path
        d="M16 7.5 23.5 24.5M16 7.5 8.5 24.5M11.4 18.5h9.2"
        fill="none"
        stroke="#ffffff"
        strokeWidth={2.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
