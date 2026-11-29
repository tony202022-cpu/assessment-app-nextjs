-- Run after phase2-assessment-fixtures.sql in the isolated container.
BEGIN;
DO $$
DECLARE
  company uuid;
  request text := gen_random_uuid()::text;
  billing text := request || '@example.invalid';
  credential text := gen_random_uuid()::text;
  issued record;
  retried record;
  mode text;
BEGIN
  INSERT INTO public.companies(name, manager_name, billing_email, package_size, credits_balance, manager_token)
    VALUES ('Synthetic Phase 2', 'Test Manager', billing, 5, 4, credential)
    RETURNING id INTO company;
  SELECT * INTO STRICT issued FROM public.issue_company_assessment_access_admin_action(
    request || '-zero', company, 'outdoor_sales_mri', '1.0.0', 'Synthetic Phase 2',
    'Test Manager', billing, 0, 'manager-only', request || '-zero',
    'offline-paid', 'participant-choice', NULL, 'fixture-admin', 'administrator'
  );
  IF issued.company_id IS DISTINCT FROM company OR issued.manager_token IS DISTINCT FROM credential
     OR (SELECT credits_balance FROM public.companies WHERE id = company) <> 4
  THEN RAISE EXCEPTION 'Zero top-up changed company identity or credits'; END IF;
  SELECT * INTO STRICT issued FROM public.issue_company_assessment_access_admin_action(
    request || '-positive', company, 'outdoor_sales_mri', '1.0.0', 'Synthetic Phase 2',
    'Test Manager', billing, 2, 'manager-only', request || '-positive',
    'offline-paid', 'participant-choice', NULL, 'fixture-admin', 'administrator'
  );
  SELECT * INTO STRICT retried FROM public.issue_company_assessment_access_admin_action(
    request || '-positive', company, 'outdoor_sales_mri', '1.0.0', 'Synthetic Phase 2',
    'Test Manager', billing, 2, 'manager-only', request || '-positive',
    'offline-paid', 'participant-choice', NULL, 'fixture-admin', 'administrator'
  );
  IF issued.audit_id IS NULL OR retried.audit_id IS DISTINCT FROM issued.audit_id
     OR retried.employee_token IS DISTINCT FROM issued.employee_token
     OR issued.manager_token IS DISTINCT FROM credential
     OR (SELECT credits_balance FROM public.companies WHERE id = company) <> 6
     OR (SELECT package_size FROM public.companies WHERE id = company) <> 7
     OR (SELECT count(*) FROM public.credit_transactions WHERE company_id = company AND amount = 2) <> 1
  THEN RAISE EXCEPTION 'Positive top-up or idempotency invariant failed'; END IF;
  BEGIN
    PERFORM public.issue_company_assessment_access_admin_action(
      request || '-duplicate', NULL::uuid, 'outdoor_sales_mri', '1.0.0',
      'Synthetic Phase 2', 'Test Manager', billing, 1, 'manager-only',
      request || '-duplicate', 'offline-paid', 'participant-choice', NULL,
      'fixture-admin', 'administrator'
    );
    RAISE EXCEPTION 'Duplicate was accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'duplicate_company' THEN RAISE; END IF;
  END;

  SELECT * INTO STRICT issued FROM public.issue_company_assessment_access_admin_action(
    request || '-gift', company, 'outdoor_sales_mri', '1.0.0', 'Synthetic Phase 2',
    'Test Manager', billing, 3, 'participant-and-manager', request || '-gift',
    'complimentary', 'participant-choice', NULL, 'fixture-admin', 'administrator'
  );
  IF issued.audit_id IS NULL OR issued.manager_token IS DISTINCT FROM credential
     OR (SELECT credits_balance FROM public.companies WHERE id = company) <> 9
  THEN RAISE EXCEPTION 'Complimentary top-up did not preserve company or add credits'; END IF;

  FOREACH mode IN ARRAY ARRAY['offline-paid','complimentary'] LOOP
    SELECT * INTO STRICT issued FROM public.issue_company_assessment_access_admin_action(
      request || '-new-' || mode, NULL::uuid, 'outdoor_sales_mri', '1.0.0',
      'Synthetic New ' || mode, 'Test Manager', request || mode || '@example.invalid',
      2, 'manager-only', request || '-new-' || mode, mode, 'participant-choice', NULL,
      'fixture-admin', 'administrator'
    );
    IF issued.company_id IS NULL OR issued.audit_id IS NULL
       OR issued.manager_token IS NULL OR issued.employee_token IS NULL
       OR (SELECT credits_balance FROM public.companies WHERE id = issued.company_id) <> 2
    THEN RAISE EXCEPTION 'New company issuance invariant failed for %', mode; END IF;
  END LOOP;
END $$;
ROLLBACK;
