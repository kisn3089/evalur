-- 문항별 응답 결과 집계 저장 프로시저.
-- 호출: CALL sp_survey_stats(<survey_id>, NULL)  →  INOUT p_result(jsonb) 한 행 반환
-- 출력 형태는 packages/shared/src/schemas/stats.ts (surveyStatsSchema) 가 계약(SSOT)이다.
-- 수정 시 이 파일을 고치지 말고 새 custom 마이그레이션에 CREATE OR REPLACE 로 전체 정의를 다시 작성한다.
CREATE OR REPLACE PROCEDURE sp_survey_stats(
  IN    p_survey_id integer,
  INOUT p_result    jsonb DEFAULT NULL
)
LANGUAGE plpgsql
AS $$
DECLARE
  v_total integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM surveys WHERE id = p_survey_id) THEN
    -- api 에서 SQLSTATE P0002 → HTTP 404 로 변환
    RAISE EXCEPTION 'survey % not found', p_survey_id USING ERRCODE = 'P0002';
  END IF;

  SELECT count(*)::int INTO v_total
  FROM responses
  WHERE survey_id = p_survey_id;

  SELECT jsonb_build_object(
           'surveyId',       p_survey_id,
           'totalResponses', v_total,
           -- 문항이 없으면 jsonb_agg 가 NULL 이므로 빈 배열로 보정
           'questions',      COALESCE(jsonb_agg(q.stat ORDER BY q.position), '[]'::jsonb)
         )
  INTO p_result
  FROM (
    SELECT
      qu.position,
      jsonb_build_object(
        'questionId',    qu.id,
        'title',         qu.title,
        'type',          qu.type,
        'position',      qu.position,
        'answeredCount', ac.cnt,

        -- 선택형: 응답 0건인 보기도 포함 (LEFT JOIN). 비율 분모 = 해당 문항 응답자 수
        'options', CASE WHEN qu.type IN ('single_choice', 'multiple_choice') THEN (
          SELECT COALESCE(jsonb_agg(jsonb_build_object(
                   'optionId', o.id,
                   'label',    o.label,
                   'count',    o.cnt,
                   'ratio',    CASE WHEN ac.cnt = 0 THEN 0
                                    ELSE round(o.cnt * 100.0 / ac.cnt, 1) END
                 ) ORDER BY o.position), '[]'::jsonb)
          FROM (
            SELECT op.id, op.label, op.position, count(a.id)::int AS cnt
            FROM question_options op
            LEFT JOIN answers a ON a.option_id = op.id
            WHERE op.question_id = qu.id
            GROUP BY op.id, op.label, op.position
          ) o
        ) END,

        -- 척도형: 평균 + 1~5 점수별 분포 (0건 점수 포함). 범위는 shared SCALE_MIN/MAX, CHECK 제약과 동일
        'scale', CASE WHEN qu.type = 'scale' THEN (
          SELECT jsonb_build_object(
                   'average', (SELECT round(avg(a.scale_value), 2)
                               FROM answers a
                               WHERE a.question_id = qu.id),
                   'distribution', jsonb_agg(jsonb_build_object('value', s.v, 'count', s.cnt) ORDER BY s.v)
                 )
          FROM (
            SELECT g.v, count(a.id)::int AS cnt
            FROM generate_series(1, 5) AS g(v)
            LEFT JOIN answers a ON a.question_id = qu.id AND a.scale_value = g.v
            GROUP BY g.v
          ) s
        ) END,

        -- 주관식: 개수만. 원문 조회·LLM 요약은 별도 API
        'textCount', CASE WHEN qu.type = 'text' THEN (
          SELECT count(*)::int
          FROM answers a
          WHERE a.question_id = qu.id AND a.text_value IS NOT NULL
        ) END
      ) AS stat
    FROM questions qu
    -- 문항별 실제 응답자 수 (다중 선택은 한 응답에 행이 여러 개 → DISTINCT)
    CROSS JOIN LATERAL (
      SELECT count(DISTINCT a.response_id)::int AS cnt
      FROM answers a
      WHERE a.question_id = qu.id
    ) ac
    WHERE qu.survey_id = p_survey_id
  ) q;
END;
$$;
