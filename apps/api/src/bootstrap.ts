import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { JSON_BODY_LIMIT } from './config/constants.js';

/** main.ts 와 테스트(createTestApp)가 같은 미들웨어 구성을 쓰도록 한 곳에 둔다. */
export function configureApp(app: NestExpressApplication): NestExpressApplication {
  app.use(helmet());
  app.use(cookieParser());
  app.useBodyParser('json', { limit: JSON_BODY_LIMIT });
  app.enableShutdownHooks();
  return app;
}
