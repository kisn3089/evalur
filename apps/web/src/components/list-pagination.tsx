'use client';

import { Pagination } from '@astryxdesign/core/Pagination';
import Link from 'next/link';
import { pageHref, totalPagesOf } from '@/lib/pagination';

type Props = { basePath: string; page: number; pageSize: number; total: number; label: string };

/** 설문 목록 아래 페이지 번호. 이동은 링크(?page=)가 하고, 한 페이지뿐이면 그리지 않는다. */
export function ListPagination({ basePath, page, pageSize, total, label }: Props) {
  if (totalPagesOf(total, pageSize) <= 1) return null;
  return (
    <Pagination
      page={page}
      pageSize={pageSize}
      totalItems={total}
      getPageHref={(n) => pageHref(basePath, n)}
      as={Link}
      onChange={() => {}}
      label={label}
    />
  );
}
