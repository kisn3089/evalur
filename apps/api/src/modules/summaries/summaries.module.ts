import { Module } from '@nestjs/common';
import { LlmModule } from '../llm/llm.module.js';
import { AdminSummariesController } from './admin-summaries.controller.js';
import { SummariesRepository } from './summaries.repository.js';
import { SummariesService } from './summaries.service.js';

@Module({
  imports: [LlmModule],
  controllers: [AdminSummariesController],
  providers: [SummariesRepository, SummariesService],
})
export class SummariesModule {}
