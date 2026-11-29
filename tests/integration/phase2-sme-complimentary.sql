-- Run only inside the isolated local database after synthetic assessment seed.
BEGIN;
DO $$
DECLARE
  issued record;
  expiry timestamptz := now() + interval '1 day';
BEGIN
  SELECT * INTO STRICT issued FROM public.issue_individual_assessment_access_admin_action(
    gen_random_uuid()::text, 'sme_business_health_mri', '1.0.0',
    'Synthetic Participant', 'sme-phase2@example.invalid',
    'complimentary', 'complimentary', 'participant-only', 'participant-choice',
    expiry, 'Synthetic verification', 'phase2-admin', 'administrator'
  );
  IF issued.assessment_slug IS DISTINCT FROM 'sme-business-health-mri'
     OR NOT EXISTS (
       SELECT 1 FROM public.access_tokens
       WHERE issuance_policy_id = issued.policy_id
         AND remaining_uses = 1 AND NOT is_used
         AND recipient_email = 'sme-phase2@example.invalid' AND expires_at = expiry
     ) THEN
    RAISE EXCEPTION 'SME complimentary issuance invariant failed';
  END IF;

  -- Prove the shared RPC can record a manual paid grant, without enabling paid
  -- sales for SME in the application's existing free-priced definition.
  SELECT * INTO STRICT issued FROM public.issue_individual_assessment_access_admin_action(
    gen_random_uuid()::text, 'sme_business_health_mri', '1.0.0',
    'Synthetic Paid Participant', 'sme-manual-paid@example.invalid',
    'paid', 'offline-paid', 'participant-only', 'participant-choice',
    expiry, 'Synthetic invoice INV-TEST', 'phase2-admin', 'administrator'
  );
  IF NOT EXISTS (
    SELECT 1 FROM public.assessment_issuance_policies p
    JOIN public.access_tokens t ON t.issuance_policy_id = p.id
    WHERE p.id = issued.policy_id AND p.funding_type = 'paid'
      AND p.issuance_type = 'offline-paid'
      AND t.recipient_email = 'sme-manual-paid@example.invalid'
      AND t.remaining_uses = 1 AND t.expires_at = expiry
  ) THEN RAISE EXCEPTION 'Synthetic manual paid grant invariant failed'; END IF;
END $$;
ROLLBACK;
