# Releases

| Branch       | What it feeds                                                                                                            | How it changes                                            |
| ------------ | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------- |
| `main`       | The test site, a Vercel preview at the branch's own address, behind a Vercel sign-in, and the test database's migrations | A pull request per piece of work, merged when checks pass |
| `production` | The live game, https://pickpocket-seven.vercel.app, and the live database's migrations                                   | Only by the owner publishing a release on GitHub          |

There are two Supabase projects, `pickpocket` (live) and `pickpocket-test`. Vercel gives the live one's variables to Production only and the test one's to Preview only, so nothing on the test site, or on a pull request's preview, touches the live game. All previews share the test database and its rooms. Each project applies the migrations of its own branch. A preview of a pull request with a new migration runs without it until the pull request merges to `main`.

## Release names

The version live when `production` took over from `main`, on 25 December 2026, is release 1 (`8398d0b`, tag `release-1`). The next is release 2, by the owner's decision, then 2.1, 2.2 and so on, past 2.9 to 2.10. The owner alone decides when a change is major enough for the next whole number. An urgent fix takes the next number too.

A release is a git tag, `release-2.1`, and a GitHub release titled "Release 2.1" with a few plain lines on what changed for players. The tag, `production` and the live game are the same commit. The tag, the title and the notes are public: no personal details. These numbers have nothing to do with the v1, v2 and v3 build phases in the task list, so write "release 2.1", never "v2.1". The game shows no number; its page carries the commit it was built from in a `commit` meta tag, which the release workflow reads back.

## Making a release

Publishing the release is the whole step, and only the owner does it. An agent gets it ready: checks the change on the test site, sees all three CI jobs pass on `main`'s newest commit, names any new file in `supabase/migrations/`, and writes the notes for the owner to paste.

1. On GitHub, **Releases**, then **Draft a new release**.
2. **Choose a tag**: type the next name, such as `release-2`, and **Create new tag**. **Target**: `main`, which means its newest commit at the moment of publishing.
3. Title "Release 2", the notes, then **Publish release**. A draft does nothing, and neither does one marked as a pre-release.

[The Release workflow](../.github/workflows/release.yml) does the rest, in [`scripts/release.sh`](../scripts/release.sh):

1. It refuses a tag not named as above, a commit on neither `main` nor a `hotfix/` branch, and one that doesn't contain what is live now.
2. It waits for the commit's CI, up to 75 minutes, and refuses it unless every job passed.
3. It moves `production` forward to that commit, never by force. Vercel and Supabase deploy from there.
4. It waits until the live site serves that commit, then until the live Supabase project reports success, then until `/api/rooms` answers.
5. It marks the release as the latest one.

**If any of that fails, the release is marked as a pre-release**, so the one GitHub calls "Latest" is always the last that went live in full. The failed run, under **Actions**, says why in its summary and says whether the live game changed: up to step 3 it hasn't. What to do next depends on that:

- **`production` hadn't moved:** once the cause is gone, **Re-run all jobs** on that run tries the same commit again. If the code has to change, publish a new release from the fixed commit, with the next number.
- **`production` had moved, but Vercel's build failed:** a re-run alone deploys nothing. Redeploy it in Vercel, then re-run to check.
- **A migration failed:** fix it on `main` and publish the next release.
- **The game's server doesn't answer:** the newest production deployment's logs in Vercel say why.

Never re-run the run of an older release: it is refused, but that release is then marked as a pre-release. Publish one release at a time: with a third one while two are under way, GitHub drops the one that waits without marking it.

The rules on `production` (the "production checks" ruleset) allow only a step forward to a commit whose three CI jobs passed. They don't ask for a pull request, since the workflow's own token can't skip a rule and no other key is needed this way. Nobody pushes to `production` by hand. A release needs the workflow in its own commit, so a release of anything older than this workflow does nothing.

Vercel and Supabase start on the move at the same time and neither waits for the other, so for a moment the new code can run without its migration, or the old code with it. Try the migration on the test site first. Write it so the code on either side of it still works: add in one release, remove in a later one. A new card's `deck_cards` row goes in with `enabled` false and is ticked once the release is live, since an enabled card that the running code doesn't know stops every game from starting. The next release then gives the card its count in `config/deck.json` and the README, which How to play and the fallback deck read, with a matching enabled seed row (`on conflict do nothing`).

## Undoing a release

This takes seconds, so it comes before finding the cause. On the owner's word, untick any card that came with the release, then roll the live game back in Vercel (**Instant Rollback**; the Hobby plan reaches only the deployment just before). Then fix or revert the change on `main` and release that. After a rollback Vercel puts no new deployment live by itself, so the next release's run ends with "doesn't show it": promote its deployment by hand in Vercel, which switches that back on, then re-run it. Its migrations apply when `production` moves, before that. A rollback doesn't undo a migration, and the older code clears a game saved under newer rules by itself.

**From release 3 back to 2.2, put the old room back too.** Release 2.2 knows only one room, and release 3 took it out. Without it the game answers everyone with an error. In the live project's SQL Editor in Supabase, run this just before the rollback and once more right after it, since release 3 clears away a room with nobody in it whenever someone creates one:

```sql
insert into public.rooms (id, code, name, is_public)
values ('main', 'MMMMM', 'The old room', false)
on conflict (id) do nothing;
```

Running it twice does no harm, and `server/integration/upgrade.test.ts` runs it as it stands here. Everyone then starts afresh in the one room, and games in the rooms of release 3 are lost. Tabs still open on release 3 have to be opened again at the game's front address. Going forward again needs nothing: release 3 treats the old room like any private one.

## An urgent fix

Fix it on `main` first and release as usual. If `main` holds work that can't go live yet (from release 2 on, since release 1's commit has no Release workflow):

1. Branch from `production` as `hotfix/<what>`, commit the fix and push. CI runs on the branch.
2. The owner publishes a release with that branch as the **Target**.
3. Once it is live, open a pull request from the hotfix branch to `main` and merge it with a merge commit, not a squash or a copy of the fix. Until then the workflow refuses releases from `main`, which would take the fix out of the live game.
