import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOTFIX_BLOBS, HOTFIX_BRANCH, HOTFIX_REPO, HOTFIX_REVIEWED_ROADMAP_SHA } from '../tools/ao19-p28f6-contract.staged.mjs';
import { selectOrchestrationReviewTask } from '../agent/tools/select-review-task.mjs';
import {
  REVIEWED_OLD_BLOBS, REVIEWED_NEW_CONTRACT_PATH,
  gitBlobSha, prepareProtectedHotfixReviewSources,
} from '../tools/ao19-p28f6-route-patches.mjs';
const old = Object.fromEntries(Object.keys(REVIEWED_OLD_BLOBS).map(path => [path, readFileSync(path, 'utf8')]));
const staged = readFileSync('tools/ao19-p28f6-contract.staged.mjs', 'utf8');
const newFiles = prepareProtectedHotfixReviewSources(old, staged);
assert.equal(newFiles.length, 4);
assert.equal(newFiles.at(-1).path, REVIEWED_NEW_CONTRACT_PATH);
assert.equal(newFiles.at(-1).content, staged, 'staged contract must be copied byte-for-byte, not rewritten');
for (const output of newFiles) {
  assert.equal(output.sha, gitBlobSha(output.content), 'proposed protected source must have deterministic Git blob identity');
  assert(output.content.includes('P28-F6') || output.content.includes('P28F6') ||
    output.content.includes('p28f6-hotfix-review-contract'),
    'protected patch must be scoped to P28-F6');
}
const byPath = Object.fromEntries(newFiles.map(f => [f.path, f.content]));
assert(byPath['agent/tools/select-review-task.mjs'].includes('if (reviewedHotfix) return reviewedHotfix;'));
assert(byPath['agent/tools/candidate-evidence.mjs'].includes('candidatePinnedHotfixTask({ baseRef'));
assert(byPath['agent/tools/trusted-independent-review-v3.mjs'].includes('verifyPinnedHotfixPull({ pull, files, headTree, baseTree, comparison, candidateSha, baseSha, roadmapText })'));
assert(byPath['agent/tools/trusted-independent-review-v3.mjs'].includes("'/git/blobs/' + HOTFIX_REVIEWED_ROADMAP_SHA"));
assert(!byPath['agent/tools/select-review-task.mjs'].includes('P28-G9') ||
  old['agent/tools/select-review-task.mjs'].includes('P28-G9'),
  'new route must not reorder or alter the existing product fallback');
for (const path of Object.keys(REVIEWED_OLD_BLOBS)) {
  assert.throws(() => prepareProtectedHotfixReviewSources({
    ...old, [path]: old[path] + '\n// tampered\n',
  }, staged), /base source drift/);
}
assert.throws(() => prepareProtectedHotfixReviewSources(old, 'not a contract'), /contract source/);
console.log('AO19_TRUSTED_HOTFIX_SOURCE_PATCH_REGRESSIONS_PASS ' + newFiles.map(x => x.path + ':' + x.sha).join(' '));

// Full routing-order regression: after this final AO-19 closeout is merged,
// AO-19 cannot shadow P28-F6. A stray active task would make selection choose
// AO-19 before the proposed hotfix route could execute.
const graph = JSON.parse(readFileSync('agent/task-graph.json', 'utf8'));
const ao19 = graph.tasks.find(t => t.id === 'AO-19');
assert.equal(ao19?.status, 'verified', 'the reviewed AO-19 PR must be a verified closeout candidate');
const mergedGraph = structuredClone(graph);
assert.equal(selectOrchestrationReviewTask(mergedGraph, { baseGraph: mergedGraph }), null,
  'after merge, no active/transitioned AO task may shadow pinned product hotfix routing');
const shadowedGraph = structuredClone(graph);
shadowedGraph.tasks.find(t => t.id === 'AO-19').status = 'active';
assert.equal(selectOrchestrationReviewTask(shadowedGraph, { baseGraph: shadowedGraph })?.task.id, 'AO-19',
  'a regression would re-enable the active-AO-19 review shadow');
const selector = byPath['agent/tools/select-review-task.mjs'];
const orchestrationPosition = selector.indexOf('const orchestration = selectOrchestrationReviewTask(');
const hotfixPosition = selector.indexOf('const reviewedHotfix = maybePinnedHotfixReview(');
const productPosition = selector.indexOf('let product;');
assert(orchestrationPosition >= 0 && orchestrationPosition < hotfixPosition &&
  hotfixPosition < productPosition, 'new selector must evaluate verified AO closeout, then pinned hotfix, then normal product fallback');

