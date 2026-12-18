-- Two connections each seat an eighth player at once; the trigger's room lock must let only one through.
-- Needs committed rows, so it cleans up after itself instead of rolling back.
select exists (select from pg_available_extensions where name = 'dblink') as have_dblink \gset
\if :have_dblink

create schema seat_race_test;
create extension dblink schema seat_race_test;

insert into public.people (room_id, nickname, token_hash, status, seat_order)
select 'main', 'Race' || i, sha256(convert_to('race' || i, 'UTF8')), 'seated',
  nextval('public.people_seat_order_seq')
from generate_series(1, 7) as i;

do $test$
declare
  conninfo text := format(
    'dbname=%s user=%s port=%s host=%s',
    current_database(), current_user, current_setting('port'),
    split_part(current_setting('unix_socket_directories'), ',', 1)
  );
  seat text := $$insert into public.people (room_id, nickname, token_hash, status, seat_order)
    values ('main', %L, sha256(%L::bytea), 'seated', nextval('public.people_seat_order_seq'))$$;
  failure text;
begin
  perform seat_race_test.dblink_connect('a', conninfo);
  perform seat_race_test.dblink_connect('b', conninfo);
  perform seat_race_test.dblink_exec('a', 'begin');
  perform seat_race_test.dblink_exec('a', format(seat, 'LateA', 'late-a'));
  perform seat_race_test.dblink_send_query('b', format(seat, 'LateB', 'late-b'));
  perform pg_sleep(0.5);
  perform seat_race_test.dblink_exec('a', 'commit');
  begin
    perform * from seat_race_test.dblink_get_result('b') as t(status text);
  exception when others then
    failure := sqlerrm;
  end;
  perform seat_race_test.dblink_disconnect('a');
  perform seat_race_test.dblink_disconnect('b');

  if (select count(*) from public.people where status = 'seated') <> 8 then
    raise exception 'two concurrent seats got % seated', (select count(*) from public.people where status = 'seated');
  end if;
  if failure is null or failure not like '%at most 8%' then
    raise exception 'the second seat should fail with the 8-seat error, got %', coalesce(failure, 'success');
  end if;
end
$test$;

delete from public.people;
drop extension dblink;
drop schema seat_race_test;

\else
\echo 'skipped: dblink is not available'
\endif
