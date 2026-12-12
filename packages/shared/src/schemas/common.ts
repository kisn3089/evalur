import { z } from 'zod';
import { PAGE_SIZE_MAX, SURVEY_LIST_PAGE_SIZE } from '../constants.js';

/** 경로 파라미터 `:id` (양의 정수). 문자열로 들어오므로 coerce 한다. */
export const idSchema = z.coerce.number().int().positive();
export const idParamSchema = z.object({ id: idSchema });
export type IdParam = z.infer<typeof idParamSchema>;

/** ISO 8601 문자열 (api 는 Date 를 toISOString 으로 내보낸다) */
export const isoDateTimeSchema = z.iso.datetime({ offset: true });

/** 페이지 번호 방식 목록의 query (`?page&pageSize`). 문자열로 들어오므로 coerce 한다. */
export const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(PAGE_SIZE_MAX).default(SURVEY_LIST_PAGE_SIZE),
});
export type PageQuery = z.output<typeof pageQuerySchema>;

/** 페이지 번호 방식 목록의 응답. 범위를 넘은 page 는 빈 items 와 실제 total 을 돌려준다. */
export const pageOf = <T extends z.ZodType>(item: T) =>
  z.object({
    items: z.array(item),
    total: z.number().int().nonnegative(),
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1),
  });
