import type { SVGProps } from 'react';

/**
 * Astryx 기본 아이콘 레지스트리에 없는 메뉴용 아이콘.
 * Astryx `Icon`이 크기와 색을 입히므로 stroke는 currentColor로 둔다.
 */
function Outline(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    />
  );
}

export function ClipboardListIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Outline {...props}>
      <rect x="5" y="4" width="14" height="17" rx="2" />
      <rect x="9" y="2.5" width="6" height="3.5" rx="1" />
      <path d="M9 11h6M9 15h6" />
    </Outline>
  );
}

export function EyeIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Outline {...props}>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </Outline>
  );
}

export function SlidersIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Outline {...props}>
      <path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1" />
      <circle cx="15" cy="6" r="2" />
      <circle cx="9" cy="12" r="2" />
      <circle cx="17" cy="18" r="2" />
    </Outline>
  );
}

export function PencilSquareIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Outline {...props}>
      <path d="M12 20h8" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </Outline>
  );
}

export function LogoutIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Outline {...props}>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="m16 17 5-5-5-5M21 12H9" />
    </Outline>
  );
}

/** 사이드바 접기. 뒤로가기 화살표와 헷갈리지 않도록 패널 모양에 방향을 더한다. */
export function PanelCloseIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Outline {...props}>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M9 3v18M16 15l-3-3 3-3" />
    </Outline>
  );
}

export function PanelOpenIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Outline {...props}>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M9 3v18M13 9l3 3-3 3" />
    </Outline>
  );
}

/**
 * 관리자 계정 표시. 역할 이름 대신 쓴다.
 * 계정 행 아이콘은 같은 열의 패널 아이콘(3~21)과 크기가 같아 보이도록 격자를 비슷하게 채운다.
 */
export function ShieldCheckIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Outline {...props}>
      <path d="M12 2.5 3.5 6v5.5c0 5 3.6 9.1 8.5 10.3 4.9-1.2 8.5-5.3 8.5-10.3V6Z" />
      <path d="m8.5 12 2.5 2.5 4.5-4.5" />
    </Outline>
  );
}

export function UserIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Outline {...props}>
      <circle cx="12" cy="7.5" r="4.5" />
      <path d="M3 21.5a9 9 0 0 1 18 0" />
    </Outline>
  );
}

/** 편집 어시스턴트: 말풍선 + 반짝임 */
export function ChatSparkIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Outline {...props}>
      <path d="M20 12.5a7.5 7.5 0 0 1-11.1 6.6L4 20l1-4.3A7.5 7.5 0 1 1 20 12.5Z" />
      <path d="M12.5 8.5v3M11 10h3M9 13.5h.01M15.5 14h.01" />
    </Outline>
  );
}
