-- The server's save: only the first writer holding a given version succeeds.
begin;

do $$
declare
  seen bigint;
  updated integer;
  after bigint;
begin
  select version into seen from public.rooms where id = 'main';

  update public.rooms
  set game = '{"phase": {"kind": "over"}}', version = version + 1, updated_at = now()
  where id = 'main' and version = seen;
  get diagnostics updated = row_count;
  if updated <> 1 then
    raise exception 'first save with the version read should update 1 row, updated %', updated;
  end if;

  update public.rooms
  set game = '{"phase": {"kind": "play"}}', version = version + 1, updated_at = now()
  where id = 'main' and version = seen;
  get diagnostics updated = row_count;
  if updated <> 0 then
    raise exception 'second save with a stale version should update 0 rows, updated %', updated;
  end if;

  select version into after from public.rooms where id = 'main';
  if after <> seen + 1 then
    raise exception 'version should be % after one save, got %', seen + 1, after;
  end if;
  if (select game -> 'phase' ->> 'kind' from public.rooms where id = 'main') <> 'over' then
    raise exception 'the stale save must not change the game';
  end if;
end
$$;

rollback;
