-- COPY runs with triggers disabled because pg_dump can list children first.
-- Re-enabling triggers alone does not check the rows that were just restored.
do $drill$
declare
  identity_column record;
  next_id bigint;
  max_id bigint;
begin
  if exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity) then
    raise exception 'Application table without row-level security';
  end if;
  if exists (
    select 1 from public.wallet_events e
    where not exists (select 1 from public.wallet_links w
                      where w.id = e.wallet_link_id and w.user_id = e.user_id)
  ) then
    raise exception 'Missing wallet or mismatched wallet owner';
  end if;
  if exists (
    select 1 from (
      select feedback_id from public.feedback_admin_audit
      union all
      select feedback_id from public.feedback_delivery_jobs
    ) f where not exists (select 1 from public.user_feedback u where u.id = f.feedback_id)
  ) then
    raise exception 'Missing feedback record';
  end if;

  -- COPY preserves the IDs, but does not advance the identities. Verify that
  -- the next application insert cannot collide without consuming a value.
  for identity_column in
    select table_name, column_name, pg_get_serial_sequence(
      format('public.%I', table_name), column_name
    ) as sequence_name
    from information_schema.columns
    where table_schema = 'public' and is_identity = 'YES'
  loop
    execute format('select max(%I) from public.%I', identity_column.column_name,
                   identity_column.table_name) into max_id;
    execute format('select case when is_called then last_value + 1 else last_value end from %s',
                   identity_column.sequence_name::regclass) into next_id;
    if max_id is not null and next_id <= max_id then
      raise exception 'Restored identity sequence is behind its table';
    end if;
  end loop;
end
$drill$;
