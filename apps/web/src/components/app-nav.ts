import type { Role } from '@survey/shared';
import type { ComponentType, SVGProps } from 'react';
import { ChatSparkIcon, ClipboardListIcon, EyeIcon, PencilSquareIcon, SlidersIcon } from './icons';

export type NavItem = {
  label: string;
  href: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  match: (pathname: string) => boolean;
};

const startsWith = (prefix: string) => (pathname: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);

/** 역할별 메뉴. 메뉴 구성은 이 함수 한 곳에서만 정한다. */
export function navItemsFor(role: Role): NavItem[] {
  if (role === 'admin') {
    return [
      { label: '설문 관리', href: '/admin/surveys', icon: ClipboardListIcon, match: startsWith('/admin/surveys') },
      { label: '응답 화면 미리보기', href: '/surveys', icon: EyeIcon, match: startsWith('/surveys') },
      { label: '편집 어시스턴트', href: '/admin/assistant', icon: ChatSparkIcon, match: startsWith('/admin/assistant') },
      { label: '설정', href: '/admin/settings', icon: SlidersIcon, match: startsWith('/admin/settings') },
    ];
  }
  return [{ label: '설문 참여', href: '/surveys', icon: PencilSquareIcon, match: startsWith('/surveys') }];
}
