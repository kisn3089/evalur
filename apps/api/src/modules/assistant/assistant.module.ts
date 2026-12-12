import { Module } from '@nestjs/common';
import { LlmModule } from '../llm/llm.module.js';
import { SurveysModule } from '../surveys/surveys.module.js';
import { AdminAssistantController } from './admin-assistant.controller.js';
import { AssistantService } from './assistant.service.js';

@Module({
  imports: [SurveysModule, LlmModule],
  controllers: [AdminAssistantController],
  providers: [AssistantService],
})
export class AssistantModule {}
