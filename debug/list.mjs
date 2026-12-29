const type = (t) => async (p) => { await p.getByRole('button', { name: 'Chat', exact: true }).click(); await p.getByRole('textbox', { name: 'Message the table' }).fill(t) }
const end = async (p) => { await p.evaluate(() => scrollTo(0, 9999)) }
export const shots = [
  { name: 'a', mode: 'lobby', w: 320, h: 568, act: end }, { name: 'b', mode: 'lobby', w: 360, h: 640, act: end }, { name: 'c', mode: 'lobby-guest', w: 360, h: 740 },
  { name: 'd', mode: 'lobby', w: 375, h: 667 }, { name: 'e', mode: 'lobby', w: 360, h: 740, engine: 'webkit' }, { name: 'f', mode: 'over', w: 390, h: 844, act: type('gg') },
  { name: 'g', mode: 'lobby', w: 667, h: 375, act: end }, { name: 'h', mode: 'lobby', w: 844, h: 390, act: end },
]
