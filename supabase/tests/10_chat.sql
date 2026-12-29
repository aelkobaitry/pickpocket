-- A room's chat goes with it, and with nothing else.
begin;

do $test$
declare
  fox uuid := gen_random_uuid();
begin
  insert into public.rooms (id, code, name) values ('a', 'KTRWM', 'a'), ('b', 'KTRWN', 'b');
  insert into public.chat_messages (room_id, n, person_id, nickname, watching, game_number, log_line, body)
  values ('a', 1, fox, 'Fox', false, 1, 7, 'hello'), ('b', 1, fox, 'Fox', true, 1, 7, repeat('é', 200)),
    ('gone', 1, fox, 'Fox', false, 1, 7, 'too late');
  delete from public.rooms where id = 'a';
  assert (select array_agg(room_id) = '{b}' from public.chat_messages),
    'only the chat of a room that is there stays';
  begin
    insert into public.chat_messages (room_id, n, person_id, nickname, watching, game_number, log_line, body)
    values ('b', 2, fox, 'Fox', false, 1, 7, repeat('é', 201));
    raise exception 'a message over 200 characters was saved';
  exception when check_violation then
  end;
end
$test$;

rollback;
