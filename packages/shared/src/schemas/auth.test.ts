import { describe, expect, it } from 'vitest';
import '../index.js';
import { loginRequestSchema, sessionUserSchema } from './auth.js';

describe('loginRequestSchema', () => {
  it('이메일 앞뒤 공백을 지우고 소문자로 바꾼다', () => {
    const parsed = loginRequestSchema.parse({ email: '  Admin@Example.COM ', password: 'x' });
    expect(parsed.email).toBe('admin@example.com');
  });

  it('이메일 형식이 아니면 한국어 메시지로 거부한다', () => {
    const result = loginRequestSchema.safeParse({ email: 'not-an-email', password: 'x' });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe('이메일 형식으로 입력해 주세요.');
  });

  it('비밀번호가 비어 있으면 거부한다', () => {
    const result = loginRequestSchema.safeParse({ email: 'a@example.com', password: '' });
    expect(result.error?.issues[0]?.message).toBe('비밀번호를 입력해 주세요.');
  });
});

describe('sessionUserSchema', () => {
  it('정의하지 않은 키(passwordHash)는 결과에서 빠진다', () => {
    const parsed = sessionUserSchema.parse({
      id: 1,
      email: 'a@example.com',
      name: 'A',
      role: 'admin',
      passwordHash: 'secret',
    });
    expect(parsed).not.toHaveProperty('passwordHash');
  });
});
