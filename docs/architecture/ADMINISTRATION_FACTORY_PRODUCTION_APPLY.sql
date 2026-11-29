-- REVIEW ONLY until coordinated approval; target nktudlclsxorfcdifvsm.
-- Run this entire file in one SQL Editor execution. Any exception aborts the transaction.
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $preflight$
BEGIN
  IF to_regclass('public.report_email_throttle') IS NOT NULL
     OR to_regclass('public.assessment_admin_delivery') IS NOT NULL
     OR to_regprocedure('public.reserve_report_email(uuid)') IS NOT NULL
     OR to_regprocedure('public.adjust_company_credits_admin_action(uuid,text,integer,text,text,text,text,uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'Expected absent release objects now exist. Stop and reconcile again.';
  END IF;
  IF md5(pg_get_functiondef(to_regprocedure('public.issue_individual_assessment_access_admin_action(text,text,text,text,text,text,text,text,text,timestamptz,text,text,text)'))) IS DISTINCT FROM 'bdf6884dda0bf9395633173b0c2e8efd' THEN
    RAISE EXCEPTION 'Named issuance RPC changed since production preflight.';
  END IF;
  IF (SELECT count(*) FROM public.assessments WHERE status = 'active' AND id IN
    ('outdoor_sales_scan','sales_manager_scan','outdoor_sales_mri','sales_manager_mri',
     'lawyer_client_conversion_mri','sme_business_health_mri')) <> 6 THEN
    RAISE EXCEPTION 'Expected six active catalog assessments.';
  END IF;
END
$preflight$;

-- Candidate source: 20260923010000_full_credit_management.sql
create or replace function public.adjust_company_credits_admin_action(
  p_company_id uuid,
  p_adjustment_type text,
  p_amount integer,
  p_administrator_id text,
  p_administrator_role text,
  p_reason text,
  p_internal_note text,
  p_request_id uuid
)
returns table (
  company_id uuid,
  company_name text,
  action_id text,
  amount integer,
  old_package_size integer,
  new_package_size integer,
  old_balance integer,
  new_balance integer,
  audit_id uuid
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company public.companies%rowtype;
  v_existing_audit public.admin_action_audit%rowtype;
  v_action_id text;
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
  v_internal_note text := pg_catalog.btrim(coalesce(p_internal_note, ''));
  v_request_id text;
  v_new_package_size integer;
  v_new_balance integer;
  v_audit_id uuid;
begin
  if p_adjustment_type is null or p_adjustment_type not in ('add', 'remove') then
    raise exception using errcode = '22023', message = 'invalid_adjustment_type';
  end if;
  v_action_id := 'credits.' || p_adjustment_type;

  if p_company_id is null then
    raise exception using errcode = '22023', message = 'company_not_found';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception using errcode = '22023', message = 'invalid_credit_amount';
  end if;
  if pg_catalog.btrim(coalesce(p_administrator_id, '')) = ''
     or pg_catalog.btrim(coalesce(p_administrator_role, '')) = '' then
    raise exception using errcode = '42501', message = 'administrator_required';
  end if;
  if v_reason = '' or pg_catalog.length(v_reason) > 500 then
    raise exception using errcode = '22023', message = 'reason_required';
  end if;
  if pg_catalog.length(v_internal_note) > 1000 then
    raise exception using errcode = '22023', message = 'internal_note_too_long';
  end if;
  if p_request_id is null then
    raise exception using errcode = '22023', message = 'request_id_required';
  end if;
  v_request_id := p_request_id::text;

  -- Serialize retries even when a conflicting request targets another company.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_request_id, 0));

  select * into v_company
  from public.companies
  where id = p_company_id
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'company_not_found';
  end if;

  select * into v_existing_audit
  from public.admin_action_audit a
  where a.request_id = v_request_id
    and a.outcome = 'succeeded'
  order by a.created_at asc
  limit 1;

  if found then
    if v_existing_audit.action_id is distinct from v_action_id
       or v_existing_audit.company_id is distinct from v_company.id
       or v_existing_audit.administrator_id is distinct from p_administrator_id
       or v_existing_audit.administrator_role is distinct from p_administrator_role
       or pg_catalog.btrim(coalesce(v_existing_audit.reason, '')) is distinct from v_reason
       or coalesce((v_existing_audit.metadata ->> 'amount')::integer, -1) is distinct from p_amount
       or coalesce(v_existing_audit.metadata ->> 'internalNote', '') is distinct from v_internal_note
       or v_existing_audit.old_balance is null
       or v_existing_audit.new_balance is null
       or (v_existing_audit.metadata ->> 'oldAllocation') is null
       or (v_existing_audit.metadata ->> 'newAllocation') is null then
      raise exception using errcode = '23505', message = 'request_id_conflict';
    end if;

    return query select
      v_existing_audit.company_id,
      coalesce(v_existing_audit.metadata ->> 'companyName', v_company.name),
      v_existing_audit.action_id,
      (v_existing_audit.metadata ->> 'amount')::integer,
      (v_existing_audit.metadata ->> 'oldAllocation')::integer,
      (v_existing_audit.metadata ->> 'newAllocation')::integer,
      v_existing_audit.old_balance,
      v_existing_audit.new_balance,
      v_existing_audit.id;
    return;
  end if;

  if v_company.package_size is null or v_company.package_size < 0
     or v_company.credits_balance is null or v_company.credits_balance < 0
     or v_company.credits_balance > v_company.package_size then
    raise exception using errcode = '22023', message = 'invalid_credit_balance';
  end if;

  if p_adjustment_type = 'add' then
    if v_company.package_size > 2147483647 - p_amount
       or v_company.credits_balance > 2147483647 - p_amount then
      raise exception using errcode = '22003', message = 'credit_amount_overflow';
    end if;
    v_new_package_size := v_company.package_size + p_amount;
    v_new_balance := v_company.credits_balance + p_amount;
  else
    if p_amount > v_company.credits_balance then
      raise exception using errcode = '22003', message = 'insufficient_remaining_credits';
    end if;
    v_new_package_size := v_company.package_size - p_amount;
    v_new_balance := v_company.credits_balance - p_amount;
    if v_new_package_size < 0 or v_new_balance < 0 or v_new_package_size < v_new_balance then
      raise exception using errcode = '22003', message = 'credit_amount_underflow';
    end if;
  end if;

  update public.companies
  set package_size = v_new_package_size,
      credits_balance = v_new_balance
  where id = v_company.id;

  insert into public.credit_transactions (company_id, amount, description)
  values (
    v_company.id,
    case when p_adjustment_type = 'add' then p_amount else -p_amount end,
    'Admin action ' || v_action_id || ' by ' || p_administrator_id ||
    '; operation ' || v_request_id ||
    '; amount ' || p_amount ||
    '; old allocation ' || v_company.package_size ||
    '; new allocation ' || v_new_package_size ||
    '; old balance ' || v_company.credits_balance ||
    '; new balance ' || v_new_balance ||
    '; reason: ' || v_reason
  );

  insert into public.admin_action_audit (
    request_id, action_id, administrator_id, administrator_role,
    resource_type, resource_id, company_id, outcome, reason,
    old_balance, new_balance, metadata
  ) values (
    v_request_id, v_action_id, p_administrator_id, p_administrator_role,
    'company', v_company.id::text, v_company.id, 'succeeded', v_reason,
    v_company.credits_balance, v_new_balance,
    pg_catalog.jsonb_build_object(
      'companyName', v_company.name,
      'adjustmentType', p_adjustment_type,
      'amount', p_amount,
      'internalNote', v_internal_note,
      'oldAllocation', v_company.package_size,
      'newAllocation', v_new_package_size,
      'oldBalance', v_company.credits_balance,
      'newBalance', v_new_balance
    )
  ) returning id into v_audit_id;

  return query select
    v_company.id,
    v_company.name,
    v_action_id,
    p_amount,
    v_company.package_size,
    v_new_package_size,
    v_company.credits_balance,
    v_new_balance,
    v_audit_id;
