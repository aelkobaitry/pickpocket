-- Schema for the table and the people at it. See docs/design/server.md.
-- Only the server reads or writes these tables; browsers have no access at all.

create table public.rooms (
  id text primary key default 'main',
  -- Bumped by every change anyone's view can show; the server's compare-and-swap key.
  version bigint not null default 0 check (version >= 0),
  -- The current or last finished game (engine GameState); null until the first start.
  game jsonb,
  game_number integer not null default 0 check (game_number >= 0),
  -- Seat id to nickname for every seat of `game`, so the results screen survives people leaving.
  seat_names jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rooms_seat_names_with_game check (
    (game is null) = (seat_names is null) and coalesce(jsonb_typeof(seat_names), 'object') = 'object'
  )
);

create sequence public.people_seat_order_seq as bigint;

create table public.people (
  id uuid primary key default gen_random_uuid(),
  room_id text not null references public.rooms (id) on delete cascade,
  nickname text not null,
  -- SHA-256 of the browser's token. Cleared when someone leaves mid-game.
  token_hash bytea unique,
  status text not null,
  -- From people_seat_order_seq when seated; dealing order and the host rule use it.
  seat_order bigint,
  joined_at timestamptz not null default statement_timestamp(),
  last_seen timestamptz not null default statement_timestamp(),
  constraint people_nickname_length check (
    nickname = btrim(nickname) and char_length(nickname) between 1 and 16
  ),
  constraint people_status check (status in ('seated', 'waiting', 'watching', 'left')),
  constraint people_token_hash_length check (octet_length(token_hash) = 32),
  constraint people_left_has_no_token check ((status = 'left') = (token_hash is null)),
  constraint people_seated_has_seat_order check ((status = 'seated') = (seat_order is not null)),
  constraint people_seat_order_unique unique (room_id, seat_order)
);

create unique index people_nickname_unique on public.people (room_id, lower(nickname));
create index people_room_joined_at on public.people (room_id, joined_at);

-- The server checks first; the room lock makes this backstop race-free even for a writer that skipped it.
create function public.people_at_most_8_seated() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform from public.rooms where id = new.room_id for update;
  if (select count(*) from public.people where room_id = new.room_id and status = 'seated') > 8 then
    raise exception 'a room seats at most 8 players' using errcode = 'check_violation';
  end if;
  return null;
end
$$;

create trigger people_at_most_8_seated
after insert or update of status, room_id on public.people
for each row when (new.status = 'seated')
execute function public.people_at_most_8_seated();

insert into public.rooms (id) values ('main') on conflict (id) do nothing;

alter table public.rooms enable row level security;
alter table public.people enable row level security;

-- Supabase grants new public objects to its API roles by default. The server connects as postgres.
revoke all on table public.rooms, public.people from anon, authenticated, service_role;
revoke all on sequence public.people_seat_order_seq from anon, authenticated, service_role;
revoke all on function public.people_at_most_8_seated() from public, anon, authenticated, service_role;
