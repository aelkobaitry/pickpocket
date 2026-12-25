# Releases

**The switch is not made yet: Vercel and Supabase still follow `main`, so a merge to `main` still goes live.** The rest of this page holds once both follow `production`. Whoever confirms that removes this paragraph and the matching lines in `CLAUDE.md` and `README.md`.

| Branch       | What it feeds                                                                          | How it changes                                             |
| ------------ | -------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `main`       | The test site, a Vercel preview at the branch's own address, behind a Vercel sign-in   | A pull request per piece of work, merged when checks pass  |
| `production` | The live game, https://pickpocket-seven.vercel.app, and the live database's migrations | A release: a pull request from `main`, on the owner's word |

Until the test site has a database of its own, it uses the live one, and the game has a single room: anyone playing on the test site sits at the same table as real players. Open it to look, not to play.

## Making a release

1. Get the owner's word for this release.
2. Open a pull request from `main` to `production` that lists what players will notice and any new file in `supabase/migrations/`. CI runs on it.
3. Merge it with **Create a merge commit**. A squash or rebase gives `production` commits that `main` doesn't have, and later releases then show old changes again or conflict.
4. Check that Vercel's production deployment is built from the merge commit on `production`, that the "Supabase Preview" check on that commit succeeded, and that https://pickpocket-seven.vercel.app loads and `/api/view` answers.

Vercel and Supabase start on the merge at the same time and neither waits for the other, so the new code can run for a moment before its migration, and the old code after it. Write a migration so the code on either side of it still works: add in one release, remove in a later one.

## Undoing a release

Roll the live game back in Vercel (**Instant Rollback**; the Hobby plan reaches only the deployment just before). Then fix or revert the change on `main` and release that. Don't revert the merge commit on `production`: git then counts its commits as released, and the next release leaves them out. After a rollback Vercel puts no new deployment live by itself, so the next release has to be promoted by hand, which switches that back on. A rollback doesn't undo a migration; [server.md](design/server.md) says what a game saved under newer rules needs.

## An urgent fix

Fix it on `main` first and release as usual. If `main` holds work that can't go live yet, branch from `production`, open the pull request against `production`, and merge the same fix to `main` straight after.
