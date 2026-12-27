-- Two connections seat a sixth player at once (promotion, then insert); only one may get through.
-- Needs committed rows, so it cleans up after itself instead of rolling back.
select exists (select from pg_available_extensions where name = 'dblink') as have_dblink \gset
\if :have_dblink

create schema seat_race_test;
create extension dblink schema seat_race_test;

create procedure seat_race_test.race(seat_a text, seat_b text)
language plpgsql
as $test$
declare
  conninfo text := format(
    'dbname=%s user=%s port=%s host=%s',
    current_database(), current_user, current_setting('port'),
    split_part(current_setting('unix_socket_directories'), ',', 1)
  );
  b_pid integer;
  b_wait text;
  failure text;
begin
  perform seat_race_test.dblink_connect('a', conninfo);
  perform seat_race_test.dblink_connect('b', conninfo);
  select pid into b_pid from seat_race_test.dblink('b', 'select pg_backend_pid()') as t(pid integer);
  perform seat_race_test.dblink_exec('a', 'begin');
  perform seat_race_test.dblink_exec('a', seat_a);
  perform seat_race_test.dblink_send_query('b', seat_b);

  -- Committing before b blocks would let the test pass without exercising the lock.
  for i in 1..100 loop
    perform pg_stat_clear_snapshot();
    select wait_event_type into b_wait from pg_stat_activity where pid = b_pid;
    exit when b_wait = 'Lock';
    perform pg_sleep(0.05);
  end loop;
  if b_wait is distinct from 'Lock' then
    perform seat_race_test.dblink_exec('a', 'rollback');
    perform seat_race_test.dblink_disconnect('a');
    perform seat_race_test.dblink_disconnect('b');
    raise exception 'the second seat was not waiting on a lock (wait_event_type %)', coalesce(b_wait, 'none');
  end if;

  perform seat_race_test.dblink_exec('a', 'commit');
  begin
    perform * from seat_race_test.dblink_get_result('b') as t(status text);
  exception when others then
    failure := sqlerrm;
  end;
  perform seat_race_test.dblink_disconnect('a');
  perform seat_race_test.dblink_disconnect('b');

  if (select count(*) from public.people where status = 'seated') <> 6 then
    raise exception 'two concurrent seats got % seated', (select count(*) from public.people where status = 'seated');
  end if;
  if failure is null or failure not like '%at most 6%' then
    raise exception 'the second seat should fail with the 6-seat error, got %', coalesce(failure, 'success');
  end if;
end
$test$;

insert into public.rooms (id, code, name) values ('test', 'KTRWM', 'Fox’s room');
insert into public.people (room_id, nickname, token_hash, status, seat_order)
select 'test', 'Race' || i, sha256(convert_to('race' || i, 'UTF8')), 'seated',
  nextval('public.people_seat_order_seq')
from generate_series(1, 5) as i;

-- Promotion from the waiting list is the path the server takes between games.
insert into public.people (room_id, nickname, token_hash, status)
values ('test', 'LateA', sha256('late-a'::bytea), 'waiting'),
  ('test', 'LateB', sha256('late-b'::bytea), 'waiting');

call seat_race_test.race(
  $$update public.people set status = 'seated', seat_order = nextval('public.people_seat_order_seq')
    where nickname = 'LateA'$$,
  $$update public.people set status = 'seated', seat_order = nextval('public.people_seat_order_seq')
    where nickname = 'LateB'$$
);

delete from public.people where nickname in ('LateA', 'LateB');

call seat_race_test.race(
  $$insert into public.people (room_id, nickname, token_hash, status, seat_order)
    values ('test', 'LateA', sha256('late-a'::bytea), 'seated', nextval('public.people_seat_order_seq'))$$,
  $$insert into public.people (room_id, nickname, token_hash, status, seat_order)
    values ('test', 'LateB', sha256('late-b'::bytea), 'seated', nextval('public.people_seat_order_seq'))$$
);

delete from public.rooms;
drop procedure seat_race_test.race;
drop extension dblink;
drop schema seat_race_test;

\else
select :'REQUIRE_DBLINK' = '1' as require_dblink \gset
\if :require_dblink
do $$ begin raise exception 'dblink is not available and REQUIRE_DBLINK=1'; end $$;
\endif
\echo 'skipped: dblink is not available'
\endif
