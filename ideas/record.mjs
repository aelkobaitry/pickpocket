import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join } from 'node:path'
import { chromium } from '@playwright/test'

const [shard, shards, only] = [Number(process.argv[2]), Number(process.argv[3]), process.argv[4]]
const PRE = 1500
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' }
createServer((q, s) => {
  const f = join('dist-ideas', decodeURIComponent(new URL(q.url, 'http://x').pathname))
  const file = existsSync(f) && statSync(f).isFile() ? f : 'dist-ideas/index.html'
  s.setHeader('content-type', types[extname(file)] ?? 'application/octet-stream')
  s.end(readFileSync(file))
}).listen(4400)
mkdirSync('clips', { recursive: true })
const wanted = only ? only.split(',') : null
const jobs = JSON.parse(readFileSync('src/ideas/demos.json', 'utf8'))
  .filter((d) => !wanted || wanted.includes(d.id))
  .flatMap((d) => ['now', 'new'].map((v) => ({ ...d, v })))
  .filter((_, i) => i % shards === shard)
const browser = await chromium.launch()

async function step(page, ms) {
  await page.clock.runFor(ms)
  await page.evaluate(async (ms) => {
    const flush = async () => {
      for (let n = 0; n < 3; n++) {
        await new Promise((resolve) => {
          const { port1, port2 } = new MessageChannel()
          port1.onmessage = () => resolve()
          port2.postMessage(null)
        })
      }
    }
    const seen = (window.heldAnimations ??= new WeakSet())
    const hold = () => {
      for (const a of document.getAnimations()) {
        if (seen.has(a)) continue
        seen.add(a)
        a.pause()
        a.currentTime = 0
      }
    }
    const known = document.getAnimations().filter((a) => seen.has(a))
    await flush()
    hold()
    for (const a of known) {
      const at = Number(a.currentTime) + ms
      if (at >= Number(a.effect?.getComputedTiming().endTime)) a.finish()
      else a.currentTime = at
    }
    await flush()
    hold()
  }, ms)
}

for (const { id, v, len, clip } of jobs) {
  const began = Date.now()
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  const page = await context.newPage()
  page.on('pageerror', (e) => console.log('PAGE ERROR', id, v, e.stack))
  page.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', id, v, m.text()))
  await page.clock.install({ time: 0 })
  await page.clock.pauseAt(3_600_000)
  const cdp = await context.newCDPSession(page)
  await cdp.send('Animation.enable')
  await cdp.send('Animation.setPlaybackRate', { playbackRate: 0 })
  await page.goto(`http://localhost:4400/?d=${id}&v=${v}`)
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => document.fonts.ready)
  const [x, y, width, height] = clip
  const out = `clips/${id}-${v}.mp4`
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', '60', '-i', '-', '-c:v', 'libx264', '-preset', 'slow', '-crf', '21', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] })
  const done = new Promise((r) => ff.on('close', r))
  let t = 0
  for (let i = 0; t < PRE + len; i++) {
    const next = Math.round(((i + 1) * 1000) / 60)
    await step(page, next - t)
    t = next
    if (t <= PRE) continue
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 94, clip: { x, y, width, height, scale: 2 }, optimizeForSpeed: true })
    if (!ff.stdin.write(Buffer.from(data, 'base64'))) await new Promise((r) => ff.stdin.once('drain', r))
  }
  ff.stdin.end()
  console.log(id, v, 'ffmpeg', await done, statSync(out).size, `${Date.now() - began}ms`)
  await context.close()
}
await browser.close()
process.exit(0)
