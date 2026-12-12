import { z } from 'zod';
import { roleSchema } from '../enums.js';

export const loginRequestSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('이메일 형식으로 입력해 주세요.')),
  password: z.string().min(1, '비밀번호를 입력해 주세요.').max(200),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

/** 로그인 응답 · GET /auth/me 응답. 비밀번호 해시 등 내부 필드는 포함하지 않는다. */
export const sessionUserSchema = z.object({
  id: z.number().int(),
  email: z.string(),
  name: z.string(),
  role: roleSchema,
});
export type SessionUser = z.infer<typeof sessionUserSchema>;
