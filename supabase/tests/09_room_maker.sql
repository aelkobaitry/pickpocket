-- A room remembers who made it, also once they have left.
begin;

do $test$
declare
  fox uuid := gen_random_uuid();
begin
  insert into public.rooms (id, code, name) values ('a', 'KTRWM', 'Fox’s room');
  assert (select maker is null from public.rooms where id = 'a'), 'a room can be without a maker';
  update public.rooms set maker = fox where id = 'a';
  assert (select maker = fox from public.rooms where id = 'a'), 'the maker needs no people row';
end
$test$;

rollback;
