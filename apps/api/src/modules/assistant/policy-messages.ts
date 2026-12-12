import type { AdminSurveyListItem, AssistantIntent, UnsupportedReason } from '@survey/shared';

/*
 * 서버 고정 문구 (docs/ASSISTANT_DESIGN.md 4.3).
 * 지원하지 않는 기능은 모델의 <reply> 대신 이 문구로 거절한다 — 모델이 정책을 틀리게 설명할 위험을 없앤다.
 */

export type LockedContext = { surveyId: number; responseCount: number };

/** survey 는 대상 설문이 정해진 턴에서만 있다 (여러 설문을 가리킨 턴은 null) */
export function refusalMessage(reason: UnsupportedReason, survey: LockedContext | null): string {
  switch (reason) {
    case 'locked':
      // 숫자 뒤 조사(은/는)는 숫자마다 달라서 받침과 무관한 '에는'을 쓴다
      return survey
        ? `죄송해요. 설문 #${survey.surveyId}에는 응답이 ${survey.responseCount}건 있어 문항 구조를 바꿀 수 없습니다. 제목과 설명은 바꿀 수 있어요.`
        : '죄송해요. 응답이 있는 설문은 문항 구조를 바꿀 수 없습니다. 제목과 설명은 바꿀 수 있어요.';
    case 'create_survey':
      return '죄송해요. 설문을 새로 만드는 기능은 지원되지 않습니다. 설문 관리 화면에서 만들어 주세요.';
    case 'status_change':
      return '죄송해요. 발행·마감 같은 상태 변경은 지원되지 않습니다. 설문 편집 화면에서 바꿔 주세요.';
    case 'delete_survey':
      return '죄송해요. 설문 삭제는 지원되지 않는 기능입니다.';
    case 'multiple_surveys':
      return '죄송해요. 한 번에 여러 설문을 고치는 기능은 지원되지 않습니다. 설문 하나씩 요청해 주세요.';
    case 'generate_text':
      return '죄송해요. 문구를 새로 짓거나 다듬는 기능은 지원되지 않습니다. 바꿀 문구를 직접 적어 주시면 그대로 반영할게요.';
    case 'other':
      return '죄송해요. 지원되지 않는 기능입니다. 설문의 문항·보기 수정을 도와드릴 수 있어요.';
    default:
      return reason satisfies never;
  }
}

/** P8: 대상 설문을 알 수 없을 때. LLM 을 부르지 않는다. */
export function missingTargetMessage(recent: readonly Pick<AdminSurveyListItem, 'id' | 'title'>[]): string {
  const lines = ['어느 설문을 고칠까요? 메시지에 "id 4"처럼 설문 id를 적어 주세요.'];
  if (recent.length > 0) lines.push('', '최근 수정한 설문:', ...recent.map((s) => `#${s.id} ${s.title}`));
  return lines.join('\n');
}

/** 모델이 reply 를 비웠을 때 대신 보내는 문구 (unsupported 는 refusalMessage) */
export function fallbackReply(intent: Exclude<AssistantIntent, 'unsupported'>): string {
  switch (intent) {
    case 'edit':
      return '다음 변경을 제안합니다.';
    case 'clarify':
      return '요청을 정확히 이해하지 못했어요. 문항 번호와 바꿀 내용을 구체적으로 적어 주세요.';
    case 'info':
      return '설문 구조를 확인했어요.';
    default:
      return intent satisfies never;
  }
}

/** 재시도까지 모두 형식 검증에 실패했을 때 (LLM_FAILED 이벤트의 메시지) */
export const PLAN_FAILED_MESSAGE = '요청을 변경안으로 바꾸지 못했습니다. 문항 번호와 바꿀 내용을 구체적으로 적어 주세요.';

/** 스트림 도중 Provider 가 끊겼을 때 */
export const STREAM_INTERRUPTED_MESSAGE = '응답을 받는 중에 연결이 끊겼습니다. 다시 시도해 주세요.';
