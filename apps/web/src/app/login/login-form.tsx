'use client';

import { loginRequestSchema, sessionUserSchema } from '@survey/shared';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { clientApi } from '@/lib/api/client';
import { homePathFor } from '@/lib/auth/paths';

type FieldErrors = Partial<Record<'email' | 'password', string>>;

export function LoginForm({ nextPath, showTestAccounts }: { nextPath: string | null; showTestAccounts: boolean }) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    // 형식 안내는 화면이 맡는다(서버는 형식 오류도 INVALID_CREDENTIALS 로만 응답).
    const parsed = loginRequestSchema.safeParse({ email, password });
    if (!parsed.success) {
      const errors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if ((key === 'email' || key === 'password') && !errors[key]) errors[key] = issue.message;
      }
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});
    setIsLoading(true);
    const result = await clientApi('/auth/login', { method: 'POST', body: parsed.data }, sessionUserSchema);
    if (!result.ok || !result.data) {
      setIsLoading(false);
      setFormError(result.ok ? '로그인 응답을 읽지 못했습니다.' : result.error.message);
      return;
    }
    router.replace(nextPath ?? homePathFor(result.data.role));
    router.refresh();
  }

  // login-card 템플릿의 프레임: 화면 중앙, 폭 400 으로 제한
  return (
    <Center role="main" axis="both" padding={6} minHeight="100dvh">
      <VStack gap={4} hAlign="center" width="100%" maxWidth={400}>
        <Text type="body" weight="bold" size="lg">
          설문 응답·결과 집계
        </Text>

        <Card padding={8} width="100%">
          <form onSubmit={handleSubmit} noValidate>
            <VStack gap={4} hAlign="stretch">
              <VStack gap={1} hAlign="center">
                <Heading level={2} accessibilityLevel={1}>
                  로그인
                </Heading>
                <Text type="body" color="secondary" size="sm">
                  관리자 또는 응답자 계정으로 로그인하세요.
                </Text>
              </VStack>

              {formError && <Banner status="error" title={formError} />}

              <VStack gap={3}>
                <TextInput
                  label="이메일"
                  type="email"
                  autoComplete="username"
                  placeholder="name@example.com"
                  value={email}
                  onChange={(v) => {
                    setEmail(v);
                    setFieldErrors((e) => ({ ...e, email: undefined }));
                  }}
                  size="lg"
                  status={fieldErrors.email ? { type: 'error', message: fieldErrors.email } : undefined}
                />
                <TextInput
                  label="비밀번호"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(v) => {
                    setPassword(v);
                    setFieldErrors((e) => ({ ...e, password: undefined }));
                  }}
                  size="lg"
                  status={fieldErrors.password ? { type: 'error', message: fieldErrors.password } : undefined}
                />
              </VStack>

              <Button label="로그인" type="submit" variant="primary" size="lg" isLoading={isLoading} />
            </VStack>
          </form>
        </Card>

        {showTestAccounts && (
          <VStack gap={1} hAlign="center" width="100%">
            <Text type="supporting" color="secondary">
              테스트 계정 — 관리자: admin@example.com / Admin1234!
            </Text>
            <Text type="supporting" color="secondary">
              응답자: respondent@example.com / Respondent1234!
            </Text>
          </VStack>
        )}
      </VStack>
    </Center>
  );
}
