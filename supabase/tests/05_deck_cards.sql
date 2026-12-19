-- The card pool table: seeded, bounded, and safe to apply twice on the live database.
begin;

do $$
begin
  if (select count(*) from public.deck_cards) <> 18
    or (select sum(copies) from public.deck_cards) <> 56
    or exists (select from public.deck_cards where not enabled) then
    raise exception 'deck_cards must hold the 18 starting cards, 56 copies, all enabled';
  end if;
  begin
    update public.deck_cards set copies = 21 where card_id = 'burgle';
    raise exception 'a card with 21 copies was saved';
  exception when check_violation then
  end;
  begin
    update public.deck_cards set copies = -1 where card_id = 'burgle';
    raise exception 'a card with -1 copies was saved';
  exception when check_violation then
  end;
end
$$;

update public.deck_cards set copies = 9, enabled = false where card_id = 'burgle';
\ir ../migrations/20261219120000_deck_cards.sql

do $$
begin
  if not exists (select from public.deck_cards where card_id = 'burgle' and copies = 9 and not enabled)
    or (select count(*) from public.deck_cards) <> 18 then
    raise exception 'applying the migration again must keep edited rows';
  end if;
end
$$;

rollback;
