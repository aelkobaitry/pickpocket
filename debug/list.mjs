const press = (n) => async (p) => { await p.getByRole('button', { name: n }).first().click() }
export const shots = [
  ...['lobby', 'rooms', 'rooms-20', 'invite-watch', 'invite-closed', 'move', 'removed', 'target', 'more', 'counter', 'pickpocket', 'loot-again', 'over-host', 'discard-pile'].map((mode) => ({ name: 'p-' + mode, mode, w: 360, h: 740 })),
  { name: 'p-create', mode: 'rooms', act: press('Create room') },
  { name: 'p-code', mode: 'rooms', act: press('Enter code') },
  { name: 'p-focus', mode: 'rooms', act: async (p) => { await p.getByRole('button', { name: 'Create room' }).focus(); await p.keyboard.press('Tab') } },
  { name: 'i-rooms', mode: 'rooms', engine: 'webkit' },
  { name: 'i-lobby', mode: 'lobby', engine: 'webkit' },
  ...['lobby', 'rooms', 'more', 'counter', 'move', 'over-host', 'target'].map((mode) => ({ name: 'c-' + mode, mode, w: 1280, h: 800 })),
]
