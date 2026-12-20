-- The deprecated cards: seeded switched off, and safe to apply twice on the live database.
begin;

do $$
begin
  if (select count(*) from public.deck_cards
      where card_id in ('recycle', 'rapid-strikes', 'wildfire', 'blazing-uppercut', 'switcheroo', 'full-combo')
        and not enabled and copies > 0) <> 6
    or (select sum(copies) from public.deck_cards where not enabled) <> 20 then
    raise exception 'the six deprecated cards must be seeded switched off, 20 copies in all';
  end if;
end
$$;

update public.deck_cards set copies = 1, enabled = true where card_id = 'switcheroo';
create temp table rows_before as select count(*) as n from public.deck_cards;
\ir ../migrations/20261219200000_deprecated_cards.sql

do $$
begin
  if not exists (select from public.deck_cards where card_id = 'switcheroo' and copies = 1 and enabled)
    or (select count(*) from public.deck_cards) <> (select n from rows_before) then
    raise exception 'applying the migration again must keep edited rows';
  end if;
end
$$;

rollback;
