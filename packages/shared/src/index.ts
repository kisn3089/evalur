import { z } from 'zod';

// Zod 기본 메시지를 한국어로 (web·api 공통). 화면에 노출되는 규칙은 스키마에 메시지를 직접 적는다.
z.config(z.locales.ko());

export * from './enums.js';
export * from './constants.js';
export * from './errors.js';
export * from './schemas/common.js';
export * from './schemas/auth.js';
export * from './schemas/survey.js';
export * from './schemas/response.js';
export * from './schemas/stats.js';
export * from './schemas/llm.js';
export * from './schemas/assistant.js';
