const open = async (p) => { await p.getByRole('button', { name: 'Chat', exact: true }).click(); await p.waitForTimeout(200) }
const type = (t) => async (p) => { await open(p); await p.getByRole('textbox', { name: 'Message the table' }).fill(t) }
const say = (t) => async (p) => { await type(t)(p); await p.getByRole('button', { name: 'Send' }).click(); await p.waitForTimeout(200) }
export const shots = [
  { name: 'p-chat', mode: 'chat' }, { name: 'p-chat-open', mode: 'chat', act: open },
  { name: 's-chat', mode: 'chat', w: 360, h: 640 }, { name: 's-chat-open', mode: 'chat', w: 360, h: 640, act: open },
  { name: 'p-chat-long', mode: 'chat', act: say('W'.repeat(60) + ' a longer message that has to go onto a second and even a third line') },
  { name: 'p-lobby', mode: 'lobby' }, { name: 'p-lobby-open', mode: 'lobby', act: open }, { name: 's-lobby', mode: 'lobby', w: 360, h: 640 }, { name: 'n-lobby', mode: 'lobby', w: 320, h: 568 },
  { name: 'p-lobby-guest', mode: 'lobby-guest', w: 360, h: 740 },
  { name: 'i-chat', mode: 'chat', engine: 'webkit' }, { name: 'i-chat-open', mode: 'chat', engine: 'webkit', act: type('hi there') }, { name: 'i-lobby', mode: 'lobby', engine: 'webkit' },
  { name: 'l-chat', mode: 'chat', w: 740, h: 360 }, { name: 'l-lobby', mode: 'lobby', w: 740, h: 360 }, { name: 'l-chat-open', mode: 'chat', w: 740, h: 360, act: open },
  { name: 'c-chat', mode: 'chat', w: 1280, h: 800 }, { name: 'c-chat-open', mode: 'chat', w: 1280, h: 800, act: say('see you next turn') },
  { name: 'c-lobby', mode: 'lobby', w: 1280, h: 800 }, { name: 'c-lobby-open', mode: 'lobby', w: 1280, h: 800, act: open },
]
