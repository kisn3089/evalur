import { Controller, Get, Inject, Param, Query } from '@nestjs/common';
import {
  type IdParam,
  idParamSchema,
  type PageQuery,
  pageQuerySchema,
  type RespondentSurveyDetail,
  respondentSurveyDetailSchema,
  type RespondentSurveyPage,
  respondentSurveyPageSchema,
  type SessionUser,
} from '@survey/shared';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { SurveysService } from './surveys.service.js';

/** 응답 화면용 조회 (로그인 사용자 모두). 제출은 ResponsesController(@Roles('respondent')). */
@Controller('surveys')
export class SurveysController {
  constructor(@Inject(SurveysService) private readonly surveys: SurveysService) {}

  @Get()
  async list(
    @Query(new ZodValidationPipe(pageQuerySchema)) query: PageQuery,
    @CurrentUser() user: SessionUser,
  ): Promise<RespondentSurveyPage> {
    return respondentSurveyPageSchema.parse(await this.surveys.listForRespondent(user, query));
  }

  @Get(':id')
  async detail(
    @Param(new ZodValidationPipe(idParamSchema)) { id }: IdParam,
    @CurrentUser() user: SessionUser,
  ): Promise<RespondentSurveyDetail> {
    return respondentSurveyDetailSchema.parse(await this.surveys.getForRespondent(id, user));
  }
}