// Execute the actual generated selector in a disposable Git worktree, using
// the real reviewed PR #449 file objects (never execute their code). Simulate
// promotion/closeout, rebased hotfix and a diverged or overbroad candidate.
const fixtureRoot = mkdtempSync(join(tmpdir(), 'ao19-selector-'));
const fixture = join(fixtureRoot, 'checkout');
const eventPath = join(fixtureRoot, 'event.json');
const git = (args, cwd = fixture, input) => execFileSync('git', args, {
  cwd, input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
}).trim();
const reviewedHotfix = '064220da79b6841669a69a9b0866f1748105f42c';
let worktreeAdded = false;
try {
  assert.equal(git(['rev-parse', reviewedHotfix + '^{commit}'], process.cwd()), reviewedHotfix);
  git(['worktree', 'add', '--detach', fixture, 'HEAD'], process.cwd());
  worktreeAdded = true;
  for (const output of newFiles) writeFileSync(join(fixture, output.path), output.content);
  git(['add', '--', ...newFiles.map(x => x.path)]);
  git(['-c', 'user.name=AO19 fixture', '-c', 'user.email=ao19@example.invalid', 'commit', '-m', 'Disposable proposed promotion']);
  const base = git(['rev-parse', 'HEAD']);
  assert.equal(git(['rev-parse', base + ':docs/content-roadmap.md']),
    HOTFIX_REVIEWED_ROADMAP_SHA, 'disposable selector base must retain reviewed product queue');
  const paths = Object.keys(HOTFIX_BLOBS);
  for (const [path, sha] of Object.entries(HOTFIX_BLOBS))
    assert.equal(git(['rev-parse', reviewedHotfix + ':' + path]), sha);
  git(['restore', '--source=' + reviewedHotfix, '--staged', '--worktree', '--', ...paths]);
  git(['-c', 'user.name=AO19 fixture', '-c', 'user.email=ao19@example.invalid', 'commit', '-m', 'Disposable pinned P28-F6 rebase']);
  const head = git(['rev-parse', 'HEAD']);
  const select = (baseSha, headSha, number = 449, options = {}) => {
    writeFileSync(eventPath, JSON.stringify({
      action: 'synchronize', number,
      repository: { full_name: options.eventRepo ?? HOTFIX_REPO },
      pull_request: { number, state: 'open', base: { ref: 'main', sha: baseSha,
        repo: { full_name: options.baseRepo ?? HOTFIX_REPO } },
        head: { ref: HOTFIX_BRANCH, sha: headSha, repo: { full_name: HOTFIX_REPO } } } }));
    return JSON.parse(execFileSync(process.execPath, ['agent/tools/select-review-task.mjs', '--json'], {
      cwd: fixture, encoding: 'utf8', env: { ...process.env, GITHUB_EVENT_PATH: eventPath },
      stdio: ['ignore', 'pipe', 'pipe'],
    }));
  };
  assert.deepEqual(select(base, head), {
    taskId: 'P28-F6', source: 'agent/tools/p28f6-hotfix-review-contract.mjs', mode: 'product-hotfix',
  });
  assert.equal(select(base, head, 445).taskId, 'P28-G9');
  assert.throws(() => select(base, head, 449, { eventRepo: 'attacker/destination' }),
    'wrong destination repository event must be rejected');
  assert.throws(() => select(base, head, 449, { baseRepo: 'attacker/destination' }),
    'wrong PR base repository must be rejected');
  const tree = git(['rev-parse', head + '^{tree}']);
  const diverged = git(['-c', 'user.name=AO19 fixture', '-c', 'user.email=ao19@example.invalid',
    'commit-tree', tree, '-p', base + '^'], fixture, 'Disposable non-descendant head\n');
  assert.throws(() => select(base, diverged));
  writeFileSync(join(fixture, 'ao19-unreviewed.txt'), 'unexpected scope\n');
  git(['add', 'ao19-unreviewed.txt']);
  git(['-c', 'user.name=AO19 fixture', '-c', 'user.email=ao19@example.invalid', 'commit', '-m', 'Disposable extra path']);
  assert.throws(() => select(base, git(['rev-parse', 'HEAD'])));
  // A malicious or otherwise changed roadmap ALREADY present on the base
  // must fail even when the candidate only edits the exact five reviewed
  // hotfix objects and base/head otherwise match. Never treat delta-only
  // pinning as an authorization to bypass current product queue.
  git(['switch', '--detach', base]);
  const roadmap = join(fixture, 'docs/content-roadmap.md');
  const baselineRoadmap = readFileSync(roadmap, 'utf8');
  assert(baselineRoadmap.includes('- [ ] **P28-G9'));
  writeFileSync(roadmap, baselineRoadmap.replace('- [ ] **P28-G9', '- [x] **P28-G9'));
  git(['add', 'docs/content-roadmap.md']);
  git(['-c', 'user.name=AO19 fixture', '-c', 'user.email=ao19@example.invalid',
    'commit', '-m', 'Disposable base queue drift before hotfix']);
  const driftedBase = git(['rev-parse', 'HEAD']);
  git(['restore', '--source=' + reviewedHotfix, '--staged', '--worktree', '--', ...paths]);
  git(['-c', 'user.name=AO19 fixture', '-c', 'user.email=ao19@example.invalid',
    'commit', '-m', 'Disposable exact pinned hotfix after base roadmap drift']);
  assert.throws(() => select(driftedBase, git(['rev-parse', 'HEAD'])),
    'hotfix route must fail when trusted base roadmap already changed');
  console.log('AO19_BASE_ROADMAP_AND_DESTINATION_GIT_HISTORY_PASS');
  console.log('AO19_REAL_PROMOTED_SELECTOR_GIT_HISTORY_PASS');
} finally {
  if (worktreeAdded) git(['worktree', 'remove', '--force', fixture], process.cwd());
  rmSync(fixtureRoot, { recursive: true, force: true });
}

const bootstrap = readFileSync('tools/ao19-p28f6-route-bootstrap.mjs', 'utf8');
assert(!bootstrap.includes("from './ao19-p28f6-route-patches.mjs'"),
  'privileged helper must not statically import unchecked patch recipe');
assert(bootstrap.indexOf('validateStagedModulePin();') >= 0 &&
  bootstrap.indexOf('validateStagedModulePin();') < bootstrap.indexOf("await import('./ao19-p28f6-route-patches.mjs')"),
  'actual patch module import must happen strictly after digest verification');
const workflow = readFileSync('.github/workflows/ao19-p28f6-review-route.yml', 'utf8');
assert(workflow.includes(gitBlobSha(bootstrap)), 'trusted workflow must pin the exact owner-helper Git object');
console.log('AO19_SELECTOR_CLOSEOUT_AND_PREIMPORT_SOURCE_PIN_PASS');
