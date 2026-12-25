# Releases

**The switch is not made yet: Vercel and Supabase still follow `main`, so a merge to `main` still goes live.** The rest of this page holds once both follow `production`. Until then `production` feeds nothing and is kept level with `main` by a plain fast-forward push; do that once more just before the switch, so nothing older goes live. Whoever confirms the switch removes this paragraph and the matching lines in `CLAUDE.md` and `README.md`.

| Branch       | What it feeds                                                                          | How it changes                                                   |
| ------------ | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `main`       | The test site, a Vercel preview at the branch's own address, behind a Vercel sign-in   | A pull request per piece of work, merged when checks pass        |
| `production` | The live game, https://pickpocket-seven.vercel.app, and the live database's migrations | A release from `main` or an urgent fix, each on the owner's word |

The test site has no database of its own yet: it uses the live one, without the migrations still waiting on `main`, and the game has a single room. Anyone playing there sits at the same table as real players, and if `main` changes the rules version (`rules` in a saved game), only opening the page clears the game being played live.

## Release names

The version live when `production` takes over is release 1. The next is 1.1, then 1.2 and so on, past 1.9 to 1.10. The owner alone decides when a change is major enough for 2, and the count starts again from there (2, 2.1). An urgent fix takes the next number too.

Each release is a git tag on its merge commit, `release-1.1`, and a GitHub release titled "Release 1.1" with a few plain lines on what changed for players. Both are public: no personal details. These numbers have nothing to do with the v1, v2 and v3 build phases in the task list, or with the `?ui=v2` look, so write "release 1.1", never "v1.1". The game itself shows no number.

## Making a release

1. Open a pull request from `main` to `production` titled "Release <next number>". Its description holds the release notes, what changed for players, and lists any new file in `supabase/migrations/`. CI runs on it.
2. Ask the owner for the word on that description. Note the pull request's head commit: whatever merges to `main` later joins the same pull request.
3. When all three CI jobs have passed and the head is still that commit, merge with **Create a merge commit** (in the API, `merge_method: merge` and the head as `sha`). If the head has moved, ask again. After a squash or rebase git can't tell that `main`'s commits are already released, and later releases show them again or conflict.
4. Check that Vercel's production deployment is built from the merge commit on `production`, that the "Supabase Preview" check on that commit succeeded, and that https://pickpocket-seven.vercel.app loads and `/api/view` answers.
5. Tag the merge commit and publish the GitHub release with the notes the owner saw.

Vercel and Supabase start on the merge at the same time and neither waits for the other, so for a moment the new code can run without its migration, or the old code with it. Write a migration so the code on either side of it still works: add in one release, remove in a later one. A new card's `deck_cards` row goes in with `enabled` false and is ticked once the release is live, since an enabled card that the running code doesn't know stops every game from starting.

## Undoing a release

This takes seconds, so it comes before finding the cause. On the owner's word, untick any card that came with the release, then roll the live game back in Vercel (**Instant Rollback**; the Hobby plan reaches only the deployment just before). Then fix or revert the change on `main` and release that. Don't revert the merge commit on `production`: git then counts its commits as released, and the next release leaves them out. After a rollback Vercel puts no new deployment live by itself, so the next release has to be promoted by hand, which switches that back on; its migrations still apply on the merge. A rollback doesn't undo a migration; [server.md](design/server.md) says what a game saved under newer rules needs.

## An urgent fix

Fix it on `main` first and release as usual. If `main` holds work that can't go live yet, branch from `production` and open the pull request against `production`. It needs the owner's word like any release. Straight after, open a pull request from `production` to `main` and merge it with a merge commit, not a copy of the fix, which would conflict in a later release. Then tag it and publish its notes as above.
