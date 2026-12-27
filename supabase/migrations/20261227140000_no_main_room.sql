-- The one shared room from before release 3 goes, and whoever is in it with it. docs/releases.md says
-- how to put it back before going back to release 2.2.
delete from public.rooms where id = 'main';

alter table public.rooms
  drop constraint rooms_created_has_code_and_name,
  alter column id drop default,
  alter column code set not null,
  alter column name set not null;
