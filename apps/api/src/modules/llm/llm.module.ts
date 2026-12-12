import { Module } from '@nestjs/common';
import { APP_ENV } from '../../config/config.module.js';
import type { AppEnv } from '../../config/env.js';
import { SettingsModule } from '../settings/settings.module.js';
import { AdminLlmSettingsController } from './admin-llm-settings.controller.js';
import { ClaudeProvider } from './claude.provider.js';
import { LLM_PROVIDER_LIST, type LlmProvider } from './llm-provider.js';
import { LlmService } from './llm.service.js';
import { OpenAiProvider } from './openai.provider.js';

@Module({
  imports: [SettingsModule],
  controllers: [AdminLlmSettingsController],
  providers: [
    {
      provide: LLM_PROVIDER_LIST,
      inject: [APP_ENV],
      useFactory: (env: AppEnv): LlmProvider[] => [
        new ClaudeProvider(env.ANTHROPIC_API_KEY, env.ANTHROPIC_MODEL),
        new OpenAiProvider(env.OPENAI_API_KEY, env.OPENAI_MODEL),
      ],
    },
    LlmService,
  ],
  exports: [LlmService],
})
export class LlmModule {}