end;
$$;

revoke execute on function public.adjust_company_credits_admin_action(uuid, text, integer, text, text, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.adjust_company_credits_admin_action(uuid, text, integer, text, text, text, text, uuid)
  to service_role;

-- Candidate source: 20261129010626_report_email_throttle.sql
create table public.report_email_throttle (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_ends_at timestamptz not null,
  sends integer not null check (sends between 1 and 3)
);
alter table public.report_email_throttle enable row level security;
revoke all on public.report_email_throttle from public, anon, authenticated;
grant select, insert, update on public.report_email_throttle to service_role;

create function public.reserve_report_email(p_user_id uuid)
returns boolean
language sql
security invoker
set search_path = ''
as $$
  with reservation as (
    insert into public.report_email_throttle as current_window(user_id, window_ends_at, sends)
    values (p_user_id, statement_timestamp() + interval '15 minutes', 1)
    on conflict(user_id) do update
    set sends = case when current_window.window_ends_at <= statement_timestamp()
                   then 1 else current_window.sends + 1 end,
        window_ends_at = case when current_window.window_ends_at <= statement_timestamp()
                           then excluded.window_ends_at else current_window.window_ends_at end
    where current_window.window_ends_at <= statement_timestamp() or current_window.sends < 3
    returning 1
  )
  select exists(select 1 from reservation);
$$;
revoke all on function public.reserve_report_email(uuid) from public, anon, authenticated;
grant execute on function public.reserve_report_email(uuid) to service_role;
notify pgrst, 'reload schema';

-- Candidate source: 20261129082349_registered_administrative_delivery.sql
create table public.assessment_admin_delivery (
  assessment_id text references public.assessments(id) on delete cascade,
  definition_version text not null,
  funding text not null check (funding in ('free', 'premium')),
  named_enabled boolean not null default false,
  complimentary_enabled boolean not null default false,
  primary key (assessment_id, definition_version)
);
alter table public.assessment_admin_delivery enable row level security;
revoke all on public.assessment_admin_delivery from public, anon, authenticated;
grant select, insert, update, delete on public.assessment_admin_delivery to service_role;

-- One-time registration of the existing catalog; the RPC itself is data-driven.
insert into public.assessment_admin_delivery
select a.id, '1.0.0', registration.funding, true, true
from (values
 ('outdoor_sales_scan', 'free'), ('sales_manager_scan', 'free'),
 ('outdoor_sales_mri', 'premium'), ('sales_manager_mri', 'premium'),
 ('lawyer_client_conversion_mri', 'premium'), ('sme_business_health_mri', 'premium')
) as registration(id, funding)
join public.assessments a on a.id = registration.id;

-- Preserve the shared transaction and restrict this administrative RPC to the service role.
CREATE OR REPLACE FUNCTION public.issue_individual_assessment_access_admin_action(p_request_id text, p_assessment_id text, p_assessment_version text, p_participant_name text, p_participant_email text, p_funding_type text, p_issuance_type text, p_report_visibility text, p_language_mode text, p_expires_at timestamp with time zone, p_reason text, p_administrator_id text, p_administrator_role text)
 RETURNS TABLE(policy_id uuid, token_id uuid, token_value text, assessment_slug text, participant_name text, participant_email text, report_visibility text, language_mode text, issued_at timestamp with time zone, audit_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_assessment public.assessments%rowtype; v_policy uuid; v_token uuid; v_value text;
  v_audit uuid; v_issued timestamptz; v_name text := regexp_replace(btrim(coalesce(p_participant_name,'')), '\s+', ' ', 'g');
  v_email text := lower(btrim(coalesce(p_participant_email,''))); v_reason text := btrim(coalesce(p_reason,''));
  v_existing public.admin_action_audit%rowtype; v_registration public.assessment_admin_delivery%rowtype;
  v_action_id text := case when p_funding_type='complimentary' then 'assessment-access.complimentary.issue' else 'assessment-access.individual.issue' end;
begin
  if btrim(coalesce(p_request_id,'')) = '' then raise exception 'request_id_required'; end if;
  if btrim(coalesce(p_administrator_id,'')) = '' then raise exception 'administrator_required'; end if;
  if char_length(v_name) < 2 or char_length(v_name) > 200 then raise exception 'invalid_participant_name'; end if;
  if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'invalid_participant_email'; end if;
  if p_funding_type not in ('paid','complimentary') then raise exception 'invalid_funding_type'; end if;
  if p_issuance_type not in ('offline-paid','online-paid','complimentary') then raise exception 'invalid_issuance_type'; end if;
  if p_report_visibility is null or p_report_visibility not in ('participant-only','admin-only') then raise exception 'invalid_report_visibility'; end if;
  if p_language_mode not in ('participant-choice','en','ar') then raise exception 'invalid_language_mode'; end if;
  if v_reason = '' or char_length(v_reason) > 500 then raise exception 'reason_required'; end if;
  if p_expires_at is not null and (p_expires_at <= now() or p_expires_at > now() + interval '366 days') then raise exception 'invalid_expiry'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request_id, 0));
  select * into v_existing from public.admin_action_audit where request_id=p_request_id and action_id=v_action_id and outcome='succeeded' limit 1;
  if found then
    if v_existing.administrator_id is distinct from p_administrator_id
       or v_existing.metadata->>'assessmentId' is distinct from p_assessment_id
       or v_existing.metadata->>'participantEmail' is distinct from v_email
       or v_existing.metadata->>'fundingType' is distinct from p_funding_type
       or v_existing.metadata->>'reportVisibility' is distinct from p_report_visibility
       or v_existing.metadata->>'issuanceType' is distinct from p_issuance_type then
      raise exception using errcode='23505',message='request_id_conflict';
    end if;
    select at.id, at.token_string, a.slug, aip.id, aip.issued_at into v_token,v_value,v_assessment.slug,v_policy,v_issued
    from public.assessment_issuance_policies aip join public.access_tokens at on at.issuance_policy_id=aip.id
    join public.assessments a on a.id=aip.assessment_definition_id where aip.id=(v_existing.metadata->>'policyId')::uuid;
    return query select v_policy,v_token,v_value,v_assessment.slug,v_name,v_email,p_report_visibility,p_language_mode,v_issued,v_existing.id; return;
  end if;
  select * into v_assessment from public.assessments where id=btrim(p_assessment_id) and status='active' for share;
  if not found then raise exception 'assessment_not_found'; end if;
  if p_funding_type is null or p_issuance_type is null
     or (p_funding_type='complimentary') <> (p_issuance_type='complimentary') then
    raise exception 'invalid_funding_and_issuance';
  end if;
  select * into v_registration from public.assessment_admin_delivery
    where assessment_id = v_assessment.id and definition_version = p_assessment_version;
  if not found or not v_registration.named_enabled
     or (p_funding_type = 'paid' and v_registration.funding <> 'premium')
     or (p_funding_type = 'complimentary' and not v_registration.complimentary_enabled) then
    raise exception 'administrative_access_not_supported';
  end if;
  insert into public.assessment_issuance_policies as aip(assessment_definition_id,assessment_definition_version,access_type,funding_type,report_visibility,commercial_reference,issued_by,recipient_name,recipient_email,quantity,issuance_type,language_mode,expires_at,internal_note)
  values(v_assessment.id,p_assessment_version,'individual',p_funding_type,p_report_visibility,v_reason,p_administrator_id,v_name,v_email,1,p_issuance_type,p_language_mode,p_expires_at,v_reason)
  returning aip.id,aip.issued_at into v_policy,v_issued;
  v_value := encode(extensions.gen_random_bytes(32),'hex');
  insert into public.access_tokens(company_id,token_string,assessment_type,is_used,expires_at,entitlement_type,issued_by,issuance_reason,remaining_uses,issuance_policy_id,recipient_name,recipient_email)
  values(null,v_value,v_assessment.id,false,p_expires_at,case when p_funding_type='complimentary' then 'complimentary' else 'individual' end,p_administrator_id,v_reason,1,v_policy,v_name,v_email)
  returning id into v_token;
  update public.assessment_issuance_policies set access_token_id=v_token where id=v_policy;
  insert into public.admin_action_audit(request_id,action_id,administrator_id,administrator_role,resource_type,resource_id,outcome,reason,metadata)
  values(p_request_id,v_action_id,p_administrator_id,p_administrator_role,'access_token',v_token::text,'succeeded',v_reason,
    pg_catalog.jsonb_build_object('policyId',v_policy,'tokenId',v_token,'assessmentId',v_assessment.id,'participantEmail',v_email,'fundingType',p_funding_type,'reportVisibility',p_report_visibility,'issuanceType',p_issuance_type)) returning id into v_audit;
  return query select v_policy,v_token,v_value,v_assessment.slug,v_name,v_email,p_report_visibility,p_language_mode,v_issued,v_audit;
