-- Everything in public must keep the API roles out, including objects added by later migrations.
begin;

do $$
begin
  if to_regclass('public.rooms') is null or to_regclass('public.people') is null then
    raise exception 'rooms and people tables must exist';
  end if;
  insert into public.rooms (id, code, name) values ('test', 'KTRWM', 'Fox’s room');
  if not exists (
    select from public.rooms where version = 0 and game is null and seat_names is null and is_public
  ) then
    raise exception 'a new room must be public, with version 0, no game and no seat names';
  end if;
end
$$;

do $$
declare
  t record;
  f record;
  r text;
  p text;
begin
  for t in
    select c.oid, c.relname, c.relkind, c.relrowsecurity
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
  loop
    if t.relkind in ('r', 'p') and not t.relrowsecurity then
      raise exception 'row-level security is off on %', t.relname;
    end if;
    foreach r in array array['anon', 'authenticated', 'service_role'] loop
      if t.relkind = 'S' then
        foreach p in array array['select', 'usage', 'update'] loop
          if has_sequence_privilege(r, t.oid, p) then
            raise exception '% has % on sequence %', r, p, t.relname;
          end if;
        end loop;
      else
        foreach p in array array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger'] loop
          if has_table_privilege(r, t.oid, p) then
            raise exception '% has % on %', r, p, t.relname;
          end if;
        end loop;
        foreach p in array array['select', 'insert', 'update', 'references'] loop
          if has_any_column_privilege(r, t.oid, p) then
            raise exception '% has column % on %', r, p, t.relname;
          end if;
        end loop;
      end if;
    end loop;
  end loop;

  for f in
    select p.oid, p.oid::regprocedure as name
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
  loop
    foreach r in array array['anon', 'authenticated', 'service_role'] loop
      if has_function_privilege(r, f.oid, 'execute') then
        raise exception '% can execute %', r, f.name;
      end if;
    end loop;
  end loop;

  if exists (select from pg_policies where schemaname = 'public') then
    raise exception 'public tables must have no policies';
  end if;

  -- Realtime's postgres_changes would stream rows to browsers from any published table.
  if exists (select from pg_publication_tables where schemaname = 'public') then
    raise exception 'public tables must not be in any publication';
  end if;
end
$$;

-- The game and its seat names are written together.
do $$
begin
  begin
    update public.rooms set game = '{}' where id = 'test';
    raise exception 'a game without seat names was saved';
  exception when check_violation then
  end;
  begin
    update public.rooms set game = '{}', seat_names = '[]' where id = 'test';
    raise exception 'seat names that are not an object were saved';
  exception when check_violation then
  end;
  update public.rooms set game = '{}', seat_names = '{"a": "Alice"}' where id = 'test';
end
$$;

rollback;
