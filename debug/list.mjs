const fail = async (p) => { await p.getByRole('button', { name: 'Chat', exact: true }).click(); await p.getByRole('textbox', { name: 'Message the table' }).fill('fail') }
export const shots = [
  { name: 'a', mode: 'lobby', w: 360, h: 740 }, { name: 'b', mode: 'lobby', w: 390, h: 844, engine: 'webkit' }, { name: 'c', mode: 'chat', w: 390, h: 844, act: fail },
  { name: 'd', mode: 'chat', w: 1280, h: 800 },
]
