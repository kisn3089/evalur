import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post, Put, Query } from '@nestjs/common';
import {
  type AdminSurveyDetail,
  adminSurveyDetailSchema,
  type AdminSurveyPage,
  adminSurveyPageSchema,
  type IdParam,
  idParamSchema,
  type PageQuery,
  pageQuerySchema,
  type SessionUser,
  surveyCreateSchema,
  surveyMetaUpdateSchema,
  surveyStructureSchema,
} from '@survey/shared';
import type { z } from 'zod';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { SurveysService } from './surveys.service.js';

const idPipe = new ZodValidationPipe(idParamSchema);

/** 관리자 전용 (F-SVY). 클래스 단위 @Roles 로 모든 메서드에 적용된다. 응답은 반환 직전에 shared 스키마로 parse. */
@Roles('admin')
@Controller('admin/surveys')
export class AdminSurveysController {
  constructor(@Inject(SurveysService) private readonly surveys: SurveysService) {}

  @Get()
  async list(@Query(new ZodValidationPipe(pageQuerySchema)) query: PageQuery): Promise<AdminSurveyPage> {
    return adminSurveyPageSchema.parse(await this.surveys.listForAdmin(query));
  }

  /** F-SVY-1: 생성. 상태는 항상 draft */
  @Post()
  @HttpCode(201)
  async create(
    @Body(new ZodValidationPipe(surveyCreateSchema)) body: z.output<typeof surveyCreateSchema>,
    @CurrentUser() user: SessionUser,
  ): Promise<AdminSurveyDetail> {
    return adminSurveyDetailSchema.parse(await this.surveys.create(body, user.id));
  }

  @Get(':id')
  async detail(@Param(idPipe) { id }: IdParam): Promise<AdminSurveyDetail> {
    return adminSurveyDetailSchema.parse(await this.surveys.getDetail(id));
  }

  /** F-SVY-3·4: 제목·설명·상태. 응답이 있어도 허용 */
  @Patch(':id')
  async updateMeta(
    @Param(idPipe) { id }: IdParam,
    @Body(new ZodValidationPipe(surveyMetaUpdateSchema)) body: z.output<typeof surveyMetaUpdateSchema>,
  ): Promise<AdminSurveyDetail> {
    return adminSurveyDetailSchema.parse(await this.surveys.updateMeta(id, body));
  }

  /** F-SVY-1~3: 문항 구조 전체 교체. 응답이 있으면 409 SURVEY_LOCKED */
  @Put(':id/questions')
  async replaceStructure(
    @Param(idPipe) { id }: IdParam,
    @Body(new ZodValidationPipe(surveyStructureSchema)) body: z.output<typeof surveyStructureSchema>,
  ): Promise<AdminSurveyDetail> {
    return adminSurveyDetailSchema.parse(await this.surveys.replaceStructure(id, body.questions));
  }
}
