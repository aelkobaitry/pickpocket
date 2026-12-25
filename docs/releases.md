# Releases

| Branch       | What it feeds                                                                                                            | How it changes                                                   |
| ------------ | ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| `main`       | The test site, a Vercel preview at the branch's own address, behind a Vercel sign-in, and the test database's migrations | A pull request per piece of work, merged when checks pass        |
| `production` | The live game, https://pickpocket-seven.vercel.app, and the live database's migrations                                   | A release from `main` or an urgent fix, each on the owner's word |

There are two Supabase projects, `pickpocket` (live) and `pickpocket-test`. Vercel gives the live one's variables to Production only and the test one's to Preview only, so nothing on the test site, or on a pull request's preview, touches the live game. All previews share the test database and its one room. Each project applies the migrations of its own branch. A preview of a pull request with a new migration runs without it until the pull request merges to `main`.

## Release names

The version live when `production` took over from `main`, on 25 December 2026, is release 1 (`8398d0b`, tag `release-1`). The next is 2, by the owner's decision: the redesigned look and the fixes from the first web playtest. After it come 2.1, 2.2 and so on, past 2.9 to 2.10, until the owner decides a change is major enough for the next whole number. An urgent fix takes the next number too.

Each release is a git tag on its merge commit, `release-2`, and a GitHub release titled "Release 2" with a few plain lines on what changed for players. The owner publishes it on GitHub, which makes the tag; the access agents work with can create neither. Both are public: no personal details. These numbers have nothing to do with the v1, v2 and v3 build phases in the task list, so write "release 2", never "v2". The game itself shows no number.

## Making a release

1. Open a pull request from `main` to `production` titled "Release <next number>". Its description holds the release notes, what changed for players, and lists any new file in `supabase/migrations/`. CI runs on it.
2. Ask the owner for the word on that description. Note the pull request's head commit: whatever merges to `main` later joins the same pull request.
3. When all three CI jobs have passed and the head is still that commit, merge with **Create a merge commit** (in the API, `merge_method: merge` and the head as `sha`). If the head has moved, ask again. After a squash or rebase git can't tell that `main`'s commits are already released, and later releases show them again or conflict.
4. Check that Vercel's production deployment is built from the merge commit on `production`, that the live project's "Supabase Preview" check on that commit succeeded (both projects report under that name; `details_url` holds the project, and `skipped` is not a pass), and that https://pickpocket-seven.vercel.app loads and `/api/view` answers.
5. Hand the owner the release to publish on GitHub: tag `release-<number>`, target `production`, title "Release <number>" and the notes they saw. Then check that the tag points at the merge commit.

Vercel and Supabase start on the merge at the same time and neither waits for the other, so for a moment the new code can run without its migration, or the old code with it. Try the migration on the test site first. Write it so the code on either side of it still works: add in one release, remove in a later one. A new card's `deck_cards` row goes in with `enabled` false and is ticked once the release is live, since an enabled card that the running code doesn't know stops every game from starting. The next release then gives the card its count in `config/deck.json` and the README, which How to play and the fallback deck read, with a matching enabled seed row (`on conflict do nothing`).

## Undoing a release

This takes seconds, so it comes before finding the cause. On the owner's word, untick any card that came with the release, then roll the live game back in Vercel (**Instant Rollback**; the Hobby plan reaches only the deployment just before). Then fix or revert the change on `main` and release that. Don't revert the merge commit on `production`: git then counts its commits as released, and the next release leaves them out. After a rollback Vercel puts no new deployment live by itself, so the next release has to be promoted by hand, which switches that back on; its migrations still apply on the merge. A rollback doesn't undo a migration, and the older code clears a game saved under newer rules by itself.

## An urgent fix

Fix it on `main` first and release as usual. If `main` holds work that can't go live yet, branch from `production` and open the pull request against `production`. It needs the owner's word like any release. Straight after, open a pull request from `production` to `main` and merge it with a merge commit, not a copy of the fix, which would conflict in a later release. The owner then publishes it as above.
