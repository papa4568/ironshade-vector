# AO-19 — review one-shot P28-F6 hotfix route (preparation)

## Evidence and limitation

Draft PR #449 head 064220da79b6841669a69a9b0866f1748105f42c
passed full build, browser desktop/mobile, exact-APK API 35 real post-resume
FIRE, API 36 and EV-9 trusted observation. Its only failed technical
candidate step is the missing independent hotfix review. P28-G9 remains
the current unfinished product item, which existing reviewer fallback
incorrectly selects for this earlier P28-F6 regression repair.

The new pinned review contract rejects any other PR, source repo, branch,
changed path list, Git object SHA/mode, closed PR or unrelated product
task. The actual independent P28-F6 review must inspect the unchanged
original five reviewed game/test file Git objects and mandatory Android
post-HOME FIRE, renderer and cache-regression evidence; it must not
approve unfinished P28-G9 visuals.

## Protected-source preparation, not promotion

No protected agent/tools path changes in the preparation PR. These
reviewable source files stage the future four protected Git blobs:

- tools/ao19-p28f6-contract.staged.mjs
- tools/ao19-p28f6-route-patches.mjs
- tools/ao19-p28f6-route-bootstrap.mjs

Focused negative tests and the dedicated nonprivileged CI workflow
validate this frozen source proposal.

This exact PR is a **proposed AO-19 verified closeout candidate**. Its status
does not constitute completion until all exact-head technical and trusted
independent security gates pass. The closeout transition is essential: it
ensures AO-19 does not remain active on main and shadow P28-F6 routing.

After an actual independent AO-19 security PASS, the repository owner must
separately authorize merging this exact reviewed commit. The privileged
bootstrap independently verifies an immutable, owner-authored, unedited
PR #450 comment placed AFTER the trusted independent PASS and BEFORE merge:

    /ao19-authorize-merge 450 <exact-reviewed-AO19-PR-head-sha>

The owner must then separately approve and execute the merge. Only after
that can a fresh owner-authored comment on the merged PR trigger the
trusted-main one-use bootstrap:

    /ao19-promote-p28f6-review 450 <exact-approved-AO19-PR-head-sha>

The trusted-main helper independently revalidates exact-head CI,
actual Copilot PASS and run provenance, EV-9, reviewed source blob pins,
and current main SHA, then atomically updates precisely four protected
agent files while deleting itself in the same non-force commit.
The helper never executes candidate code with privileged GitHub access.
The workflow file remains inert after helper deletion.

### Stale command and current-main drift safeguards

The one-shot promotion command is accepted only for the immutable `created`
event from PR #450's owner, tied to its original GitHub comment ID. The
privileged bootstrap independently re-fetches that comment from GitHub with
read-only issue permission before other authorization work **and again
immediately before updating main**. It rejects a deleted command, an edited
command (including one edited back to its original text), identity/issue ID
changes, future-dated commands, and any command older than 30 minutes. The
promotion command must have been created **after** the reviewed PR merge.
Queued executions and manually rerun workflows do not bypass these checks.

Before protected writes, the helper verifies via GitHub's immutable commit
compare API that the original PR #450 merge commit is still an ancestor of
the exact checked-out current main commit. It validates the current
`agent/task-graph.json` and `docs/content-roadmap.md` Git blob identities
against the independently reviewed candidate, requires AO-19 and every
authoritative AO task to remain `verified`, and preserves the original
AO/product selection boundary. Reopened AO work, roadmap reordering,
rewritten/dropped merges or any graph drift **block** promotion and require
a fresh review rather than guessing which task to select.

The same focused self-test rejects stale, modified or deleted live comments,
replayed/edited events, diverged or lost-merge ancestry, graph/roadmap
drift and reactivated AO-19 or sibling AO tasks. These fail-closed guards
do not replace owner approval, technical CI, independent review, actual
EV-9 evidence, or the atomic one-time promotion transaction.


Only after that separately authorized promotion should PR #449 be
rebased on trusted main, rebuilt, reviewed as P28-F6 and considered
for *separate* owner-authorized merge. No P28-G9 roadmap change,
merger, deployment, signing, or waiver occurs here.

The standalone owner-promotion gate fails if either browser matrix job is absent; it verifies the trusted independent source job and publication log as well as the real pull_request_target EV-9 observer, and checks the patch-module Git blob before dynamic import. An owner-authored approval after review is not a merge by itself.

## Independent review corrections

The trusted pull-request route requires GitHub comparison ancestry and a complete
base-to-head object inventory, including unchanged roadmap blobs. PR file lists
alone are insufficient because they are merge-base-relative. A disposable Git
worktree executes the generated selector against real pinned PR #449 objects,
proves P28-F6 selection and P28-G9 fallback, and rejects diverged history and
extra paths. No proposed protected files are installed into the actual candidate.

A read-only PR workflow authenticates the actual trusted EV-9 observer job and
exact log marker; its receipt includes source run/job IDs and candidate/base SHA
in the artifact name for the existing reviewer collector. This is evidence
transport, not trusted review or promotion authority. The privileged helper
independently queries and authenticates the actual observer again before any
protected-source write. No protected reviewer or acceptance gate is weakened.

## Reviewed base queue and destination repository guard

The one-shot P28-F6 review exception is also bound to the exact trusted-base
`docs/content-roadmap.md` Git blob `108864347670b6e48770d164ce532bd66ee897d9`,
which the verifier checks both by Git object identity **and source bytes**.
The first unchecked executable item must still be `P28-G9`; a roadmap
change already in the base blocks the exception even when base-to-head diff
contains only the five pinned P28-F6 objects. Local selector and candidate
evidence inspect the actual base Git blob; trusted API review separately
retrieves and validates the immutable roadmap blob and complete base tree.

The review route rejects an event whose `repository.full_name` differs from
`papa4568/ironshade-vector`, a PR whose destination `base.repo.full_name`
differs, or a source fork. The protected trusted reviewer also requires the
same destination identity. Negative tests include wrong event destination,
wrong PR base destination, forged roadmap bytes, changed trusted-base
roadmap object, and an actual generated-selector Git history with roadmap
drift already committed to the base. No normal P28-G9 fallback ordering is
changed or silently advanced.
