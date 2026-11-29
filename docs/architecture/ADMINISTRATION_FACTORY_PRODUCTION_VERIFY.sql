-- Read-only post-apply verification; target nktudlclsxorfcdifvsm.
BEGIN READ ONLY;
DO $verify$
DECLARE
  sig text;
  obj regprocedure;
  tbl text;
  caller text;
BEGIN
  FOREACH sig IN ARRAY ARRAY[
    'public.adjust_company_credits_admin_action(uuid,text,integer,text,text,text,text,uuid)',
    'public.reserve_report_email(uuid)',
    'public.issue_individual_assessment_access_admin_action(text,text,text,text,text,text,text,text,text,timestamptz,text,text,text)',
    'public.restore_company_credit_admin_action(uuid,text,text,text,text)',
    'public.adjust_company_credits_admin_action(uuid,text,integer,text,text,text,text)',
    'public.issue_company_assessment_access_admin_action(text,uuid,text,text,text,text,text,integer,text,text,text,text,timestamptz,text,text)',
    'public.issue_company_assessment_access_admin_action(text,text,text,text,text,text,integer,text,text,text,text,timestamptz,text,text)',
    'public.issue_company_assessment_access_admin_action(text,text,text,text,text,text,integer,text,text,text,text)',
    'public.start_assessment_with_credit(text,text,text,text,text,text,uuid)',
    'public.activate_offline_company(text,text,integer,text,timestamptz)'
  ] LOOP
    obj := to_regprocedure(sig);
    IF obj IS NULL OR has_function_privilege('anon',obj,'EXECUTE')
       OR has_function_privilege('authenticated',obj,'EXECUTE')
       OR NOT has_function_privilege('service_role',obj,'EXECUTE') THEN
      RAISE EXCEPTION 'Missing RPC or unexpected grants: %', sig;
    END IF;
  END LOOP;
  FOREACH tbl IN ARRAY ARRAY['public.assessment_admin_delivery','public.report_email_throttle'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = to_regclass(tbl) AND relrowsecurity) THEN
      RAISE EXCEPTION 'Expected private RLS-enabled table: %', tbl;
    END IF;
    FOREACH caller IN ARRAY ARRAY['anon','authenticated'] LOOP
      IF has_table_privilege(caller,tbl,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') THEN
        RAISE EXCEPTION 'Unexpected table grants: %, %', tbl, caller;
      END IF;
    END LOOP;
    IF NOT (has_table_privilege('service_role',tbl,'SELECT')
        AND has_table_privilege('service_role',tbl,'INSERT')
        AND has_table_privilege('service_role',tbl,'UPDATE')) THEN
      RAISE EXCEPTION 'Missing service access: %', tbl;
    END IF;
  END LOOP;
  FOREACH caller IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF NOT has_table_privilege(caller,'public.assessments','SELECT')
       OR has_table_privilege(caller,'public.assessments','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
       OR has_any_column_privilege(caller,'public.assessments','INSERT,UPDATE,REFERENCES') THEN
      RAISE EXCEPTION 'Assessment catalog must be readable, not writable, for %', caller;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM public.assessment_admin_delivery r
      JOIN public.assessments a ON a.id = r.assessment_id
      WHERE a.status='active' AND r.definition_version='1.0.0'
      AND r.named_enabled AND r.complimentary_enabled AND r.funding =
        CASE WHEN a.id IN ('outdoor_sales_scan','sales_manager_scan') THEN 'free' ELSE 'premium' END
      AND a.id IN ('outdoor_sales_scan','sales_manager_scan','outdoor_sales_mri',
        'sales_manager_mri','lawyer_client_conversion_mri','sme_business_health_mri')) <> 6 THEN
    RAISE EXCEPTION 'Registration check failed.';
  END IF;
END
$verify$;
DO $guard_verify$
DECLARE
  routine regprocedure := to_regprocedure('public.protect_attempt_authorization_metadata()');
BEGIN
  IF routine IS NULL OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger t
    JOIN pg_catalog.pg_proc p ON p.oid = t.tgfoid
    WHERE t.tgrelid = 'public.quiz_attempts'::regclass
      AND t.tgname = 'protect_attempt_authorization_metadata'
      AND t.tgfoid = routine AND t.tgenabled = 'O' AND t.tgtype = 23
      AND NOT p.prosecdef AND NOT t.tgisinternal
  ) THEN
    RAISE EXCEPTION 'Server-owned attempt authorization trigger is not installed and enabled';
  END IF;
  IF has_function_privilege('anon',routine,'EXECUTE')
     OR has_function_privilege('authenticated',routine,'EXECUTE') THEN
    RAISE EXCEPTION 'Unexpected browser execution grants on attempt authorization trigger';
  END IF;
END
$guard_verify$;
SELECT 'PASS: registrations, RPC permissions, catalog grants and attempt authorization trigger' AS result;
COMMIT;
