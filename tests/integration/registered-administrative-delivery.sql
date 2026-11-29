-- Isolated local database only. These registrations and attempts are rolled back.
begin;
do $$
declare
  funding_mode text;
  k text := replace(gen_random_uuid()::text, '-', '');
  aid text;
  identity uuid;
  buyer text;
  issued record;
  started record;
begin
  foreach funding_mode in array array['free','premium'] loop
    aid := 'factory_' || funding_mode || '_' || k;
    identity := gen_random_uuid();
    buyer := identity::text || '@example.invalid';
    insert into auth.users(id,email) values (identity,buyer);
    insert into public.assessments (id,slug,name_en,name_ar,type,status,price,num_questions,competency_ids,timer_minutes)
    values (aid,aid,'Synthetic fixture','تقييم اختباري',case when funding_mode='free' then 'scan' else 'mri' end,
      'draft',0,1,array['synthetic'],5);
    insert into public.assessment_admin_delivery
    values (aid,'1.0.0',funding_mode,true,true);
    begin
      perform public.issue_individual_assessment_access_admin_action(
        aid,aid,'1.0.0','Synthetic Participant',buyer,'complimentary','complimentary','participant-only',
        'participant-choice',null,'Synthetic approval','test-admin','administrator');
      raise exception 'draft_issuance_unexpected';
    exception when raise_exception then
      if sqlerrm <> 'assessment_not_found' then raise; end if;
    end;
    update public.assessments set status='active' where id=aid;
    select * into strict issued from public.issue_individual_assessment_access_admin_action(
      aid,aid,'1.0.0','Synthetic Participant',buyer,
      case when funding_mode='free' then 'complimentary' else 'paid' end,
      case when funding_mode='free' then 'complimentary' else 'offline-paid' end,
      'participant-only','participant-choice',null,'Synthetic approval','test-admin','administrator');
    select * into strict started from public.start_assessment_with_credit(
      issued.token_value,aid,'en','Synthetic Participant','',buyer,identity);
    if not exists (select 1 from public.quiz_attempts q where q.id=started.attempt_id
        and q.assessment_id=aid and q.issuance_policy_id=issued.policy_id and q.company_id is null) then
      raise exception 'Incorrect future assessment redemption for %', funding_mode;
    end if;
  end loop;
end $$;
rollback;
