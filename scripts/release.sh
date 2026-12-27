#!/usr/bin/env bash
# The steps of .github/workflows/release.yml, which docs/releases.md describes.
set -euo pipefail

: "${TAG:?}" "${GITHUB_REPOSITORY:?}"
production=${PRODUCTION_BRANCH:-production}
site=${SITE_URL:-https://pickpocket-seven.vercel.app}
summary=${GITHUB_STEP_SUMMARY:-/dev/null}
api="repos/$GITHUB_REPOSITORY"

say() {
  echo "$1"
  echo "$1" >> "$summary"
}

stop() {
  echo "::error title=$TAG::$1"
  echo "**$1**" >> "$summary"
  exit 1
}

commit() { git rev-parse --verify --quiet "refs/tags/$TAG^{commit}"; }
live_commit() { git rev-parse --verify --quiet "refs/remotes/origin/$production"; }

# TRIES is for the tests, which have no reason to try as often.
wait_for() {
  local tries=${TRIES:-$1} pause=$2
  shift 2
  while ! "$@"; do
    tries=$((tries - 1))
    [ "$tries" -gt 0 ] || return 1
    sleep "$pause"
  done
}

read_tests() {
  tests=$(gh api "$api/actions/workflows/ci.yml/runs?head_sha=$sha&event=push&per_page=1" \
    --jq '.workflow_runs[0] | if . == null then "missing" elif .status == "completed" then .conclusion else "running" end')
}
tests_started() { read_tests && [ "$tests" != missing ]; }
tests_finished() { read_tests && [ "$tests" != running ]; }

check() {
  [[ "$TAG" =~ ^release-[1-9][0-9]*(\.[1-9][0-9]*)?$ ]] ||
    stop "Not live: the tag $TAG isn't named like release-2 or release-2.1. The live game hasn't changed."
  sha=$(commit) || stop "Not live: there is no tag $TAG. The live game hasn't changed."
  local now
  now=$(live_commit) || stop "Not live: there is no $production branch to move."

  if [ -z "$(git branch -r --contains "$sha" --list origin/main 'origin/hotfix/*')" ]; then
    stop "Not live: $TAG is on neither main nor a hotfix/ branch. The live game hasn't changed."
  fi
  if ! git merge-base --is-ancestor "$now" "$sha"; then
    if git merge-base --is-ancestor "$sha" "$now"; then
      stop "Not live: $TAG is older than the version that is live. The live game hasn't changed."
    fi
    stop "Not live: the live game holds an urgent fix that $TAG doesn't. Merge that fix into main first. The live game hasn't changed."
  fi

  tests=missing
  echo "Waiting for the tests of ${sha:0:7}"
  if wait_for 10 30 tests_started; then wait_for 140 30 tests_finished || true; fi
  [ "$tests" = success ] ||
    stop "Not live: the tests of ${sha:0:7} didn't pass (CI: $tests). The live game hasn't changed."
  say "The tests of ${sha:0:7} passed."
}

move() {
  sha=$(commit)
  # No force: GitHub then refuses anything but a step forward, whatever happened since the check.
  git push origin "$sha:refs/heads/$production" ||
    stop "Not live: GitHub refused to move $production to ${sha:0:7}. The live game hasn't changed."
  say "$production is at ${sha:0:7}."
}

site_has_it() {
  local page
  page=$(curl -fsS --max-time 20 "$site/") && [[ "$page" == *"content=\"$sha\""* ]]
}

server_answers() { curl -fsS --max-time 20 -o /dev/null "$site/api/rooms"; }

# Both Supabase projects report as "Supabase Preview" on the same commit, and the test one did so when
# the commit reached main. After production moves, the live one says success, the test one skipped.
database_finished() {
  local moved
  moved=$(gh api "$api/activity?ref=refs/heads/$production&per_page=1" |
    jq -r --arg sha "$sha" '.[0] | select(.after == $sha) | .timestamp') && [ -n "$moved" ] &&
    database=$(gh api "$api/commits/$sha/check-runs?check_name=Supabase%20Preview&filter=all&per_page=100" |
      jq -r --arg moved "$moved" '[.check_runs[]
        | select(.status == "completed" and (.started_at | fromdate) >= ($moved | fromdate) - 5)
        | .conclusion | select(. != "skipped")]
        | if index("success") then "success" else (.[0] // "missing") end') &&
    [ "$database" != missing ]
}

live() {
  sha=$(commit)
  wait_for 60 15 site_has_it ||
    stop "$production moved to ${sha:0:7}, but $site doesn't show it. Look at the newest production deployment in Vercel."
  say "$site serves ${sha:0:7}."

  database=missing
  wait_for 40 15 database_finished || true
  [ "$database" = success ] ||
    stop "$site serves ${sha:0:7}, but its database changes didn't go through (Supabase: $database). Look at the live project in Supabase."
  say "The live database is up to date."

  # Asked last, since it may need the new columns.
  wait_for 20 15 server_answers ||
    stop "$site serves ${sha:0:7} with its database changes, but the game's server doesn't answer. Look at the newest production deployment's logs in Vercel."
  say "The game's server answers."
}

mark_latest() {
  gh api --silent -X PATCH "$api/releases/${RELEASE_ID:?}" -F prerelease=false -f make_latest=true
}

mark_live() {
  wait_for 5 10 mark_latest
  say "**$TAG is live.**"
}

case "${1:-}" in
  check) check ;;
  move) move ;;
  live) live ;;
  mark-live) mark_live ;;
  *) echo "usage: $0 check|move|live|mark-live" >&2 && exit 2 ;;
esac
