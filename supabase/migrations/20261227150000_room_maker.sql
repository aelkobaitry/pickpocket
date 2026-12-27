-- The person who made the room, whom nobody can remove from it. Not a foreign key, so they can leave.
alter table public.rooms
  add column maker uuid;
