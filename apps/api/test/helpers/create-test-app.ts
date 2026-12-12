import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/bootstrap.js';
import { LLM_PROVIDER_LIST, type LlmProvider } from '../../src/modules/llm/llm-provider.js';

/**
 * 실제 AppModule + main.ts 와 같은 미들웨어. 전역 Guard·Filter 까지 운영과 같은 조건으로 검증한다.
 * llmProviders 를 주면 실제 Claude/OpenAI 대신 가짜 Provider 를 쓴다(네트워크 호출 없음).
 */
export async function createTestApp(options: { llmProviders?: LlmProvider[] } = {}): Promise<NestExpressApplication> {
  let builder = Test.createTestingModule({ imports: [AppModule] });
  if (options.llmProviders) builder = builder.overrideProvider(LLM_PROVIDER_LIST).useValue(options.llmProviders);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  configureApp(app);
  await app.init();
  return app;
}
