import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  HOTFIX_PR, HOTFIX_BRANCH, HOTFIX_REPO, HOTFIX_BLOBS, HOTFIX_TASK,
  HOTFIX_REVIEWED_ROADMAP_SHA, HOTFIX_NEXT_PRODUCT, verifyReviewedProductQueue,
  verifyPinnedHotfixIdentity, verifyPinnedHotfixPull, maybePinnedHotfixReview,
} from '../tools/ao19-p28f6-contract.staged.mjs';
const baseSha = 'a'.repeat(40), headSha = 'b'.repeat(40);
const roadmapText = readFileSync('docs/content-roadmap.md', 'utf8');
assert.equal(HOTFIX_NEXT_PRODUCT, 'P28-G9');
assert.equal(verifyReviewedProductQueue({
  sha: HOTFIX_REVIEWED_ROADMAP_SHA, markdown: roadmapText,
}), true);
for (const patch of [
  { sha: 'c'.repeat(40), markdown: roadmapText },
  { sha: HOTFIX_REVIEWED_ROADMAP_SHA, markdown: roadmapText.replace('P28-G9', 'P28-H1') },
  { sha: HOTFIX_REVIEWED_ROADMAP_SHA, markdown: roadmapText.replace('- [ ] **P28-G9', '- [x] **P28-G9') },
  { sha: HOTFIX_REVIEWED_ROADMAP_SHA, markdown: 'P28-G9' },
  { sha: HOTFIX_REVIEWED_ROADMAP_SHA, markdown: '' },
]) assert.throws(() => verifyReviewedProductQueue(patch),
  'changed or forged trusted-base product queue must not be eligible');
const files = Object.entries(HOTFIX_BLOBS).map(([path, sha]) => ({ path, sha, mode: '100644', type: 'blob', status: 'modified' }));
const good = { prNumber: HOTFIX_PR, repo: HOTFIX_REPO, branch: HOTFIX_BRANCH, baseSha, headSha, files };
assert.equal(verifyPinnedHotfixIdentity(good).id, 'P28-F6');
assert(HOTFIX_TASK.acceptance.some(x => x.includes('genuine post-resume touch FIRE')));
assert(HOTFIX_TASK.proofs.some(x => x.kind === 'review' && x.required));
const bad = patch => assert.throws(() => verifyPinnedHotfixIdentity({ ...good, ...patch }));
bad({ prNumber: 448 });
bad({ repo: 'attacker/ironshade-vector' });
bad({ state: 'closed' });
bad({ branch: 'unreviewed' });
bad({ baseSha: headSha });
bad({ headSha: 'short' });
bad({ files: [] });
bad({ files: files.slice(1) });
bad({ files: [...files, files[0]] });
bad({ files: files.map((f, i) => i ? f : { ...f, sha: 'f'.repeat(40) }) });
bad({ files: files.map((f, i) => i ? f : { ...f, mode: '100755' }) });
bad({ files: files.map((f, i) => i ? f : { ...f, type: 'commit' }) });
bad({ files: files.map((f, i) => i ? f : { ...f, status: 'renamed' }) });
bad({ files: files.map((f, i) => i ? f : { ...f, path: 'agent/tools/select-review-task.mjs' }) });
const pull = { number: HOTFIX_PR, state: 'open', head: { sha: headSha, ref: HOTFIX_BRANCH, repo: { full_name: HOTFIX_REPO } }, base: { sha: baseSha, ref: 'main', repo: { full_name: HOTFIX_REPO } } };
const mapped = files.map(f => ({ filename: f.path, sha: f.sha, status: f.status }));
const unrelated = { path: 'docs/content-roadmap.md', mode: '100644', type: 'blob', sha: HOTFIX_REVIEWED_ROADMAP_SHA };
const headTree = { truncated: false, tree: [...files.map(f => ({ path: f.path, mode: f.mode, type: f.type, sha: f.sha })), unrelated] };
const baseTree = { truncated: false, tree: headTree.tree.map(e => e.path === unrelated.path ? e : { ...e, sha: baseSha }) };
const comparison = { base_commit: { sha: baseSha }, merge_base_commit: { sha: baseSha }, status: 'ahead', behind_by: 0, ahead_by: 1 };
assert.equal(verifyPinnedHotfixPull({ pull, files: mapped, candidateSha: headSha, baseSha, headTree, baseTree, comparison, roadmapText }).id, 'P28-F6');
for (const patch of [
  { pull: { ...pull, number: 445 } },
  { pull: { ...pull, base: { ...pull.base, repo: { full_name: 'attacker/destination' } } } },
  { pull: { ...pull, base: { ...pull.base, repo: null } } },
  { roadmapText: roadmapText.replace('- [ ] **P28-G9', '- [x] **P28-G9') },
  { roadmapText: 'fake roadmap with P28-G9' },
  { baseTree: { ...baseTree, tree: baseTree.tree.map(x =>
    x.path === 'docs/content-roadmap.md' ? { ...x, sha: 'd'.repeat(40) } : x) } },
  { baseTree: { ...baseTree, tree: baseTree.tree.filter(x =>
    x.path !== 'docs/content-roadmap.md') } },
  { pull: { ...pull, base: { ...pull.base, sha: headSha } } },
  { pull: { ...pull, head: { ...pull.head, sha: baseSha } } },
  { pull: { ...pull, head: { ...pull.head, ref: 'fix/unreviewed' } } },
  { files: mapped.map((f, i) => i ? f : { ...f, sha: baseSha }) },
  { files: [...mapped, mapped[0]] },
  { headTree: { ...headTree, truncated: true } },
  { baseTree: { ...baseTree, truncated: true } },
  { comparison: { ...comparison, merge_base_commit: { sha: 'd'.repeat(40) }, status: 'diverged', behind_by: 1 } },
  { comparison: { ...comparison, base_commit: { sha: 'd'.repeat(40) } } },
  { headTree: { ...headTree, tree: headTree.tree.map(e => e.path === unrelated.path ? { ...e, sha: 'd'.repeat(40) } : e) } },
  { baseTree: { ...baseTree, tree: [...baseTree.tree, { path: 'hidden.txt', type: 'blob', mode: '100644', sha: baseSha }] } },
  { headTree: { ...headTree, tree: [...headTree.tree, unrelated] } },
  { baseTree: { ...baseTree, tree: baseTree.tree.map((e,i) => i ? e : { ...e, mode: '120000' }) } },
  { headTree: { ...headTree, tree: headTree.tree.map((entry, i) => i ? entry : { ...entry, mode: '100755' }) } },
  { headTree: { ...headTree, tree: headTree.tree.slice(1) } },
  { headTree: { ...headTree, tree: headTree.tree.map(x =>
    x.path === 'docs/content-roadmap.md' ? { ...x, sha: 'e'.repeat(40) } : x) } },
]) assert.throws(() => verifyPinnedHotfixPull({ pull, files: mapped, candidateSha: headSha, baseSha, headTree, baseTree, comparison, roadmapText, ...patch }));
assert.equal(maybePinnedHotfixReview({ baseRef: baseSha, headRef: headSha, eventPath: undefined }), null);
console.log('AO19_P28F6_ONE_PR_OBJECT_PIN_REGRESSIONS_PASS');
