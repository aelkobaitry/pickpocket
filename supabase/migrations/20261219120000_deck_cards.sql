-- The card pool, edited in the dashboard's Table Editor and read by every start.
-- config/deck.json holds the same starting values and is the fallback when this table can't be read.
create table if not exists public.deck_cards (
  card_id text primary key,
  copies int not null constraint deck_cards_copies_range check (copies between 0 and 20),
  enabled boolean not null default true
);

insert into public.deck_cards (card_id, copies) values
  ('pickpocket', 4),
  ('burgle', 4),
  ('burn', 4),
  ('city-tax', 4),
  ('scavenge', 4),
  ('decoy-trap', 4),
  ('giant-shield', 4),
  ('adrenaline-rush', 3),
  ('apprehend', 3),
  ('looting-spree', 3),
  ('rough-em-up', 3),
  ('purify', 3),
  ('corpse-explosion', 3),
  ('counterattack', 2),
  ('no-retreat', 2),
  ('raise-dead', 2),
  ('dual-wield', 2),
  ('tactical-planning', 2)
on conflict (card_id) do nothing;

alter table public.deck_cards enable row level security;

revoke all on table public.deck_cards from anon, authenticated, service_role;
