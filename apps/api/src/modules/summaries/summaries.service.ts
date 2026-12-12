import { Inject, Injectable } from '@nestjs/common';
import type { QuestionSummary, SummaryList } from '@survey/shared';
import { AppException } from '../../common/errors/app.exception.js';
import { LlmService } from '../llm/llm.service.js';
import { buildSummaryPrompt } from '../llm/summary-prompt.js';
import { SummariesRepository } from './summaries.repository.js';

type SummaryRow = Awaited<ReturnType<SummariesRepository['upsertSummary']>>;

const toView = (row: SummaryRow, currentAnswerCount: number): QuestionSummary => ({
  questionId: row.questionId,
  summary: row.summary,
  provider: row.provider,
  model: row.model,
  answerCount: row.answerCount,
  currentAnswerCount,
  isStale: currentAnswerCount !== row.answerCount,
  createdAt: row.createdAt.toISOString(),
});

@Injectable()
export class SummariesService {
  constructor(
    @Inject(SummariesRepository) private readonly repo: SummariesRepository,
    @Inject(LlmService) private readonly llm: LlmService,
  ) {}

  /** 설문의 저장된 요약과 LLM 사용 가능 여부. 키가 없어도 200 (화면이 버튼을 끄는 데 쓴다). */
  async list(surveyId: number): Promise<SummaryList> {
    if (!(await this.repo.surveyExists(surveyId))) {
      throw new AppException('NOT_FOUND', { message: '설문을 찾을 수 없습니다.' });
    }
    const view = await this.llm.view();
    const rows = await this.repo.listForSurvey(surveyId);
    return {
      llmEnabled: view.activeOrder.length > 0,
      activeOrder: view.activeOrder,
      items: rows.map((r) => toView(r.summary, r.currentCount ?? 0)),
    };
  }

  /**
   * F-SUM-1~3: 주관식 문항 요약 생성·갱신.
   * LLM 호출은 LlmService 가 우선순위·fallback 으로 처리하고, 실제로 응답한 Provider·모델을 저장한다.
   */
  async summarize(questionId: number): Promise<QuestionSummary> {
    const question = await this.repo.findQuestion(questionId);
    if (!question) throw new AppException('NOT_FOUND', { message: '문항을 찾을 수 없습니다.' });
    if (question.type !== 'text') {
      throw new AppException('VALIDATION_FAILED', { message: '주관식 문항만 요약할 수 있습니다.' });
    }
    // 키가 없으면 응답을 읽기 전에 바로 503 — 다른 검증보다 "기능이 꺼져 있음"을 먼저 알린다
    if (!(await this.llm.isEnabled())) throw new AppException('LLM_DISABLED');

    const total = await this.repo.countTextAnswers(questionId);
    if (total === 0) throw new AppException('VALIDATION_FAILED', { message: '요약할 주관식 응답이 없습니다.' });

    const prompt = buildSummaryPrompt({
      questionTitle: question.title,
      answers: await this.repo.latestTextAnswers(questionId),
    });
    const result = await this.llm.generate(prompt);
    const saved = await this.repo.upsertSummary({
      questionId,
      summary: result.text,
      provider: result.provider,
      model: result.model,
      answerCount: total,
    });
    return toView(saved, total);
  }
}
