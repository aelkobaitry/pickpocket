import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'

// The script runs for real against a GitHub that is a bare repository on disk. `gh`, `curl` and `sleep`
// are stand-ins that answer from files, so nothing here waits or reaches the network.
const SCRIPT = resolve('scripts/release.sh')
const MOVED = '2026-01-01T12:00:00Z'
const BEFORE = '2026-01-01T11:00:00Z'
const AFTER = '2026-01-01T12:00:01Z'

let root: string
let work: string

const git = (...args: string[]) =>
  execFileSync('git', args, {
    cwd: work,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_SYSTEM: '/dev/null',
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  }).trim()

function commit(message: string): string {
  git('commit', '--quiet', '--allow-empty', '-m', message)
  return git('rev-parse', 'HEAD')
}

const answer = (name: string, body: unknown) =>
  writeFileSync(join(root, name), typeof body === 'string' ? body : JSON.stringify(body))
const ci = (...runs: object[]) => answer('ci.json', { workflow_runs: runs })
const passed = { status: 'completed', conclusion: 'success' }
const check = (conclusion: string | null, started_at: string) => ({
  status: conclusion ? 'completed' : 'in_progress',
  conclusion,
  started_at,
})

const page = (sha: string) => `<meta name="commit" content="${sha}">`
function serve(sha: string) {
  answer('page.html', page(sha))
  answer('rooms.json', '{}')
}

function executable(name: string, body: string) {
  writeFileSync(join(root, 'bin', name), `#!/usr/bin/env bash\n${body}\n`)
  chmodSync(join(root, 'bin', name), 0o755)
}

function release(step: string, tag = 'release-2') {
  git('push', '--quiet', 'origin', '--all')
  git('fetch', '--quiet', 'origin')
  const run = spawnSync('bash', [SCRIPT, step], {
    cwd: work,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: [join(root, 'bin'), process.env.PATH].join(delimiter),
      STUB: root,
      TAG: tag,
      GITHUB_REPOSITORY: 'owner/game',
      GITHUB_STEP_SUMMARY: join(root, 'summary'),
      SITE_URL: 'https://game.example',
      RELEASE_ID: '7',
      TRIES: '2',
    },
  })
  return { ok: run.status === 0, output: run.stdout + run.stderr }
}

const live = () => git('ls-remote', 'origin', 'refs/heads/production').split('\t')[0]

let first: string
let second: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'release-'))
  work = join(root, 'work')
  mkdirSync(work)
  mkdirSync(join(root, 'bin'))
  answer('summary', '')
  answer('calls', '')
  executable(
    'gh',
    `case "$*" in
  *"workflows/ci.yml/runs?head_sha=$(git rev-parse "refs/tags/$TAG^{commit}")&event=push"*) file=ci.json ;;
  *workflows*) echo "asked for the wrong runs: $*" >&2; exit 1 ;;
  *activity*) file=activity.json ;;
  *check-runs*) file=checks.json ;;
  *) echo "$*" >> "$STUB/calls"; exit 0 ;;
esac
query=.
while [ $# -gt 0 ]; do [ "$1" = --jq ] && query=$2; shift; done
jq -r "$query" "$STUB/$file"`,
  )
  executable(
    'curl',
    'case "$*" in */api/rooms) cat "$STUB/rooms.json" ;; *) cat "$STUB/page.html" ;; esac',
  )
  executable('sleep', 'true')

  execFileSync('git', ['init', '--quiet', '--bare', join(root, 'github.git')])
  git('init', '--quiet', '--initial-branch=main')
  git('remote', 'add', 'origin', join(root, 'github.git'))
  first = commit('first')
  git('branch', 'production')
  second = commit('second')
  git('tag', 'release-2')
  ci(passed)
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

test('a tested commit of main may go live, and production moves to exactly it', () => {
  commit('merged after the release was cut')
  expect(release('check').ok).toBe(true)
  expect(live()).toBe(first)
  expect(release('move').ok).toBe(true)
  expect(live()).toBe(second)
})

test.each([
  ['failed', { status: 'completed', conclusion: 'failure' }],
  ['were cancelled', { status: 'completed', conclusion: 'cancelled' }],
  ['never end', { status: 'in_progress', conclusion: null }],
])('a commit whose tests %s is refused', (_, run) => {
  ci(run)
  const { ok, output } = release('check')
  expect(ok).toBe(false)
  expect(output).toContain("didn't pass")
})

