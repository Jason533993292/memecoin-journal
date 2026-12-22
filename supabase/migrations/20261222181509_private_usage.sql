create table public.usage_members (
  user_id text primary key,
  last_visit timestamptz not null default now(),
  visible_at timestamptz,
  days date[] not null default '{}'
);
alter table public.usage_members enable row level security;
revoke all on public.usage_members from public, anon, authenticated;
grant select,insert,update,delete on public.usage_members to service_role;
create function public.note_member_visit(member_id text, visible boolean) returns void
language sql security invoker set search_path = '' as $$
  insert into public.usage_members as m(user_id,visible_at,days)
  select member_id, case when visible then now() end, array[(now() at time zone 'UTC')::date]
  where not exists(select 1 from public.revoked_journal_users where user_id=member_id)
  on conflict (user_id) do update set
    last_visit = now(),
    visible_at = case when visible then now() else m.visible_at end,
    days = array(select distinct d from unnest(m.days || excluded.days) d
      where d >= (now() at time zone 'UTC')::date - 13);
$$;
create function public.private_usage_counts(excluded_ids text[]) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with members as (
    select user_id, last_visit,visible_at,days,(now() at time zone 'UTC')::date as today
    from public.usage_members m
    where not (user_id = any(excluded_ids))
      and not exists(select 1 from public.revoked_journal_users r where r.user_id=m.user_id)
  ), activity as (
    select *, exists(select 1 from unnest(days) d where d between today-13 and today-7) prior_week,
      exists(select 1 from unnest(days) d where d between today-6 and today) current_week
    from members
  )
  select jsonb_build_object(
    'asOf',now(),'members',count(*),
    'online',count(*) filter(where visible_at > now()-interval '5 minutes'),
    'daily',count(*) filter(where last_visit > now()-interval '24 hours'),
    'weekly',count(*) filter(where last_visit > now()-interval '7 days'),
    'monthly',count(*) filter(where last_visit > now()-interval '30 days'),
    'prior',count(*) filter(where prior_week),
    'retained',count(*) filter(where prior_week and current_week),
    'trades',(select count(*) from public.trades join members using(user_id)),
    'traders',(select count(distinct user_id) from public.trades join members using(user_id)),
    'wallets',(select count(*) from public.wallet_links join members using(user_id))
  ) from activity;
$$;
revoke all on function public.private_usage_counts(text[]),public.note_member_visit(text,boolean) from public,anon,authenticated;
grant execute on function public.private_usage_counts(text[]),public.note_member_visit(text,boolean) to service_role;
