/**
 * 테스트 계정 + 샘플 설문 생성. 여러 번 실행해도 결과가 같다(idempotent).
 * - 계정: email UNIQUE + ON CONFLICT DO NOTHING
 * - 샘플 설문: 같은 제목의 설문이 이미 있으면 건너뜀
 *
 * 응답자 계정(respondent@)은 샘플 설문에 응답하지 않은 상태로 둔다 → 직접 응답해 볼 수 있음.
 * 집계 화면이 비어 보이지 않도록 데모 응답자 3명의 응답을 미리 넣는다.
 */
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { createDb, createPool, type Database } from '../db/client.js';
import { answers, questionOptions, questions, responses, surveys, users } from '../db/schema.js';

const BCRYPT_ROUNDS = 10;
const SAMPLE_SURVEY_TITLE = '[샘플] 2026 사내 협업 도구 활용 현황 조사';

const env = (key: string, fallback: string) => process.env[key] || fallback;

const accounts = [
  {
    email: env('SEED_ADMIN_EMAIL', 'admin@example.com'),
    password: env('SEED_ADMIN_PASSWORD', 'Admin1234!'),
    name: '관리자',
    role: 'admin' as const,
  },
  {
    email: env('SEED_RESPONDENT_EMAIL', 'respondent@example.com'),
    password: env('SEED_RESPONDENT_PASSWORD', 'Respondent1234!'),
    name: '응답자',
    role: 'respondent' as const,
  },
];

const demoRespondents = [1, 2, 3].map((n) => ({
  email: `demo${n}@example.com`,
  password: `Demo${n}Pass!`,
  name: `데모 응답자 ${n}`,
  role: 'respondent' as const,
}));

/** 값이 없으면 시드를 중단한다 (non-null 단언 대신) */
function must<T>(value: T | undefined | null, what: string): T {
  if (value === undefined || value === null) throw new Error(`[seed] ${what} 이(가) 없습니다`);
  return value;
}

async function upsertUsers(db: Database, list: typeof accounts) {
  for (const account of list) {
    const passwordHash = await bcrypt.hash(account.password, BCRYPT_ROUNDS);
    await db
      .insert(users)
      .values({ email: account.email, passwordHash, name: account.name, role: account.role })
      .onConflictDoNothing({ target: users.email });
  }
}

