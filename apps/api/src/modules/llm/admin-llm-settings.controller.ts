import { Body, Controller, Get, Inject, Put } from '@nestjs/common';
import {
  type LlmSettingsView,
  llmSettingsUpdateSchema,
  llmSettingsViewSchema,
  type SessionUser,
} from '@survey/shared';
import type { z } from 'zod';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { SettingsService } from '../settings/settings.service.js';
import { LlmService } from './llm.service.js';

/** F-SUM-3: LLM Provider 우선순위 설정 (관리자). 키 값은 응답에 담지 않고 등록 여부만 알린다. */
@Roles('admin')
@Controller('admin/settings/llm')
export class AdminLlmSettingsController {
  constructor(
    @Inject(LlmService) private readonly llm: LlmService,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  @Get()
  async get(): Promise<LlmSettingsView> {
    return llmSettingsViewSchema.parse(await this.llm.view());
  }

  @Put()
  async update(
    @Body(new ZodValidationPipe(llmSettingsUpdateSchema)) body: z.output<typeof llmSettingsUpdateSchema>,
    @CurrentUser() user: SessionUser,
  ): Promise<LlmSettingsView> {
    await this.settings.setLlmProviderOrder(body.providerOrder, user.id);
    return llmSettingsViewSchema.parse(await this.llm.view());
  }
}
