-- A room remembers who its host removed.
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
  insert into public.rooms (id, code, name) values ('a', 'KTRWM', 'Fox’s room');
  assert (select removed = '[]'::jsonb from public.rooms where id = 'a'), 'nobody is removed at first';
  update public.rooms set removed = '["00ff"]' where id = 'a';
  assert (select removed ? '00ff' from public.rooms where id = 'a'), 'a removed token is found';
  perform pg_temp.expect_error(
    $$update public.rooms set removed = '{}' where id = 'a'$$,
    '23514', '%rooms_removed_is_array%'
  );
end
$test$;

rollback;
