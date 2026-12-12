import { Body, Controller, HttpCode, Inject, Param, Post } from '@nestjs/common';
import {
  type IdParam,
  idParamSchema,
  responseSubmitResultSchema,
  responseSubmitSchema,
  type ResponseSubmitResult,
  type SessionUser,
} from '@survey/shared';
import type { z } from 'zod';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { ResponsesService } from './responses.service.js';

@Controller('surveys/:id/responses')
export class ResponsesController {
  constructor(@Inject(ResponsesService) private readonly responses: ResponsesService) {}

  /** 응답자 전용 — 관리자 응답이 집계에 섞이지 않게 한다. user_id 는 세션에서만 가져온다. */
  @Roles('respondent')
  @Post()
  @HttpCode(201)
  async submit(
    @Param(new ZodValidationPipe(idParamSchema)) { id }: IdParam,
    @Body(new ZodValidationPipe(responseSubmitSchema)) body: z.output<typeof responseSubmitSchema>,
    @CurrentUser() user: SessionUser,
  ): Promise<ResponseSubmitResult> {
    return responseSubmitResultSchema.parse(await this.responses.submit(id, user, body.answers));
  }
}
