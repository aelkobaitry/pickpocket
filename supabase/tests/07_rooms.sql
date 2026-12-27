-- Every room but main has a code and a name, and no two have the same code.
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
  if not exists (
    select from public.rooms where id = 'main' and code is null and name is null and is_public
  ) then
    raise exception 'the main room must have no code and no name';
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
    $$insert into public.rooms (id) values ('b')$$,
    '23514', '%rooms_created_has_code_and_name%'
  );
  perform pg_temp.expect_error(
    $$insert into public.rooms (id, code) values ('b', 'KTRWN')$$,
    '23514', '%rooms_created_has_code_and_name%'
  );
  perform pg_temp.expect_error(
    $$update public.rooms set code = 'KTRWN', name = 'Main' where id = 'main'$$,
    '23514', '%rooms_created_has_code_and_name%'
  );
end
$test$;

rollback;
