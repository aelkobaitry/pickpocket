import { chromium } from '@playwright/test'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join } from 'node:path'
const root = join(import.meta.dirname, '../dist-previews')
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' }
createServer((q, s) => {
  let f = join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname.replace(/^\/previews/, '')))
  if (!existsSync(f) || !statSync(f).isFile()) f = join(root, 'index.html')
  s.setHeader('content-type', types[extname(f)] ?? 'application/octet-stream')
  s.end(readFileSync(f))
}).listen(4400)
const css = (n) => readFileSync(join(import.meta.dirname, n + '.css'), 'utf8')
const n = (x) => `<b class="n">${x}</b>`, me = (x) => `<b class="m">${x}</b>`
const c = (x, r = 'common') => `<span class="c" data-r="${r}">${x}</span>`
const glyph = '<svg class="g" viewBox="0 0 12 16" aria-hidden="true"><rect x="1" y="1" width="10" height="14" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M6 5l2 3-2 3-2-3z" fill="currentColor"/></svg>'
const log = (t) => ({ k: 'log', t }), say = (who, t, w) => ({ k: 'say', t: `${n(who)}${w ? ' <span class="w">(watching)</span>' : ''}${n(':')} ${t}` })
const mine = (t) => ({ k: 'say mine', t: `${me('Wren:')} ${t}` })
const older = [
  log(`${n('Raven')} played ${c('Giant Shield')}.`),
  say('Raven', 'nobody touch me'),
  log(`${n('Otter')} played ${c('Corpse Explosion', 'rare')} at ${n('Badger')}.`),
  log(`${n('Badger')} lost 2 cards to the discard pile: ${c('Scavenge')} and ${c('Raise Dead', 'legendary')}.`),
  say('Badger', 'not my Raise Dead!!'),
  mine('rip'),
]
const last = [
  log(`${n('Fox')} played ${c('Burgle')} at ${me('you')}.`),
  say('Fox', 'sorry, had to be you'),
  log(`${me('You')} played ${c('Decoy Trap')} to cancel ${n('Fox’s')} ${c('Burgle')}.`),
  mine('nice try'),
  say('Heron', 'saw that coming', true),
]
const lobbyLines = [say('Magpie', 'one more game?'), mine('waiting for Fox'), say('Magpie', 'ok, 5 minutes')]
const icon = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 3h14v10H9l-4 4v-4H3z" fill="currentColor"/></svg>'
const html = (lines, open, look) =>
  `<div class="chat-scroll"><ol class="chat-lines">${lines.map((l) => `<li class="${l.k}">${look === 'b' && l.k === 'log' ? glyph : ''}${l.t}</li>`).join('')}</ol></div>` +
  (open ? '<div class="chat-write"><input placeholder="Message the table"><button>Send</button></div>' : `<button class="chat-box">${icon}Chat</button>`)
mkdirSync('shots', { recursive: true })
const browser = await chromium.launch()
const only = process.argv[2]
for (const [size, vp, scale] of [['phone', { width: 390, height: 844 }, 2], ['pc', { width: 1280, height: 800 }, 1.5]]) {
  const page = await (await browser.newContext({ viewport: vp, deviceScaleFactor: scale, isMobile: size === 'phone', hasTouch: size === 'phone', reducedMotion: 'reduce' })).newPage()
  for (const look of ['now', 'a', 'b', 'c']) {
    if (only && only !== look) continue
    for (const [name, mode, open] of [['closed', '6', false], ['open', '6', true], ['lobby', 'lobby', false], ['rooms', 'rooms', false]]) {
      if (look === 'now' && name === 'open') continue
      await page.goto(`http://localhost:4400/previews/${mode}`)
      await page.waitForLoadState('networkidle')
      await page.evaluate(() => document.fonts.ready)
      if (look === 'now') await page.addStyleTag({ content: '.preview-nav{display:none}' })
      else {
        await page.addStyleTag({ content: css('base') + css(look) + (mode === '6' ? '' : css(look + '-ui')) })
        await page.evaluate(([h, open, mode]) => {
          let el = document.querySelector('.chat')
          if (!el && mode === 'lobby') {
            el = document.createElement('div')
            el.className = 'chat'
            el.dataset.lobby = ''
            document.querySelector('.lobby').append(el)
          }
          if (!el) return
          const copy = el.cloneNode(false)
          copy.innerHTML = h
          if (open) copy.dataset.open = 'true'
          el.replaceWith(copy)
          copy.querySelector('.chat-scroll').scrollTop = 0
        }, [html(mode === 'lobby' ? lobbyLines : open ? [...older, ...last] : size === 'phone' ? last.slice(1) : last, open, look), open, mode])
      }
      await page.waitForTimeout(400)
      if (look !== 'now' && mode !== 'rooms') {
        const cut = await page.evaluate(() => {
          const out = []
          const box = document.querySelector('.chat')?.getBoundingClientRect()
          if (box && (box.right > innerWidth || box.left < 0)) out.push('chat off screen')
          const b = document.querySelector('.chat-box, .chat-write')?.getBoundingClientRect()
          for (const e of document.querySelectorAll('.lobby-foot .button, .your-name, .seat-name')) {
            const r = e.getBoundingClientRect()
            if (b && r.right > b.left && r.left < b.right && r.bottom > b.top && r.top < b.bottom) out.push('overlaps ' + e.textContent)
          }
          for (const e of document.querySelectorAll('.chat-lines > li, .chat-box, .button')) if (e.scrollWidth > e.clientWidth + 1) out.push('cut: ' + e.textContent)
          return out
        })
        console.log(look, size, name, cut)
      }
      await page.screenshot({ path: `shots/${look}-${size}-${name}.jpg`, type: 'jpeg', quality: 82 })
    }
  }
}
await browser.close()
process.exit(0)
