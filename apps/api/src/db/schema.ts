import { LLM_PROVIDERS, QUESTION_TYPES, ROLES, SCALE_MAX, SCALE_MIN, SURVEY_STATUSES } from '@survey/shared';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

/* ───────────────────────── enums (값 목록은 @survey/shared 가 SSOT) ───────────────────────── */

export const roleEnum = pgEnum('role', ROLES);
export const surveyStatusEnum = pgEnum('survey_status', SURVEY_STATUSES);
export const questionTypeEnum = pgEnum('question_type', QUESTION_TYPES);
export const llmProviderEnum = pgEnum('llm_provider', LLM_PROVIDERS);

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

/* ───────────────────────── 계정 ───────────────────────── */

export const users = pgTable('users', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  name: text('name').notNull(),
  role: roleEnum('role').notNull().default('respondent'),
  /** JWT payload 의 ver 와 같아야 유효. 로그아웃하면 +1 → 그 사용자에게 발급된 토큰이 모두 무효가 된다. */
  tokenVersion: integer('token_version').notNull().default(0),
  createdAt: createdAt(),
});

/* ───────────────────────── 설문 구조 ───────────────────────── */

export const surveys = pgTable(
  'surveys',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    status: surveyStatusEnum('status').notNull().default('draft'),
    createdBy: integer('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [index('surveys_status_idx').on(t.status)],
);

export const questions = pgTable(
  'questions',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    surveyId: integer('survey_id')
      .notNull()
      .references(() => surveys.id, { onDelete: 'cascade' }),
    type: questionTypeEnum('type').notNull(),
    title: text('title').notNull(),
    required: boolean('required').notNull().default(true),
    position: integer('position').notNull(),
  },
  (t) => [unique('questions_survey_position_uq').on(t.surveyId, t.position)],
);

export const questionOptions = pgTable(
  'question_options',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    questionId: integer('question_id')
      .notNull()
      .references(() => questions.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    position: integer('position').notNull(),
  },
  (t) => [
    unique('question_options_question_position_uq').on(t.questionId, t.position),
    // answers 의 복합 FK (question_id, option_id) 대상: "보기는 반드시 그 문항의 보기"를 DB 가 보장
    unique('question_options_question_id_id_uq').on(t.questionId, t.id),
  ],
);

/* ───────────────────────── 응답 ───────────────────────── */

export const responses = pgTable(
  'responses',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    surveyId: integer('survey_id')
      .notNull()
      .references(() => surveys.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
  },
  // 1인 1응답을 DB 레벨에서 보장 (동시 요청 레이스 방지)
  (t) => [unique('responses_survey_user_uq').on(t.surveyId, t.userId)],
);

export const answers = pgTable(
  'answers',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    responseId: integer('response_id')
      .notNull()
      .references(() => responses.id, { onDelete: 'cascade' }),
    questionId: integer('question_id')
      .notNull()
      .references(() => questions.id, { onDelete: 'cascade' }),
    /** 선택형 */
    optionId: integer('option_id'),
    /** 주관식 */
    textValue: text('text_value'),
    /** 척도형 */
    scaleValue: smallint('scale_value'),
  },
  (t) => [
    // "선택한 보기는 반드시 그 문항의 보기" 를 DB 가 보장 (option_id 가 NULL 이면 검사 생략)
    // NO ACTION: 문항 삭제 시 cascade 로 answers 도 같은 문장에서 지워지므로 문장 종료 시점에 검사한다
    foreignKey({
      name: 'answers_question_option_fk',
      columns: [t.questionId, t.optionId],
      foreignColumns: [questionOptions.questionId, questionOptions.id],
    }).onDelete('no action'),
    check('answers_exactly_one_value_ck', sql`num_nonnulls(${t.optionId}, ${t.textValue}, ${t.scaleValue}) = 1`),
    check(
      'answers_scale_range_ck',
      sql`${t.scaleValue} IS NULL OR ${t.scaleValue} BETWEEN ${sql.raw(String(SCALE_MIN))} AND ${sql.raw(String(SCALE_MAX))}`,
    ),
    // 한 응답에서 같은 보기를 두 번 선택할 수 없음
    uniqueIndex('answers_response_option_uq').on(t.responseId, t.optionId).where(sql`${t.optionId} IS NOT NULL`),
    // 주관식·척도는 한 응답에 문항당 1개
    uniqueIndex('answers_response_question_value_uq')
      .on(t.responseId, t.questionId)
      .where(sql`${t.optionId} IS NULL`),
    index('answers_question_id_idx').on(t.questionId),
    index('answers_option_id_idx').on(t.optionId),
  ],
);

/* ───────────────────────── LLM 요약 캐시 ───────────────────────── */

export const textSummaries = pgTable('text_summaries', {
  questionId: integer('question_id')
    .primaryKey()
    .references(() => questions.id, { onDelete: 'cascade' }),
  summary: text('summary').notNull(),
  /** 실제로 요약을 만든 Provider (fallback 이 일어났다면 2순위) */
  provider: llmProviderEnum('provider').notNull(),
  model: text('model').notNull(),
  /** 생성 당시 주관식 응답 수. 현재 응답 수와 다르면 재생성 대상 */
  answerCount: integer('answer_count').notNull(),
  createdAt: createdAt(),
});

/* ───────────────────────── 관리자 설정 ───────────────────────── */

/**
 * 키-값 설정. value 는 키별 Zod 스키마로 읽을 때 검증한다(형식이 깨졌으면 기본값 사용).
 * 예: llm.providerOrder = ["claude","openai"]. 비밀값(API 키)은 여기에 저장하지 않는다.
 */
export const appSettings = pgTable('app_settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedBy: integer('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
