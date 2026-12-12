import { Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import {
  type IdParam,
  idParamSchema,
  type QuestionSummary,
  questionSummarySchema,
  type SummaryList,
  summaryListSchema,
} from '@survey/shared';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { SummariesService } from './summaries.service.js';

const idPipe = new ZodValidationPipe(idParamSchema);

/** F-SUM-1~3 (관리자) */
@Roles('admin')
@Controller('admin')
export class AdminSummariesController {
  constructor(@Inject(SummariesService) private readonly summaries: SummariesService) {}

  @Get('surveys/:id/summaries')
  async list(@Param(idPipe) { id }: IdParam): Promise<SummaryList> {
    return summaryListSchema.parse(await this.summaries.list(id));
  }

  /** 생성·갱신. 키가 없으면 503 LLM_DISABLED, 모든 Provider 실패면 502 LLM_FAILED(기존 요약 유지) */
  @Post('questions/:id/summary')
  @HttpCode(200)
  async summarize(@Param(idPipe) { id }: IdParam): Promise<QuestionSummary> {
    return questionSummarySchema.parse(await this.summaries.summarize(id));
  }
}
