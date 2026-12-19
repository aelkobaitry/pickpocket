-- v1 seats 3 to 6 players. The server checks first; this stays the race-free backstop.
create function public.people_at_most_6_seated() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform from public.rooms where id = new.room_id for update;
  if (select count(*) from public.people where room_id = new.room_id and status = 'seated') > 6 then
    raise exception 'a room seats at most 6 players' using errcode = 'check_violation';
  end if;
  return null;
end
$$;

drop trigger people_at_most_8_seated on public.people;
drop function public.people_at_most_8_seated();

create trigger people_at_most_6_seated
after insert or update of status, room_id on public.people
for each row when (new.status = 'seated')
execute function public.people_at_most_6_seated();

revoke all on function public.people_at_most_6_seated() from public, anon, authenticated, service_role;