test('a commit that never had its tests run is refused', () => {
  ci()
  expect(release('check')).toMatchObject({ ok: false })
  expect(readFileSync(join(root, 'summary'), 'utf8')).toContain('CI: missing')
})

test('a tag that is not a release name is refused', () => {
  git('tag', 'v2')
  const { ok, output } = release('check', 'v2')
  expect(ok).toBe(false)
  expect(output).toContain("isn't named like")
})

test('a commit on neither main nor a hotfix branch is refused', () => {
  git('checkout', '--quiet', '-b', 'idea')
  commit('unreviewed')
  git('tag', 'release-2.1')
  const { ok, output } = release('check', 'release-2.1')
  expect(ok).toBe(false)
  expect(output).toContain('neither main nor a hotfix/ branch')
})

test('an older version is refused', () => {
  git('tag', 'release-1')
  git('branch', '--force', 'production', second)
  git('tag', '--force', 'release-1', first)
  const { ok, output } = release('check', 'release-1')
  expect(ok).toBe(false)
  expect(output).toContain('older than the version that is live')
})

test('an urgent fix goes live without main, and main only once it holds the fix', () => {
  git('checkout', '--quiet', '-b', 'hotfix/deal', 'production')
  const fix = commit('urgent fix')
  git('tag', 'release-1.1')
  expect(release('check', 'release-1.1').ok).toBe(true)
  expect(release('move', 'release-1.1').ok).toBe(true)
  expect(live()).toBe(fix)

  git('branch', '--force', 'production', fix)
  const { ok, output } = release('check')
  expect(ok).toBe(false)
  expect(output).toContain('Merge that fix into main first')

  git('checkout', '--quiet', 'main')
  git('merge', '--quiet', '--no-ff', '--no-edit', 'hotfix/deal')
  git('tag', 'release-2.1')
  expect(release('check', 'release-2.1').ok).toBe(true)
})

test('production stays where it is when it cannot step forward', () => {
  git('checkout', '--quiet', 'production')
  const fix = commit('urgent fix')
  const { ok, output } = release('move')
  expect(ok).toBe(false)
  expect(output).toContain('GitHub refused')
  expect(live()).toBe(fix)
})

test('a release is live once the site serves its commit and the live database is done', () => {
  serve(second)
  answer('activity.json', [{ after: second, timestamp: MOVED }])
  answer('checks.json', {
    check_runs: [check(null, AFTER), check('skipped', AFTER), check('success', AFTER)],
  })
  expect(release('live')).toMatchObject({ ok: true })
})

test('a site that still serves the old version is not live', () => {
  serve(first)
  const { ok, output } = release('live')
  expect(ok).toBe(false)
  expect(output).toContain("doesn't show it")
})

test('a site whose server fails is not live, even with its database done', () => {
  answer('page.html', page(second))
  answer('activity.json', [{ after: second, timestamp: MOVED }])
  answer('checks.json', { check_runs: [check('success', AFTER)] })
  const { ok, output } = release('live')
  expect(ok).toBe(false)
  expect(output).toContain("server doesn't answer")
})

test('a database check is only believed once production is known to have moved', () => {
  serve(second)
  answer('activity.json', [{ after: first, timestamp: BEFORE }])
  answer('checks.json', { check_runs: [check('success', AFTER)] })
  expect(release('live')).toMatchObject({ ok: false })
})

test.each([
  ['only the test project had run it, before production moved', [['success', BEFORE]], 'missing'],
  ['the live project skipped it', [['skipped', AFTER]], 'missing'],
  ['a migration failed', [['failure', AFTER]], 'failure'],
] as const)('a release says so when %s', (_, runs, said) => {
  serve(second)
  answer('activity.json', [{ after: second, timestamp: MOVED }])
  answer('checks.json', { check_runs: runs.map(([conclusion, at]) => check(conclusion, at)) })
  const { ok, output } = release('live')
  expect(ok).toBe(false)
  expect(output).toContain(`Supabase: ${said}`)
})

test('a release that went live becomes the latest one', () => {
  expect(release('mark-live').ok).toBe(true)
  const calls = readFileSync(join(root, 'calls'), 'utf8')
  expect(calls).toContain('repos/owner/game/releases/7')
  expect(calls).toContain('prerelease=false')
  expect(calls).toContain('make_latest=true')
})
