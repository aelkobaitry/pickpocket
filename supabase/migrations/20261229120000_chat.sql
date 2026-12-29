-- What people say in a room: the last 100 messages, gone with the room. Release 3.1's code runs beside
-- this and never looks at it.
create table public.chat_messages (
  -- Not a foreign key: it would make a message take a lock on the room's row, which every move in the
  -- game waits for.
  room_id text not null,
  -- Counted from 1 in each room, so a browser can tell that it missed one.
  n bigint not null,
  person_id uuid not null,
  -- As it was when they said it, since people leave.
  nickname text not null,
  -- Said by someone without a seat.
  watching boolean not null,
  -- Where it stands among the game's own lines: which game was on, and how many lines it had so far.
  game_number integer not null,
  log_line integer not null,
  body text not null constraint chat_messages_body_length check (char_length(body) between 1 and 200),
  said_at timestamptz not null default statement_timestamp(),
  primary key (room_id, n)
);

-- Any message without a room goes, so one that arrives as its room closes stays no longer than until
-- the next one does.
create function public.drop_chat_without_room() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  delete from public.chat_messages m
  where not exists (select from public.rooms r where r.id = m.room_id);
  return null;
end
$$;

create trigger drop_chat_without_room
after delete on public.rooms
for each statement
execute function public.drop_chat_without_room();

alter table public.chat_messages enable row level security;
revoke all on table public.chat_messages from anon, authenticated, service_role;
revoke all on function public.drop_chat_without_room() from public, anon, authenticated, service_role;
