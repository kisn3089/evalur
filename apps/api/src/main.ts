import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp } from './bootstrap.js';
import { loadEnv } from './config/env.js';

async function bootstrap() {
  // 환경변수가 잘못되면 Nest 부팅 전에 바로 종료한다
  const env = loadEnv();
  const app = configureApp(await NestFactory.create<NestExpressApplication>(AppModule));
  await app.listen(env.API_PORT, '0.0.0.0');
}
await bootstrap();
