-- Every room has a code and a name, and no two have the same code.
begin;

create function pg_temp.expect_error(stmt text, expected text, message_like text)
returns void
language plpgsql
as $$
begin
  begin
    execute stmt;
  exception when others then
    if sqlstate <> expected or sqlerrm not like message_like then
      raise exception 'expected % (%) from "%" but got %: %',
        expected, message_like, stmt, sqlstate, sqlerrm;
    end if;
    return;
  end;
  raise exception 'expected % from "%" but it succeeded', expected, stmt;
end
$$;

do $test$
begin
  if exists (select from public.rooms) then
    raise exception 'the migrations must leave no room';
  end if;

  insert into public.rooms (id, code, name) values ('a', 'KTRWM', 'Fox’s room');
  perform pg_temp.expect_error(
    $$insert into public.rooms (id, code, name) values ('b', 'KTRWM', 'Owl’s room')$$,
    '23505', '%rooms_code_unique%'
  );
  perform pg_temp.expect_error(
    $$insert into public.rooms (id, code, name) values ('b', 'ktrwn', 'Owl’s room')$$,
    '23514', '%rooms_code_letters%'
  );
  perform pg_temp.expect_error(
    $$insert into public.rooms (id, code, name) values ('b', 'KTRWA', 'Owl’s room')$$,
    '23514', '%rooms_code_letters%'
  );
  perform pg_temp.expect_error(
    $$insert into public.rooms (id, code, name) values ('b', 'KTRWN', '')$$,
    '23514', '%rooms_name_length%'
  );
  perform pg_temp.expect_error(
    $$insert into public.rooms (id, name) values ('b', 'Owl’s room')$$,
    '23502', '%"code"%'
  );
  perform pg_temp.expect_error(
    $$insert into public.rooms (id, code) values ('b', 'KTRWN')$$,
    '23502', '%"name"%'
  );
  perform pg_temp.expect_error(
    $$insert into public.rooms (code, name) values ('KTRWN', 'Owl’s room')$$,
    '23502', '%"id"%'
  );
end
$test$;

rollback;
