import { Body, Controller, HttpCode, Inject, Logger, Post, Res } from '@nestjs/common';
import {
  type AdminSurveyDetail,
  adminSurveyDetailSchema,
  type AssistantApplyRequest,
  assistantApplyRequestSchema,
  type AssistantMessageRequest,
  assistantMessageRequestSchema,
  assistantStreamEventSchema,
  ERROR_MESSAGES,
} from '@survey/shared';
import type { Response } from 'express';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { openSse } from '../../common/http/sse.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { AssistantService } from './assistant.service.js';

/** F-AST-1~3 (관리자) — docs/ASSISTANT_DESIGN.md 5장 */
@Roles('admin')
@Controller('admin/assistant')
export class AdminAssistantController {
  private readonly logger = new Logger(AdminAssistantController.name);

  constructor(@Inject(AssistantService) private readonly assistant: AssistantService) {}

  /**
   * 응답은 text/event-stream. `@Sse()` 는 GET 만 지원해서 `@Res()` 로 직접 쓴다 — 이 프로젝트에서 응답을 직접 쓰는 유일한 핸들러.
   * prepare() 의 예외(400·404·503)는 헤더를 보내기 전이라 전역 필터가 일반 JSON 에러로 응답한다. 그 뒤의 오류는 error 이벤트다.
   */
  @Post('messages')
  async messages(
    @Body(new ZodValidationPipe(assistantMessageRequestSchema)) body: AssistantMessageRequest,
    @Res() res: Response,
  ): Promise<void> {
    const turn = await this.assistant.prepare(body);
    const sse = openSse(res, assistantStreamEventSchema);
    try {
      for await (const event of this.assistant.run(turn, sse.signal)) sse.send(event);
    } catch (error) {
      this.logger.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
      sse.send({ type: 'error', code: 'INTERNAL_ERROR', message: ERROR_MESSAGES.INTERNAL_ERROR });
    } finally {
      sse.close();
    }
  }

  /** 관리자가 변경안 카드에서 [적용]. 409 SURVEY_CHANGED·SURVEY_LOCKED, 422 EDIT_PLAN_INVALID */
  @Post('apply')
  @HttpCode(200)
  async apply(@Body(new ZodValidationPipe(assistantApplyRequestSchema)) body: AssistantApplyRequest): Promise<AdminSurveyDetail> {
    return adminSurveyDetailSchema.parse(await this.assistant.apply(body));
  }
}
