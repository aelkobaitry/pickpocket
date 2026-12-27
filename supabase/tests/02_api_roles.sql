-- The API roles must be refused outright, not just shown zero rows.
begin;

create function pg_temp.expect_error(stmt text, expected text, as_role text default null)
returns void
language plpgsql
as $$
begin
  begin
    if as_role is not null then
      perform set_config('role', as_role, true);
    end if;
    execute stmt;
  exception when others then
    if sqlstate <> expected then
      raise exception 'expected % from "%" as % but got %: %', expected, stmt, as_role, sqlstate, sqlerrm;
    end if;
    return;
  end;
  raise exception 'expected % from "%" as % but it succeeded', expected, stmt, as_role;
end
$$;

insert into public.rooms (id, code, name) values ('test', 'KTRWM', 'Fox’s room');
insert into public.people (room_id, nickname, token_hash, status)
values ('test', 'Someone', sha256('api-roles'::bytea), 'waiting');

do $$
declare
  r text;
  stmt text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    foreach stmt in array array[
      'select * from public.rooms',
      'insert into public.rooms (id) values (''other'')',
      'update public.rooms set version = version + 1',
      'delete from public.rooms',
      'select * from public.people',
      $s$insert into public.people (room_id, nickname, token_hash, status)
         values ('test', 'Intruder', sha256('intruder'::bytea), 'watching')$s$,
      'update public.people set nickname = ''Changed''',
      'delete from public.people',
      'select nextval(''public.people_seat_order_seq'')'
    ] loop
      perform pg_temp.expect_error(stmt, '42501', r);
    end loop;
  end loop;
end
$$;

-- Even if a later migration grants a table by mistake, row-level security with no policies hides every row.
grant select on public.rooms, public.people to anon;
set local role anon;
do $$
begin
  if exists (select from public.rooms) or exists (select from public.people) then
    raise exception 'row-level security let anon read rows';
  end if;
end
$$;
reset role;

rollback;
