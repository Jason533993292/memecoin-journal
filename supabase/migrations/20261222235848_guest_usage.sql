create schema journal_metrics;
revoke all on schema journal_metrics from public, anon, authenticated;
grant usage on schema journal_metrics to service_role;
create table journal_metrics.visits (
  browser_hash text primary key check (browser_hash ~ '^[0-9a-f]{64}$'),
  seen timestamptz not null default now(),
  guest_seen timestamptz
);
create index visits_seen on journal_metrics.visits(seen);
alter table journal_metrics.visits enable row level security;
revoke all on journal_metrics.visits from public, anon, authenticated;
grant select,insert,update,delete on journal_metrics.visits to service_role;

create function public.note_guest_visit(browser_hash_id text, in_guest boolean)
returns void language sql security invoker set search_path = '' as $$
  delete from journal_metrics.visits where seen < now()-interval '30 days';
  insert into journal_metrics.visits as v(browser_hash,guest_seen)
  values(browser_hash_id,case when in_guest then now() end)
  on conflict(browser_hash) do update set seen=now(),
    guest_seen=coalesce(excluded.guest_seen,v.guest_seen)
  where v.seen < now()-interval '60 seconds'
     or (in_guest and (v.guest_seen is null or v.guest_seen < now()-interval '60 seconds'));
$$;
create function public.private_guest_counts()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'online',count(*) filter(where seen > now()-interval '5 minutes'),
    'daily',count(*) filter(where seen > now()-interval '24 hours'),
    'weekly',count(*) filter(where seen > now()-interval '7 days'),
    'monthly',count(*),
    'guestOnline',count(*) filter(where guest_seen > now()-interval '5 minutes'),
    'guestDaily',count(*) filter(where guest_seen > now()-interval '24 hours'),
    'guestWeekly',count(*) filter(where guest_seen > now()-interval '7 days'),
    'guestMonthly',count(*) filter(where guest_seen > now()-interval '30 days'))
  from journal_metrics.visits where seen > now()-interval '30 days';
$$;
revoke all on function public.note_guest_visit(text,boolean),public.private_guest_counts() from public,anon,authenticated;
grant execute on function public.note_guest_visit(text,boolean),public.private_guest_counts() to service_role;
