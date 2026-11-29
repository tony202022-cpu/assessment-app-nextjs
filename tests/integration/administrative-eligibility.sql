-- Isolated fixture database only. Run with the administrative issuance migration.
begin;
do $$
declare
  aid text;
  funding text;
  grant_row record;
  company_row record;
  ref text := gen_random_uuid()::text;
begin
  foreach aid in array array['outdoor_sales_scan','sales_manager_scan','outdoor_sales_mri',
    'sales_manager_mri','lawyer_client_conversion_mri','sme_business_health_mri'] loop
    foreach funding in array array['complimentary','paid'] loop
      if aid like '%_scan' and funding = 'paid' then continue; end if;
      select * into strict grant_row from public.issue_individual_assessment_access_admin_action(
        ref || aid || funding, aid, '1.0.0', 'Synthetic Participant', 'matrix@example.invalid',
        funding, case when funding='paid' then 'offline-paid' else 'complimentary' end,
        'admin-only','participant-choice',now()+interval '1 day', 'Synthetic invoice', 'test-admin','administrator');
      if not exists (
        select 1 from public.access_tokens t
          join public.assessment_issuance_policies p on p.id=t.issuance_policy_id
        where t.id=grant_row.token_id and t.assessment_type=aid and t.company_id is null
          and t.remaining_uses=1 and t.expires_at>now() and p.report_visibility='admin-only'
      ) then raise exception 'Incorrect named grant for % %', aid, funding; end if;
    end loop;
  end loop;
  foreach aid in array array['outdoor_sales_mri','sales_manager_mri','lawyer_client_conversion_mri','sme_business_health_mri'] loop
    foreach funding in array array['offline-paid','complimentary'] loop
      select * into strict company_row from public.issue_company_assessment_access_admin_action(
        ref || aid || funding || '-company', null::uuid, aid, '1.0.0',
        'Synthetic ' || aid || funding, 'Synthetic Manager', ref || aid || funding || '@example.invalid',
        2, 'manager-only','Synthetic approval', funding, 'participant-choice', null, 'test-admin','administrator');
      if not exists (
        select 1 from public.companies c
          join public.assessment_issuance_policies p on p.company_id=c.id
          join public.access_tokens t on t.id=p.access_token_id
        where p.id=company_row.policy_id and c.credits_balance=2
          and c.manager_token=company_row.manager_token and t.assessment_type=aid
      ) then raise exception 'Incorrect company grant for % %', aid, funding; end if;
    end loop;
  end loop;
  begin
    perform public.issue_individual_assessment_access_admin_action(
      ref, 'sme_business_health_mri','1.0.0','Synthetic Participant','matrix@example.invalid',
      'paid','offline-paid','manager-only','participant-choice',null,'Synthetic invoice','test-admin','administrator');
    raise exception 'Unexpected manager grant';
  exception when raise_exception then
    if sqlerrm <> 'invalid_report_visibility' then raise; end if;
  end;
end
$$;
rollback;
