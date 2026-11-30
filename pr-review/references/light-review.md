# The light review

One direct pass by you, reported in the terminal. It is the right depth for a re-review, a small or low-risk PR, and a batch of PRs. It costs a few minutes and leaves the user's machine as it found it.

## What a light review does not do

- No sub-agent reviewers. You read the code yourself.
- No screenshots, and nothing started for them: no dev server, no database, no containers.
- No worktrees and no installs. Read files with `git show <headSha>:<path>`, which `pr-data.mjs` has already made possible.
- No HTML report, unless the user passed `--report` or asks for one afterward.
- Nothing from the PR is run. CI is the evidence that tests pass: say how many checks passed, and say that you did not run them.

If a finding cannot be confirmed without running something, say what you would need to run and ask. Do not set it up on your own.

## Steps

1. **Gather.** `node <skill-dir>/scripts/pr-data.mjs <n>` for each PR. Read the description in `pr.json`. The script's `re-review:` line and `history` in `pr.json` tell you whether the user has reviewed this PR before.
2. **Pick the path.** A re-review follows "Re-review" below. A first review follows "First look".
3. **Verify** every finding with SKILL.md step 6. The same bar applies as in a full review: a finding you could not confirm is left out.
4. **Check the two things reviews miss**: migration-number collisions and conflicts with other open PRs. `git merge-tree --write-tree --name-only <headA> <headB>` shows a conflict between two open PRs without touching the checkout.
5. **Report** in the terminal (format below), offer the push, and stop.

## First look

Read `pr.diff` once through, then the full file around anything that changes behavior. Work the frontend checklist against the frontend files when the frontend lens is on. Spend the time where the risk is: product code before tests, and state, permissions, data writes and error paths before layout.

On a PR whose `size.tier` is `large`, say in your first line that a light pass reads it unevenly and name what you read closely. If the PR looks risky as well as large (auth, migrations, money, data deletion), say that a full review is the better fit and let the user choose. Do not upgrade on your own.

## Re-review

The question is narrower than a first review: is what was asked for done, and did the fix break anything?

1. **Read the threads.** `history.threads` has each inline comment with the author's replies. For each one the user raised, find the code at the head and decide: fixed, partly fixed, not fixed, or declined with a reason. An author's "Fixed in abc123" is a claim to check, not a result.
2. **Read what changed since.** `since.diff` is the diff from the last reviewed commit to the head. Review it as new code: a fix is where new bugs come from. Read the full file around each change.
   - A commit marked `merge: true` in `history.commitsSince` pulls the base branch into `since.diff`. Read that commit with `git show <sha>` instead, which shows only the conflict resolutions.
   - When `history.rebasedSince` is true there is no `since.diff`. Use the commit list to find what is new, and say in the report that the branch was rebased.
3. **Leave the rest alone.** Code the user already reviewed and did not comment on is not reopened, unless the new commits change how it behaves. A new finding in old, unchanged code needs to be worth the extra round it costs the author. Say it is from code that was there last time.
4. **Check the tests the fix added.** Each fixed comment should have a test that would fail without the fix. Name it in the report when one is missing.

A PR with no commits since the last review has nothing to re-review. Say so, and report the state of the threads.

## Several PRs at once

Review them one after another in the same session, and give one report with a section per PR. Check each pair of open PRs for conflicts and give a merge order when it matters.

## The terminal report

```
#183 — Sync queued message
Approve. <one sentence: why>

Earlier comments
- Fixed: <the comment in a few words> — path/to/file.tsx:292
- Not fixed: <what is still wrong> — path/to/file.tsx:310

New findings
- <what goes wrong, for whom, then the cause> — path/to/file.tsx:120

Not checked: tests not run locally (CI 12 of 12 passed), app not opened.
```

- Lead with the verdict. Leave out a section that has nothing in it.
- One or two sentences per finding, with the file and line at the head commit.
- The finding rules in SKILL.md step 7 apply: plain language first, no nits, no praise padding, say what was not done.
- Always include the "Not checked" line. It is what lets the user decide whether a light pass was enough.

Close by offering the push, then stop:

> Want me to post this on GitHub?

## Pushing after a light review

Phase 2 in SKILL.md applies unchanged: nothing is posted until the user says so, comments carry no severity, and the body stays light.

- **Approve**: one line, for example "Approved. The earlier comments are fixed." No inline comments.
- **Request changes**: inline comments on the findings, body "One change." or "Three changes."
- Before posting, check the head has not moved since you reviewed it (`gh pr view <n> --json headRefOid`). If it has, review the new commits first.
- A comment that is still not fixed gets a reply on its own thread, not a new thread.
