import { Module } from '@nestjs/common';
import { AdminSurveysController } from './admin-surveys.controller.js';
import { SurveysController } from './surveys.controller.js';
import { SurveysRepository } from './surveys.repository.js';
import { SurveysService } from './surveys.service.js';

@Module({
  controllers: [AdminSurveysController, SurveysController],
  providers: [SurveysRepository, SurveysService],
  exports: [SurveysService],
})
export class SurveysModule {}
