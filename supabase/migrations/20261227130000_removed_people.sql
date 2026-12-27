-- Who the host removed from a room, as the hex of their token_hash, so the same browser can't come back.
alter table public.rooms
  add column removed jsonb not null default '[]'
    constraint rooms_removed_is_array check (jsonb_typeof(removed) = 'array');
