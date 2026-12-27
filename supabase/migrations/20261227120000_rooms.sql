-- Rooms people create themselves. 'main' is the one shared room from before: it has no code or name.
-- Release 2.2's code runs beside this for a moment, and after a rollback, so nothing it reads changes.
alter table public.rooms
  -- Five consonants without Y, so no code spells a word.
  add column if not exists code text
    constraint rooms_code_letters check (code ~ '^[BCDFGHJKLMNPQRSTVWXZ]{5}$')
    constraint rooms_code_unique unique,
  add column if not exists name text
    constraint rooms_name_length check (char_length(name) between 1 and 40),
  add column if not exists is_public boolean not null default true;

alter table public.rooms
  add constraint rooms_created_has_code_and_name check (
    (id = 'main') = (code is null) and (code is null) = (name is null)
  );