async function seedSampleSurvey(db: Database) {
  const existing = await db.select({ id: surveys.id }).from(surveys).where(eq(surveys.title, SAMPLE_SURVEY_TITLE));
  if (existing.length > 0) {
    console.log('[seed] sample survey already exists, skip');
    return;
  }

  await db.transaction(async (tx) => {
    const adminEmail = must(accounts[0], '관리자 계정 설정').email;
    const [adminRow] = await tx.select({ id: users.id }).from(users).where(eq(users.email, adminEmail));
    const admin = must(adminRow, '관리자 계정');

    const [surveyRow] = await tx
      .insert(surveys)
      .values({
        title: SAMPLE_SURVEY_TITLE,
        description:
          '협업 도구를 쓰는 구성원을 대상으로, 팀에서 도구를 어떻게 쓰고 있는지 파악하기 위한 설문입니다. 응답은 활용 가이드와 교육 개선에 쓰입니다. 약 2분 소요됩니다.',
        status: 'published',
        createdBy: admin.id,
      })
      .returning({ id: surveys.id });
    const survey = must(surveyRow, '샘플 설문 INSERT 결과');

    const insertQuestion = async (
      position: number,
      type: (typeof questions.$inferInsert)['type'],
      title: string,
      required: boolean,
      optionLabels: string[] = [],
    ) => {
      const [questionRow] = await tx
        .insert(questions)
        .values({ surveyId: survey.id, position, type, title, required })
        .returning({ id: questions.id });
      const q = must(questionRow, `문항 ${position} INSERT 결과`);
      const opts = optionLabels.length
        ? await tx
            .insert(questionOptions)
            .values(optionLabels.map((label, i) => ({ questionId: q.id, label, position: i + 1 })))
            .returning({ id: questionOptions.id })
        : [];
      return { id: q.id, optionIds: opts.map((o) => o.id) };
    };

    // 조건 분기가 범위 밖이라 "도구를 쓰지 않음" 보기는 두지 않고, 대상을 설명에서 사용 중인 구성원으로 한정한다.
    const q1 = await insertQuestion(1, 'single_choice', '협업 도구를 가장 중요하게 활용하는 목적은 무엇인가요?', true, [
      '일정 관리',
      '문서 공동 작성',
      '업무 진행 상황 공유',
      '팀 커뮤니케이션',
      '회의 기록',
    ]);
    const q2 = await insertQuestion(
      2,
      'multiple_choice',
      '도구를 쓰면서 겪는 어려움을 모두 골라 주세요. (없으면 건너뛰어도 됩니다)',
      false,
      ['사용법을 익히기 어려움', '팀마다 다른 사용 방식', '도구가 여러 개로 나뉨', '알림이 너무 많음', '비용·예산'],
    );
    const q3 = await insertQuestion(
      3,
      'scale',
      '협업 도구가 실제 업무에 얼마나 도움이 되었나요? (1: 전혀 도움이 되지 않음 ~ 5: 매우 도움이 됨)',
      true,
    );
    const q4 = await insertQuestion(
      4,
      'text',
      '협업 도구를 더 잘 활용하려면 어떤 지원이 필요하신가요? (사용 교육, 공통 가이드, 도구 통합 등)',
      false,
    );

    // 트랜잭션은 커넥션 1개를 쓰므로 Promise.all 병렬 쿼리 대신 순차 실행
    const demoUsers: { id: number }[] = [];
    for (const d of demoRespondents) {
      const [u] = await tx.select({ id: users.id }).from(users).where(eq(users.email, d.email));
      if (!u) throw new Error(`demo account missing: ${d.email}`);
      demoUsers.push(u);
    }

    // [q1 보기 index, q2 보기 index 목록, q3 점수, q4 텍스트]
    // 집계 화면에서 응답 0건인 보기(q1), 다중 선택 분모가 총 응답 수보다 작은 경우(q2: 3명 중 2명 응답)가 보이도록 고른 값이다.
    const demoAnswers: Array<[number, number[], number, string | null]> = [
      [2, [0, 2], 4, '처음 쓰는 사람도 바로 따라 할 수 있는 한 장짜리 가이드가 있으면 훨씬 쉬울 것 같습니다.'],
      [3, [0, 1, 3], 3, '팀마다 쓰는 방식이 달라 헷갈립니다. 공통 규칙을 정하는 워크숍이 필요합니다.'],
      [2, [], 5, null],
    ];

    for (const [i, user] of demoUsers.entries()) {
      const [single, multi, scale, textValue] = must(demoAnswers[i], `데모 응답 ${i}`);
      const [responseRow] = await tx
        .insert(responses)
        .values({ surveyId: survey.id, userId: user.id })
        .returning({ id: responses.id });
      const resp = must(responseRow, '응답 INSERT 결과');
      const rows: (typeof answers.$inferInsert)[] = [
        { responseId: resp.id, questionId: q1.id, optionId: must(q1.optionIds[single], 'q1 보기') },
        ...multi.map((m) => ({ responseId: resp.id, questionId: q2.id, optionId: must(q2.optionIds[m], 'q2 보기') })),
        { responseId: resp.id, questionId: q3.id, scaleValue: scale },
      ];
      if (textValue) rows.push({ responseId: resp.id, questionId: q4.id, textValue });
      await tx.insert(answers).values(rows);
    }
  });
  console.log('[seed] sample survey created');
}

const pool = createPool();
try {
  const db = createDb(pool);
  await upsertUsers(db, [...accounts, ...demoRespondents]);
  console.log(`[seed] accounts ready: ${accounts.map((a) => `${a.email} (${a.role})`).join(', ')}`);
  await seedSampleSurvey(db);
} catch (error) {
  console.error('[seed] failed', error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
