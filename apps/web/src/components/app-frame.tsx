'use client';

import type { SessionUser } from '@survey/shared';
import { AppShell } from '@astryxdesign/core/AppShell';
import { Button } from '@astryxdesign/core/Button';
import { Center } from '@astryxdesign/core/Center';
import { Divider } from '@astryxdesign/core/Divider';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { Link } from '@astryxdesign/core/Link';
import {
  SideNav,
  SideNavCollapseButton,
  SideNavItem,
  SideNavSection,
  useSideNavCollapse,
  useSideNavRenderMode,
} from '@astryxdesign/core/SideNav';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { useToast } from '@astryxdesign/core/Toast';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useState } from 'react';
import { clearStoredChats } from '@/features/assistant/assistant-storage';
import { clientApi } from '@/lib/api/client';
import { navItemsFor } from './app-nav';
import { EvalurMark, EvalurWordmark } from './evalur-logo';
import { LogoutIcon, PanelCloseIcon, PanelOpenIcon, ShieldCheckIcon, UserIcon } from './icons';

/**
 * 로그인 영역의 공통 셸 (shell-side-nav 템플릿 기반).
 * 메뉴는 역할에 따라 다르지만, 메뉴를 숨기는 것은 편의 기능이다 — 실제 차단은 api Guard.
 */
export function AppFrame({ user, children }: { user: SessionUser; children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const showToast = useToast();
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  async function logout() {
    setIsLoggingOut(true);
    const result = await clientApi('/auth/logout', { method: 'POST' });
    if (!result.ok && result.error.code !== 'UNAUTHENTICATED') {
      setIsLoggingOut(false);
      showToast({ body: result.error.message, type: 'error' });
      return;
    }
    // 같은 탭에서 다음에 로그인하는 사람에게 어시스턴트 대화가 남지 않게 한다
    clearStoredChats();
    router.replace('/login');
    router.refresh();
  }

  return (
    <AppShell
      contentPadding={0}
      sideNav={
        <SideNav
          header={<BrandHeader />}
          collapsible={{ hasButton: false }}
          footer={
            <SideNavSection title="계정" isHeaderHidden>
              <AccountFooter user={user} isLoggingOut={isLoggingOut} onLogout={logout} />
            </SideNavSection>
          }>
          <SideNavSection title="메뉴" isHeaderHidden>
            {navItemsFor(user.role).map((item) => (
              <SideNavItem
                key={item.href}
                label={item.label}
                href={item.href}
                icon={item.icon}
                isSelected={item.match(pathname)}
              />
            ))}
          </SideNavSection>
        </SideNav>
      }>
      {children}
    </AppShell>
  );
}

/** 로고 아래에 서비스 이름, 메뉴와는 구분선으로 나눈다. 접으면 마크만, 모바일 상단바에서는 워드마크만 남긴다. */
function BrandHeader() {
  const { isCollapsed } = useSideNavCollapse();
  const renderMode = useSideNavRenderMode();
  if (renderMode === 'topbar') {
    return (
      <Link href="/" label="홈">
        <EvalurWordmark />
      </Link>
    );
  }
  // 모바일 드로어는 Astryx가 헤더 경계선을 직접 그려 구분선이 겹친다.
  const divider = renderMode === 'default' && <Divider isFullBleed />;
  if (isCollapsed) {
    return (
      <VStack gap={3}>
        <Link href="/" label="홈">
          <EvalurMark />
        </Link>
        {divider}
      </VStack>
    );
  }
  return (
    <VStack gap={3}>
      <VStack gap={3} padding={2}>
        <Link href="/" label="홈">
          <EvalurWordmark />
        </Link>
        <Text type="label" size="lg" weight="bold">
          설문 응답·결과 집계
        </Text>
      </VStack>
      {divider}
    </VStack>
  );
}

/** 접기 버튼. 기본 chevron은 뒤로가기와 헷갈려 패널 아이콘으로 바꾼다. 모바일에서는 Astryx가 숨긴다. */
function CollapseToggle({ size }: { size?: 'sm' | 'md' | 'lg' }) {
  const { isCollapsed } = useSideNavCollapse();
  return (
    <SideNavCollapseButton size={size}>
      <Icon icon={isCollapsed ? PanelOpenIcon : PanelCloseIcon} size="sm" />
    </SideNavCollapseButton>
  );
}

/**
 * 사이드바 하단 계정 영역. 역할 Token은 시드 계정 이름(관리자/응답자)과 겹쳐 두지 않는다.
 * 계정 행은 아래 버튼 행과 같은 [아이콘 | 내용] 2열로 맞춘다. 관리자는 역할 이름 대신 방패 아이콘으로,
 * 응답자는 역할을 밝힐 필요가 없어 일반 사용자 아이콘으로 표시한다.
 * 접기 버튼은 별도 행을 차지하지 않도록 로그아웃 버튼 왼쪽에 둔다.
 * 사이드바를 접으면 계정 정보를 숨기고 아이콘 버튼만 세로로 남긴다.
 */
function AccountFooter({
  user,
  isLoggingOut,
  onLogout,
}: {
  user: SessionUser;
  isLoggingOut: boolean;
  onLogout: () => void;
}) {
  const { isCollapsed } = useSideNavCollapse();
  const logoutIcon = <Icon icon={LogoutIcon} size="sm" />;

  if (isCollapsed) {
    return (
      <VStack gap={1}>
        <Button
          label="로그아웃"
          variant="ghost"
          icon={logoutIcon}
          isIconOnly
          tooltip="로그아웃"
          isLoading={isLoggingOut}
          onClick={onLogout}
        />
        <CollapseToggle />
      </VStack>
    );
  }

  return (
    <VStack gap={3} padding={2}>
      <HStack gap={2} vAlign="center">
        {/* 아래 행의 접기 버튼(lg 아이콘 버튼, 36px)과 같은 폭으로 맞춰 아이콘 열을 정렬한다. */}
        <Center width={36}>
          {user.role === 'admin' ? (
            <Icon icon={ShieldCheckIcon} size="sm" label="관리자" />
          ) : (
            <Icon icon={UserIcon} size="sm" />
          )}
        </Center>
        {/*
          아래 로그아웃 버튼처럼 남은 폭의 가운데에 둔다. 100%로 두면 flex가 아이콘 열까지 줄이므로
          아이콘 열(36px)과 gap 2(8px)를 뺀 폭을 준다.
        */}
        <Center axis="horizontal" width="calc(100% - 44px)">
          <Text type="supporting" size="base" color="secondary" maxLines={1}>
            {user.email}
          </Text>
        </Center>
      </HStack>
      <HStack gap={2}>
        <CollapseToggle size="lg" />
        <Button
          label="로그아웃"
          variant="secondary"
          size="lg"
          width="100%"
          icon={logoutIcon}
          isLoading={isLoggingOut}
          onClick={onLogout}
        />
      </HStack>
    </VStack>
  );
}
