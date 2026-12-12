/** 목록 화면의 `?page=` 처리 (페이지 번호 방식, FRONTEND_DESIGN 5.5). */

/** URL 의 page 값. 양의 정수가 아니면(없음·문자·0·배열) 1페이지로 본다. */
export function parsePageParam(raw: string | string[] | undefined): number {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return 1;
  const page = Number(raw);
  return Number.isSafeInteger(page) && page >= 1 ? page : 1;
}

/** 전체 페이지 수. 항목이 없어도 1페이지는 있다. */
export function totalPagesOf(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

/** 1페이지는 query 없는 주소로 만들어 기본 주소와 같게 한다. */
export function pageHref(basePath: string, page: number): string {
  return page <= 1 ? basePath : `${basePath}?page=${page}`;
}

/** 마지막 페이지를 넘었으면 이동할 주소, 아니면 null. 목록이 줄어 현재 페이지가 비었을 때 쓴다. */
export function outOfRangeRedirect(basePath: string, list: { page: number; pageSize: number; total: number }): string | null {
  const last = totalPagesOf(list.total, list.pageSize);
  return list.page > last ? pageHref(basePath, last) : null;
}
