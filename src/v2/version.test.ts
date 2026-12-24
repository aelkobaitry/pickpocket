import { uiVersion } from './version'

test('only ui=v2 in the address turns the new look on', () => {
  expect(uiVersion('')).toBe('v1')
  expect(uiVersion('?preview=6')).toBe('v1')
  expect(uiVersion('?ui=v1')).toBe('v1')
  expect(uiVersion('?ui=')).toBe('v1')
  expect(uiVersion('?ui=v2')).toBe('v2')
  expect(uiVersion('?preview=6&ui=v2')).toBe('v2')
})
