import { linkedCode, roomLink } from './roomLink'

test.each([
  ['/', null],
  ['/r/', null],
  ['/r/KTRWM', 'KTRWM'],
  ['/r/ktrwm/', 'KTRWM'],
  ['/r/%20ktrwm', 'KTRWM'],
  // A link cut short or mangled still opens the screen that says so.
  ['/r/KTR', 'KTR'],
  ['/r/%E0%A4%A', '%E0%A4%A'],
  ['/r/KTRWM/more', null],
  ['/previews/KTRWM', null],
])('%s', (pathname, code) => {
  expect(linkedCode(pathname)).toBe(code)
})

test('a link is on the site the page is on', () => {
  expect(roomLink('KTRWM')).toBe(`${window.location.origin}/r/KTRWM`)
})
