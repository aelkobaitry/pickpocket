begin;

insert into public.rooms (id, code, name) values ('test', 'KTRWM', 'Fox’s room');

create function pg_temp.expect_error(stmt text, expected text, message_like text default '%')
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

create function pg_temp.add(nickname text, status text default 'waiting')
returns uuid
language sql
as $$
  insert into public.people (room_id, nickname, token_hash, status, seat_order)
  values (
    'test',
    nickname,
    sha256(convert_to(nickname || clock_timestamp()::text || random()::text, 'UTF8')),
    status,
    case when status = 'seated' then nextval('public.people_seat_order_seq') end
  )
  returning id
$$;

do $test$
begin
  -- Nicknames: unique per room ignoring case, 1 to 16 characters, stored trimmed.
  perform pg_temp.add('Alice');
  perform pg_temp.expect_error($$select pg_temp.add('ALICE')$$, '23505', '%people_nickname_unique%');
  perform pg_temp.expect_error($$select pg_temp.add('alice')$$, '23505', '%people_nickname_unique%');
  perform pg_temp.add('Alice2');
  perform pg_temp.add('abcdefghijklmnop');
  perform pg_temp.add('x');
  perform pg_temp.expect_error($$select pg_temp.add('abcdefghijklmnopq')$$, '23514', '%people_nickname_length%');
  perform pg_temp.expect_error($$select pg_temp.add('')$$, '23514', '%people_nickname_length%');
  perform pg_temp.expect_error($$select pg_temp.add('   ')$$, '23514', '%people_nickname_length%');
  perform pg_temp.expect_error($$select pg_temp.add(' Bob')$$, '23514', '%people_nickname_length%');
  perform pg_temp.expect_error($$select pg_temp.add('Bob ')$$, '23514', '%people_nickname_length%');
  perform pg_temp.expect_error(
    $$insert into public.people (room_id, nickname, token_hash, status)
      values ('nowhere', 'Bob', sha256('b'::bytea), 'waiting')$$,
    '23503'
  );

  -- Tokens: a 32-byte hash, unique, and absent only for someone who left mid-game.
  perform pg_temp.expect_error(
    $$insert into public.people (room_id, nickname, token_hash, status)
      values ('test', 'Short', '\x00'::bytea, 'waiting')$$,
    '23514', '%people_token_hash_length%'
  );
  perform pg_temp.expect_error(
    $$insert into public.people (room_id, nickname, token_hash, status)
      select 'test', 'Copy', token_hash, 'waiting' from public.people where nickname = 'Alice'$$,
    '23505', '%people_token_hash_key%'
  );
  perform pg_temp.expect_error(
    $$insert into public.people (room_id, nickname, token_hash, status)
      values ('test', 'NoToken', null, 'waiting')$$,
    '23514', '%people_left_has_no_token%'
  );
  perform pg_temp.expect_error(
    $$update public.people set status = 'left' where nickname = 'Alice'$$,
    '23514', '%people_left_has_no_token%'
  );
  update public.people set status = 'left', token_hash = null where nickname = 'Alice';
  perform pg_temp.expect_error($$select pg_temp.add('alice')$$, '23505', '%people_nickname_unique%');
  perform pg_temp.expect_error($$select pg_temp.add('Bad', 'playing')$$, '23514', '%people_status%');

  -- Seat order: present exactly when seated.
  perform pg_temp.expect_error(
    $$update public.people set status = 'seated' where nickname = 'x'$$,
    '23514', '%people_seated_has_seat_order%'
  );
  perform pg_temp.expect_error(
    $$update public.people set seat_order = 1 where nickname = 'x'$$,
    '23514', '%people_seated_has_seat_order%'
  );

  -- At most 6 seated per room, by insert or by update.
  for i in 1..6 loop
    perform pg_temp.add('Seat' || i, 'seated');
  end loop;
  perform pg_temp.expect_error($$select pg_temp.add('Seat7', 'seated')$$, '23514', '%at most 6%');
  perform pg_temp.expect_error(
    $$update public.people
      set status = 'seated', seat_order = nextval('public.people_seat_order_seq')
      where nickname = 'x'$$,
    '23514', '%at most 6%'
  );
  update public.people set status = 'waiting', seat_order = null where nickname = 'Seat6';
  update public.people
  set status = 'seated', seat_order = nextval('public.people_seat_order_seq')
  where nickname = 'x';
  if (select count(*) from public.people where status = 'seated') <> 6 then
    raise exception 'expected 6 seated after swapping one seat';
  end if;

  -- Seat order is unique per room.
  perform pg_temp.expect_error(
    $$update public.people
      set seat_order = (select seat_order from public.people where nickname = 'Seat2')
      where nickname = 'Seat1'$$,
    '23505', '%people_seat_order_unique%'
  );
end
$test$;

rollback;
