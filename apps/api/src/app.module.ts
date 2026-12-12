import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { AllExceptionsFilter } from './common/errors/all-exceptions.filter.js';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard.js';
import { RolesGuard } from './common/guards/roles.guard.js';
import { AppConfigModule } from './config/config.module.js';
import { DbModule } from './db/db.module.js';
import { HealthController } from './health/health.controller.js';
import { AssistantModule } from './modules/assistant/assistant.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { LlmModule } from './modules/llm/llm.module.js';
import { ResponsesModule } from './modules/responses/responses.module.js';
import { StatsModule } from './modules/stats/stats.module.js';
import { SummariesModule } from './modules/summaries/summaries.module.js';
import { SurveysModule } from './modules/surveys/surveys.module.js';

@Module({
  imports: [AppConfigModule, DbModule, AuthModule, SurveysModule, ResponsesModule, StatsModule, LlmModule, SummariesModule, AssistantModule],
  controllers: [HealthController],
  providers: [
    // 등록 순서대로 실행: 인증(JwtAuthGuard) → 역할(RolesGuard). 검증 Pipe 는 Guard 다음에 실행된다.
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
