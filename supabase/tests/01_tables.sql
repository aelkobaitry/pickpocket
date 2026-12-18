-- Every table in public must keep browsers out, including tables added by later migrations.
begin;

do $$
begin
  if to_regclass('public.rooms') is null or to_regclass('public.people') is null then
    raise exception 'rooms and people tables must exist';
  end if;
  if not exists (select from public.rooms where id = 'main' and version = 0 and game is null) then
    raise exception 'the main room must exist with version 0 and no game';
  end if;
end
$$;

do $$
declare
  t record;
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
    foreach r in array array['anon', 'authenticated'] loop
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
      end if;
    end loop;
  end loop;

  if exists (select from pg_policies where schemaname = 'public') then
    raise exception 'public tables must have no policies';
  end if;
end
$$;

rollback;
