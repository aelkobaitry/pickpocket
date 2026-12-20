-- The six deprecated cards, off until the owner ticks enabled in the Table Editor.
-- config/deck.json lists them at 0 copies, so the fallback deck stays the same.
insert into public.deck_cards (card_id, copies, enabled) values
  ('recycle', 3, false),
  ('rapid-strikes', 4, false),
  ('wildfire', 4, false),
  ('blazing-uppercut', 4, false),
  ('switcheroo', 2, false),
  ('full-combo', 3, false)
on conflict (card_id) do nothing;
