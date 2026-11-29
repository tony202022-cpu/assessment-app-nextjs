-- Isolated verification only. No persistent fixture records.
BEGIN;
INSERT INTO auth.users (id, email)
VALUES ('aeeffa01-0000-4000-8000-000000000001', 'attempt-guard@example.invalid');
INSERT INTO public.assessment_issuance_policies (
  id, assessment_definition_id, assessment_definition_version,
  access_type, funding_type, report_visibility, commercial_reference, issued_by
) VALUES (
  'aeeffa01-0000-4000-8000-000000000002', 'sme_business_health_mri', '1.0.0',
  'individual', 'complimentary', 'admin-only', 'Synthetic guard test', 'local-test'
);
INSERT INTO public.quiz_attempts (id, user_id, assessment_id, language,
  total_questions, score, answers, issuance_policy_id)
VALUES ('aeeffa01-0000-4000-8000-000000000003', 'aeeffa01-0000-4000-8000-000000000001',
  'sme_business_health_mri', 'en', 1, 0, '[]',
  'aeeffa01-0000-4000-8000-000000000002');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'aeeffa01-0000-4000-8000-000000000001', true);
DO $test$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.quiz_attempts WHERE id = 'aeeffa01-0000-4000-8000-000000000003') THEN
    RAISE EXCEPTION 'Invalid test: owner cannot read seeded attempt';
  END IF;
  BEGIN
    UPDATE public.quiz_attempts SET issuance_policy_id = NULL
    WHERE id = 'aeeffa01-0000-4000-8000-000000000003';
    RAISE EXCEPTION 'Policy change was not rejected';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'Attempt authorization metadata is server-controlled' THEN RAISE; END IF;
  END;
  BEGIN
    INSERT INTO public.quiz_attempts (user_id, assessment_id, language, total_questions,
      score, answers, issuance_policy_id)
    VALUES ('aeeffa01-0000-4000-8000-000000000001', 'sme_business_health_mri',
      'en', 1, 0, '[]', 'aeeffa01-0000-4000-8000-000000000002');
    RAISE EXCEPTION 'Client policy attachment was not rejected';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'Attempt authorization metadata is server-controlled' THEN RAISE; END IF;
  END;
  INSERT INTO public.quiz_attempts (id, user_id, assessment_id, language, total_questions, score, answers)
  VALUES ('aeeffa01-0000-4000-8000-000000000004', 'aeeffa01-0000-4000-8000-000000000001',
    'outdoor_sales_scan', 'en', 1, 0, '[]');
  UPDATE public.quiz_attempts SET answers = '[{"questionId":"synthetic","selectedOptionIndex":0}]'
  WHERE id = 'aeeffa01-0000-4000-8000-000000000004';
  IF NOT FOUND THEN RAISE EXCEPTION 'Progress save did not update a row'; END IF;
END
$test$;
RESET ROLE;
SET LOCAL ROLE service_role;
UPDATE public.quiz_attempts SET score = 1, total_percentage = 100, completed_at = now()
WHERE id = 'aeeffa01-0000-4000-8000-000000000003';
DO $test$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.quiz_attempts q
    JOIN public.assessment_issuance_policies p ON p.id = q.issuance_policy_id
    WHERE q.id = 'aeeffa01-0000-4000-8000-000000000003'
      AND q.completed_at IS NOT NULL AND q.total_percentage = 100 AND p.report_visibility = 'admin-only'
  ) THEN RAISE EXCEPTION 'Expected server completion with original visibility'; END IF;
END
$test$;
RESET ROLE;
ROLLBACK;
