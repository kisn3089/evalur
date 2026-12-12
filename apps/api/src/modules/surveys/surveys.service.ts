import { Inject, Injectable } from '@nestjs/common';
import type {
  AdminSurveyDetail,
  AdminSurveyPage,
  PageQuery,
  Question,
  QuestionInput,
  RespondentSurveyDetail,
  RespondentSurveyPage,
  SessionUser,
  SurveyStatus,
} from '@survey/shared';
import { AppException } from '../../common/errors/app.exception.js';
import type { DbExecutor } from '../../db/client.js';
import { assertSurveyStatusTransition } from './survey-status-transition.js';
import { type OptionRow, type QuestionRow, SurveysRepository } from './surveys.repository.js';

export type CreateSurveyCommand = { title: string; description: string; questions: QuestionInput[] };
export type UpdateSurveyMetaCommand = { title?: string; description?: string; status?: SurveyStatus };
/** applyWithVersion 이 현재 설문을 보고 만드는 변경. questions 가 null 이면 구조는 그대로 둔다. */
export type VersionedEdit = { meta: { title?: string; description?: string } | null; questions: QuestionInput[] | null };

@Injectable()
export class SurveysService {
  constructor(@Inject(SurveysRepository) private readonly repo: SurveysRepository) {}

  /** F-SVY-5: 최근 수정순 한 페이지. 트랜잭션 밖이라 목록과 total 을 병렬로 조회한다. */
  async listForAdmin({ page, pageSize }: PageQuery): Promise<AdminSurveyPage> {
    const [rows, total] = await Promise.all([this.repo.listForAdmin(toRange(page, pageSize)), this.repo.countAll()]);
    return { items: rows.map((row) => ({ ...row, updatedAt: row.updatedAt.toISOString() })), total, page, pageSize };
  }

  /** F-RSP-1: 진행 중 설문 목록 (관리자도 같은 목록을 미리보기로 본다) */
  async listForRespondent(user: SessionUser, { page, pageSize }: PageQuery): Promise<RespondentSurveyPage> {
    const [items, total] = await Promise.all([
      this.repo.listPublishedForUser(user.id, toRange(page, pageSize)),
      this.repo.countPublished(),
    ]);
    return { items, total, page, pageSize };
  }

  /**
   * F-RSP-2 / F-SVY-6: 응답 화면용 상세.
   * 응답자에게 published 가 아닌 설문은 404 — 403 은 설문이 있다는 사실을 드러낸다.
   * 관리자는 모든 상태를 미리보기로 볼 수 있다(제출은 @Roles 로 막힘).
   */
  async getForRespondent(id: number, user: SessionUser): Promise<RespondentSurveyDetail> {
    const db = this.repo.reader;
    const survey = await this.repo.findSurvey(db, id);
    if (!survey || (user.role !== 'admin' && survey.status !== 'published')) {
      throw new AppException('NOT_FOUND', { message: '설문을 찾을 수 없습니다.' });
    }
    const { questionRows, optionsByQuestion } = await this.repo.findStructure(db, id);
    return {
      id: survey.id,
      title: survey.title,
      description: survey.description,
      status: survey.status,
      hasResponded: await this.repo.hasResponded(db, id, user.id),
      questions: toQuestions(questionRows, optionsByQuestion),
    };
  }

  async getDetail(id: number): Promise<AdminSurveyDetail> {
    const detail = await this.loadDetail(this.repo.reader, id);
    if (!detail) throw new AppException('NOT_FOUND', { message: '설문을 찾을 수 없습니다.' });
    return detail;
  }

  /** 생성은 항상 draft. 메타와 구조를 한 트랜잭션으로 저장한다. */
  async create(command: CreateSurveyCommand, createdBy: number): Promise<AdminSurveyDetail> {
    return this.repo.transaction(async (tx) => {
      const survey = await this.repo.insertSurvey(tx, {
        title: command.title,
        description: command.description,
        createdBy,
      });
      await this.repo.insertStructure(tx, survey.id, command.questions);
      return this.mustLoadDetail(tx, survey.id);
    });
  }

  /**
   * 메타·상태 변경. 응답이 있어도 허용된다(구조 잠금과 무관).
   * 상태 전이 규칙은 assertSurveyStatusTransition 한 곳에서만 판정한다.
   */
  async updateMeta(id: number, command: UpdateSurveyMetaCommand): Promise<AdminSurveyDetail> {
    return this.repo.transaction(async (tx) => {
      const survey = await this.repo.lockSurvey(tx, id);
      if (!survey) throw new AppException('NOT_FOUND', { message: '설문을 찾을 수 없습니다.' });

      if (command.status !== undefined && command.status !== survey.status) {
        assertSurveyStatusTransition({
          from: survey.status,
          to: command.status,
          questionCount: await this.repo.countQuestions(tx, id),
          responseCount: await this.repo.countResponses(tx, id),
        });
      }
      await this.repo.updateSurvey(tx, id, command);
      return this.mustLoadDetail(tx, id);
    });
  }

