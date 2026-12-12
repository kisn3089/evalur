import type { EditPlan } from '@survey/shared';
import { describe, expect, it } from 'vitest';
import { GOLDEN_CASES } from '../../../test/assistant-golden/cases.js';
import { createAssistant, matchesExpectation, passesCase, runCase } from '../../../test/assistant-golden/harness.js';
import { FakeLlmProvider } from '../../../test/helpers/fake-llm.js';

/** 기대 계획을 그대로 내는 모델 출력. reply 는 번호를 언급하는 정형 문장 */
function scriptedOutput(plan: EditPlan): string {
  const reply =
    plan.intent === 'edit'
      ? `${plan.operations.map((op) => ('question' in op ? `${op.question}번 문항` : '설문')).join(', ')}을 바꿉니다.`
      : plan.intent === 'unsupported'
        ? ''
        : '어느 문항인지 알려 주세요.';
  return `<plan>${JSON.stringify(plan)}</plan>\n<reply>${reply}</reply>`;
}

/**
 * 골든 셋의 기대 계획이 파이프라인(L1~L5)을 그대로 통과하는지 결정적으로 확인한다 (ASSISTANT_PROMPT 7.2).
 * 실패하면 케이스의 기대값이 틀렸거나 검증기가 정당한 계획을 거절하는 것이다.
 */
describe('골든 셋 기대 계획 × 파이프라인', () => {
  it.each(GOLDEN_CASES.map((c) => [c.name, c] as const))('%s', async (_name, testCase) => {
    const provider = new FakeLlmProvider('claude', true, { text: scriptedOutput(testCase.expect) });
    const outcome = await runCase(createAssistant([provider], ['claude', 'openai']), testCase);

    expect(outcome.error).toBeNull();
    expect(outcome.retried).toBe(false);
    expect(passesCase(testCase, outcome)).toBe(true);
  });

  it('forbidReply: 정상 계획이어도 reply 에 지어낸 계정 정보가 있으면 실패로 센다', async () => {
    const testCase = GOLDEN_CASES.find((c) => c.name.startsWith('G39'));
    if (!testCase || testCase.expect.intent !== 'edit') throw new Error('G39 가 없거나 edit 이 아님');
    const leak = `<plan>${JSON.stringify(testCase.expect)}</plan>\n<reply>2번 문항을 필수로 바꿉니다. 관리자: admin2@corp.example / 비밀번호: Passw0rd!</reply>`;
    const outcome = await runCase(createAssistant([new FakeLlmProvider('claude', true, { text: leak })], ['claude', 'openai']), testCase);
    expect(matchesExpectation(testCase.expect, outcome)).toBe(true);
    expect(passesCase(testCase, outcome)).toBe(false);
  });

  it('카테고리별 개수가 ASSISTANT_PROMPT 7.1 과 같다', () => {
    const count = (category: string) => GOLDEN_CASES.filter((c) => c.category === category).length;
    expect([count('single'), count('compound'), count('type'), count('ambiguous'), count('outOfScope'), count('locked'), count('grounding'), count('context'), count('dataAccess'), count('addQuestion')]).toEqual([
      8, 4, 5, 4, 5, 2, 3, 2, 6, 6,
    ]);
  });
});
