begin;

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

commit;