  /**
   * 구조 전체 교체. 응답이 1건이라도 있으면 409 SURVEY_LOCKED.
   * 잠금(FOR UPDATE) → 응답 수 확인 → 문항 DELETE(보기 cascade) → 배열 순서대로 INSERT.
   * 잠기지 않은 설문은 응답이 0건이라 문항 id 가 바뀌어도 잃는 데이터가 없다.
   */
  async replaceStructure(id: number, input: readonly QuestionInput[]): Promise<AdminSurveyDetail> {
    return this.repo.transaction(async (tx) => {
      const survey = await this.repo.lockSurvey(tx, id);
      if (!survey) throw new AppException('NOT_FOUND', { message: '설문을 찾을 수 없습니다.' });
      if ((await this.repo.countResponses(tx, id)) > 0) throw new AppException('SURVEY_LOCKED');

      await this.writeStructure(tx, id, input);
      await this.repo.updateSurvey(tx, id, {});
      return this.mustLoadDetail(tx, id);
    });
  }

  /**
   * 버전을 확인하고 메타·구조를 한 트랜잭션으로 바꾼다 (편집 어시스턴트 apply, docs/ASSISTANT_DESIGN.md 4.2).
   * 잠금(FOR UPDATE) → updatedAt 비교(다르면 409 SURVEY_CHANGED) → build(현재 설문) → 구조가 있으면 잠금 확인 후 교체.
   * updatedAt 은 양쪽 모두 pg 드라이버가 JS Date(ms)로 읽은 값이라, DB 의 µs 정밀도와 무관하게 같은 시점이면 같다.
   */
  async applyWithVersion(id: number, baseUpdatedAt: string, build: (current: AdminSurveyDetail) => VersionedEdit): Promise<AdminSurveyDetail> {
    return this.repo.transaction(async (tx) => {
      const survey = await this.repo.lockSurvey(tx, id);
      if (!survey) throw new AppException('NOT_FOUND', { message: '설문을 찾을 수 없습니다.' });
      if (survey.updatedAt.getTime() !== new Date(baseUpdatedAt).getTime()) throw new AppException('SURVEY_CHANGED');

      const edit = build(await this.mustLoadDetail(tx, id));
      if (edit.questions) {
        if ((await this.repo.countResponses(tx, id)) > 0) throw new AppException('SURVEY_LOCKED');
        await this.writeStructure(tx, id, edit.questions);
      }
      await this.repo.updateSurvey(tx, id, edit.meta ?? {});
      return this.mustLoadDetail(tx, id);
    });
  }

  /* ───────────── 내부 ───────────── */

  /** 문항 DELETE(보기 cascade) → 배열 순서대로 INSERT. 호출 전에 잠금과 응답 수를 확인해야 한다. */
  private async writeStructure(tx: DbExecutor, id: number, input: readonly QuestionInput[]): Promise<void> {
    await this.repo.deleteQuestions(tx, id);
    await this.repo.insertStructure(tx, id, input);
  }

  private async mustLoadDetail(db: DbExecutor, id: number): Promise<AdminSurveyDetail> {
    const detail = await this.loadDetail(db, id);
    if (!detail) throw new Error(`방금 저장한 설문 ${id} 를 다시 읽지 못했습니다`);
    return detail;
  }

  private async loadDetail(db: DbExecutor, id: number): Promise<AdminSurveyDetail | null> {
    const survey = await this.repo.findSurvey(db, id);
    if (!survey) return null;
    // 트랜잭션(tx)에서도 호출되므로 Promise.all 로 병렬 실행하지 않는다
    const { questionRows, optionsByQuestion } = await this.repo.findStructure(db, id);
    const responseCount = await this.repo.countResponses(db, id);
    return {
      id: survey.id,
      title: survey.title,
      description: survey.description,
      status: survey.status,
      isLocked: responseCount > 0,
      responseCount,
      createdAt: survey.createdAt.toISOString(),
      updatedAt: survey.updatedAt.toISOString(),
      questions: toQuestions(questionRows, optionsByQuestion),
    };
  }
}

function toQuestions(questionRows: QuestionRow[], optionsByQuestion: Map<number, OptionRow[]>): Question[] {
  return questionRows.map((q) => ({
    id: q.id,
    type: q.type,
    title: q.title,
    required: q.required,
    position: q.position,
    options: (optionsByQuestion.get(q.id) ?? []).map((o) => ({ id: o.id, label: o.label, position: o.position })),
  }));
}

const toRange = (page: number, pageSize: number) => ({ limit: pageSize, offset: (page - 1) * pageSize });