end; $function$;
revoke execute on function public.issue_individual_assessment_access_admin_action(text,text,text,text,text,text,text,text,text,timestamptz,text,text,text) from public, anon, authenticated;
grant execute on function public.issue_individual_assessment_access_admin_action(text,text,text,text,text,text,text,text,text,timestamptz,text,text,text) to service_role;

-- Prevent browser roles from mutating the unprotected catalog. Preserve SELECT.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
  ON TABLE public.assessments FROM PUBLIC, anon, authenticated;

-- Candidate source: 20261129101359_protect_attempt_authorization_metadata.sql
-- Preserve existing browser RLS, legacy free entry and progress fields.
-- The role check uses PostgreSQL's effective role, not request-supplied claims.
CREATE FUNCTION public.protect_attempt_authorization_metadata()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $guard$
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.issuance_policy_id IS NOT NULL
       OR NEW.access_token_id IS NOT NULL
       OR NEW.company_id IS NOT NULL
       OR NEW.is_developer_test IS TRUE THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Attempt authorization metadata is server-controlled';
    END IF;
  ELSIF ROW(NEW.issuance_policy_id, NEW.access_token_id, NEW.company_id,
            NEW.is_developer_test, NEW.user_id, NEW.assessment_id)
        IS DISTINCT FROM
        ROW(OLD.issuance_policy_id, OLD.access_token_id, OLD.company_id,
            OLD.is_developer_test, OLD.user_id, OLD.assessment_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Attempt authorization metadata is server-controlled';
  END IF;
  RETURN NEW;
END
$guard$;

REVOKE ALL ON FUNCTION public.protect_attempt_authorization_metadata()
  FROM PUBLIC, anon, authenticated;

CREATE TRIGGER protect_attempt_authorization_metadata
BEFORE INSERT OR UPDATE ON public.quiz_attempts
FOR EACH ROW EXECUTE FUNCTION public.protect_attempt_authorization_metadata();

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
NOTIFY pgrst, 'reload schema';
COMMIT;
