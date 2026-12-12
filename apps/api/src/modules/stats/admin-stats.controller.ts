import { Controller, Get, Inject, Param, Query } from '@nestjs/common';
import {
  type IdParam,
  idParamSchema,
  type SurveyStats,
  surveyStatsSchema,
  type TextAnswerPage,
  textAnswerPageSchema,
  textAnswersQuerySchema,
} from '@survey/shared';
import type { z } from 'zod';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { StatsService } from './stats.service.js';

const idPipe = new ZodValidationPipe(idParamSchema);

/** F-STAT (관리자) */
@Roles('admin')
@Controller('admin')
export class AdminStatsController {
  constructor(@Inject(StatsService) private readonly stats: StatsService) {}

  /** 문항별 집계 — CALL sp_survey_stats */
  @Get('surveys/:id/stats')
  async surveyStats(@Param(idPipe) { id }: IdParam): Promise<SurveyStats> {
    return surveyStatsSchema.parse(await this.stats.getSurveyStats(id));
  }

  @Get('questions/:id/text-answers')
  async textAnswers(
    @Param(idPipe) { id }: IdParam,
    @Query(new ZodValidationPipe(textAnswersQuerySchema)) query: z.output<typeof textAnswersQuerySchema>,
  ): Promise<TextAnswerPage> {
    return textAnswerPageSchema.parse(await this.stats.getTextAnswers(id, query.cursor, query.limit));
  }
}
