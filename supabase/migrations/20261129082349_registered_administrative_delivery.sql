begin;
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
commit;
