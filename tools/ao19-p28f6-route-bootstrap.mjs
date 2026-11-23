#!/usr/bin/env node
// AO-19 one-use Git-object-pinned trusted-main bootstrap. Never run candidate
// code with a write-capable token. Privileged execution requires fresh owner
// authorization on reviewed and merged AO-19 preparation PR #450.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
// Never statically import an untrusted candidate module in a write-token process.
// Inspect exact blob identities with only Node builtins BEFORE dynamic import.

const OWNER = 'papa4568', REPO = OWNER + '/ironshade-vector', PR = 450;
const BRANCH = 'security/ao19-p28f6-review-route';
const NEW = Object.freeze({
  'agent/tools/candidate-evidence.mjs': 'bf0d48a922dbe482c93732c262e38a32bc831711',
  'agent/tools/p28f6-hotfix-review-contract.mjs': '55a5f8f81b8debe630f418902e86a15f6d3097df',
  'agent/tools/select-review-task.mjs': 'f4c6f1515a307f901b02fffa3d36dd94418dd39c',
  'agent/tools/trusted-independent-review-v3.mjs': '71533bcb321a6de6b0e90fa5c150c905c1511c9a',
});
const SHA = /^[0-9a-f]{40}$/;
const PATCH_PATH = 'tools/ao19-p28f6-route-patches.mjs';
const PATCH_SHA = 'dc1a8c338ab95aa3e6711270ec8568088198d6b6';
const CONTRACT_PATH = 'tools/ao19-p28f6-contract.staged.mjs';
const CONTRACT_SHA = '55a5f8f81b8debe630f418902e86a15f6d3097df';
const BASE_BLOBS = Object.freeze({
  'agent/tools/select-review-task.mjs': '71f5eccdf3a6b9d0ac8cbdb23c62ae202b306cdf',
  'agent/tools/candidate-evidence.mjs': '509de6365c1c72eb4e897177758091d9d24ff58a',
  'agent/tools/trusted-independent-review-v3.mjs': '6feebc5d36e49b6e7f0e8bcadc0980ccbc7d08f6',
});
const ok = (x, reason) => assert(x, reason);
const REVIEWED_GRAPH_SHA = '1bc2bc48d4181b6a8d2f81a14cf978490b2a1450';
const REVIEWED_ROADMAP_SHA = '108864347670b6e48770d164ce532bd66ee897d9';
const PROMOTION_COMMENT_MAX_AGE_MS = 30 * 60 * 1000;
function gitBlobSha(input) {
  const value = Buffer.isBuffer(input) ? input : Buffer.from(input, 'utf8');
  return createHash('sha1').update('blob ' + value.length + '\0').update(value).digest('hex');
}
export function validateStagedModulePin(path = PATCH_PATH, expected = PATCH_SHA) {
  const bytes = readFileSync(path);
  ok(gitBlobSha(bytes) === expected, 'untrusted patch module must pass Git object identity before import');
  return true;
}

function ownerEvent(event) {
  ok(event?.action === 'created' && event.repository?.full_name === REPO, 'wrong owner event');
  ok(event.issue?.number === PR && event.issue?.pull_request, 'owner command not on AO-19 PR');
  ok(event.sender?.login === OWNER && event.comment?.user?.login === OWNER &&
    event.comment?.author_association === 'OWNER', 'only repository owner may authorize promotion');
  const match = event.comment?.body?.match(/^\/ao19-promote-p28f6-review 450 ([0-9a-f]{40})$/);
  ok(match, 'exact owner comment must bind reviewed PR SHA');
  return match[1];
}
// An old issue_comment created event is never sufficient authority: queued
// executions and workflow reruns must re-read the ORIGINAL comment live.
// GitHub's immutable created event, current issue comment and live clock must
// agree. Deleted, edited, replayed, future-dated and stale commands fail closed.
export function verifyLiveOwnerPromotionComment({ event, live, now }) {
  const candidate = ownerEvent(event);
  const source = event.comment;
  ok(Number.isSafeInteger(source?.id) && source.id > 0,
    'promotion event lacks immutable GitHub comment id');
  const created = Date.parse(source.created_at);
  ok(Number.isFinite(now) && Number.isFinite(created) && created <= now &&
    now - created <= PROMOTION_COMMENT_MAX_AGE_MS,
  'promotion command is stale, future-dated or missing timestamp');
  ok(live?.id === source.id && live.user?.login === OWNER &&
    live.author_association === 'OWNER' &&
    live.issue_url === 'https://api.github.com/repos/' + REPO + '/issues/' + PR &&
    live.body === source.body && live.created_at === source.created_at &&
    live.updated_at === source.updated_at &&
    live.updated_at === live.created_at,
  'promotion comment was deleted, edited or is no longer the exact live owner command');
  return candidate;
}
// Current main must contain the actual reviewed PR merge, not merely a PR
// whose API flag says "merged". Freeze the AO closeout graph and product queue
// to their reviewed Git blob identities; any drift requires a new review.
export function verifyCurrentMainCloseout({ pull, mainSha, comparison, graphBytes, roadmapBytes }) {
  const merged = pull?.merge_commit_sha;
  ok(SHA.test(mainSha ?? '') && SHA.test(merged ?? ''),
    'missing valid merge/main commit');
  ok(comparison?.base_commit?.sha === merged &&
    comparison?.head_commit?.sha === mainSha &&
    comparison?.merge_base_commit?.sha === merged &&
    ['ahead', 'identical'].includes(comparison.status) &&
    comparison.behind_by === 0,
  'reviewed AO-19 merge is not retained as ancestor of current main');
  ok(gitBlobSha(graphBytes) === REVIEWED_GRAPH_SHA,
    'current main AO-19 task graph drifted from reviewed closeout');
  ok(gitBlobSha(roadmapBytes) === REVIEWED_ROADMAP_SHA,
    'current main product roadmap drifted from reviewed queue order');
  const graph = JSON.parse(Buffer.isBuffer(graphBytes) ? graphBytes.toString('utf8') : graphBytes);
  ok(graph.authority?.authoritativeForPatterns?.includes('AO-*') &&
    graph.authority?.fallbackQueue === 'docs/content-roadmap.md',
  'authoritative AO/product queue boundary changed');
  const aoTasks = graph.tasks?.filter(task => /^AO-/.test(task.id)) ?? [];
  ok(aoTasks.length > 0 && aoTasks.some(task => task.id === 'AO-19') &&
    aoTasks.every(task => task.status === 'verified'),
  'AO-19 closeout is not verified or an AO task would shadow P28-F6 selection');
  return true;
}
function job(jobs, name) {
  const matches = jobs.filter(x => x.name === name);
  assert.equal(matches.length, 1, 'missing or ambiguous CI job: ' + name);
  ok(matches[0].status === 'completed' && matches[0].conclusion === 'success',
    'required CI job not successful: ' + name);
  return matches[0];
}
function technicalProof(jobs) {
  for (const name of [
    'Candidate Build and Full Verification',
    'Independent Review Context',
    'Android PR / Android PR APK',
    'Android PR / Android PR API 35 Smoke',
    'Android PR / Android PR API 36 Large Screen',
    'Android PR / Android PR Verification',
  ]) job(jobs, name);
  // No silent browser matrix omission. AO-19 has an explicit two-platform
  // browser acceptance contract regardless of scope selection.
  for (const name of ['Browser E2E / browser-e2e (desktop)',
    'Browser E2E / browser-e2e (mobile-landscape)']) job(jobs, name);
  const final = job(jobs, 'PR Candidate Verification');
  for (const name of ['Require exact candidate technical gates',
    'Require actual exact-SHA independent-review pass']) {
    ok(final.steps?.some(s => s.name === name && s.conclusion === 'success'),
      'required final gate not successful: ' + name);
  }
}
async function proposedSources() {
  // Execute NO code from the patcher until this exact read-only, Node-builtin
  // object-identity check succeeds. The Git checkout comes from trusted main.
  validateStagedModulePin();
  const contract = readFileSync(CONTRACT_PATH);
  ok(gitBlobSha(contract) === CONTRACT_SHA, 'trusted contract source drift');
  const { prepareProtectedHotfixReviewSources, REVIEWED_OLD_BLOBS } =
    await import('./ao19-p28f6-route-patches.mjs');
  assert.deepEqual(REVIEWED_OLD_BLOBS, BASE_BLOBS, 'imported protected base pin list differs');
  const current = Object.fromEntries(Object.keys(BASE_BLOBS)
    .map(p => [p, readFileSync(p, 'utf8')]));
  const outputs = prepareProtectedHotfixReviewSources(current, contract.toString('utf8'));
  assert.deepEqual(outputs.map(x => x.path).sort(), Object.keys(NEW).sort(),
    'unreviewed protected source path');
  for (const output of outputs) assert.equal(output.sha, NEW[output.path],
    'unreviewed protected source Git blob: ' + output.path);
  return outputs;
}
async function github(path, token, method = 'GET', body = undefined, asText = false) {
  ok(typeof token === 'string' && token.length, 'trusted token absent');
  const response = await fetch('https://api.github.com/repos/' + REPO + path, {
    method, headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const raw = await response.text();
  ok(response.ok, method + ' ' + path + ' HTTP ' + response.status + ': ' + raw.slice(0, 500));
  return asText ? raw : (raw ? JSON.parse(raw) : {});
}
function exactRun(list, sha, label) {
  const runs = (list.workflow_runs ?? []).filter(x => x.event === 'pull_request' &&
    x.head_sha === sha && (x.pull_requests ?? []).some(p => p.number === PR));
  assert.equal(runs.length, 1, label + ' exact-head CI source missing/ambiguous');
  ok(runs[0].status === 'completed' && runs[0].conclusion === 'success',
    label + ' not successful');
  return runs[0];
}
// Trusted EV-9 originates from pull_request_target. A workflow-run success
// alone is not source observation: authenticate the *actual* verifier job and
// the exact candidate/trusted-base success marker in that job's log. Do not
// depend on a head_sha API filter or a nonempty pull_requests array: both
// representations vary across pull_request_target runs.
const EV9_WORKFLOW_ID = 382383641;
const EV9_WORKFLOW_PATH = '.github/workflows/ev9-trusted-pr-candidate-observer.yml';
const EV9_TRUSTED_BASE_SHA = '42c313f1220afa72e0f80509778fad115a9d79a7';
function ev9SuccessMarker(candidateSha) {
  ok(SHA.test(candidateSha ?? ''), 'EV-9 candidate SHA is invalid');
  return 'EV9_TRUSTED_V11_VERIFY_PASS mode=ev18-hardened-steady candidate=' +
    candidateSha + ' trustedBase=' + EV9_TRUSTED_BASE_SHA;
}
export function verifyActualTrustedEv9Observation({ run, jobs, logs, candidateSha }) {
  ok(run?.workflow_id === EV9_WORKFLOW_ID &&
    run.path === EV9_WORKFLOW_PATH && run.event === 'pull_request_target' &&
    run.status === 'completed' && run.conclusion === 'success' &&
    [candidateSha, EV9_TRUSTED_BASE_SHA].includes(run.head_sha) &&
    run.actor?.login === OWNER,
  'EV-9 source run is not a successful trusted-base pull_request_target observer');
  if (Array.isArray(run.pull_requests) && run.pull_requests.length) {
    ok(run.pull_requests.some(p => p.number === PR &&
      (!p.head?.sha || p.head.sha === candidateSha) &&
      (!p.base?.sha || p.base.sha === EV9_TRUSTED_BASE_SHA)),
    'EV-9 source run is associated with a different PR/base/candidate');
  }
  ok(Array.isArray(jobs) && jobs.length === 1 &&
    jobs[0].name === 'verify-pr-candidate' &&
    jobs[0].status === 'completed' && jobs[0].conclusion === 'success' &&
    jobs[0].steps?.some(step =>
      step.name === 'Verify trusted exact-head observation' &&
      step.status === 'completed' && step.conclusion === 'success'),
  'EV-9 actual verify-pr-candidate job and verification step must pass');
  const marker = ev9SuccessMarker(candidateSha);
  ok(typeof logs === 'string' &&
    logs.split('\n').filter(line => line.includes(marker)).length === 1,
  'EV-9 job log is missing or duplicates exact candidate/trusted-base verification marker');
  return true;
}
async function requireActualTrustedEv9Observation(token, candidateSha) {
  const listing = await github(
    '/actions/workflows/ev9-trusted-pr-candidate-observer.yml/runs?event=pull_request_target&per_page=100', token);
  ok(Array.isArray(listing.workflow_runs), 'trusted-base EV-9 run listing unavailable');
  const candidates = listing.workflow_runs.filter(run =>
    run.path === EV9_WORKFLOW_PATH && run.workflow_id === EV9_WORKFLOW_ID &&
    run.event === 'pull_request_target' &&
    run.status === 'completed' && run.conclusion === 'success' &&
    [candidateSha, EV9_TRUSTED_BASE_SHA].includes(run.head_sha) &&
    (!Array.isArray(run.pull_requests) || run.pull_requests.length === 0 ||
      run.pull_requests.some(p => p.number === PR)));
  // A missing API association never grants permission. The exact full-SHA
  // marker from a successful, trusted-source verifier job is mandatory.
  const verified = [];
  for (const run of candidates) {
    const page = await github('/actions/runs/' + run.id + '/jobs?per_page=100', token);
    ok(page.total_count === page.jobs?.length, 'EV-9 observer job listing truncated');
    const actual = page.jobs.filter(job => job.name === 'verify-pr-candidate');
    if (actual.length !== 1 || actual[0].conclusion !== 'success') continue;
    const logs = await github('/actions/jobs/' + actual[0].id + '/logs', token,
      'GET', undefined, true);
    if (!logs.includes(ev9SuccessMarker(candidateSha))) continue;
    verifyActualTrustedEv9Observation({
      run, jobs: actual, logs, candidateSha,
    });
    verified.push({ runId: run.id, jobId: actual[0].id, candidateSha, trustedBaseSha: EV9_TRUSTED_BASE_SHA, marker: ev9SuccessMarker(candidateSha) });
  }
  ok(verified.length === 1,
    'expected exactly one authenticated successful trusted-base EV-9 job for PR #450 and candidate ' +
    candidateSha + ', observed=' + verified.length);
  return verified[0];
}

// Read-only evidence delivery for the existing v4 reviewer, whose supplemental
// collector includes PR-run artifacts but not pull_request_target job logs.
// No permission to promote, publish reviews, or mutate Git is used here.
// Promotion independently repeats authentication; this receipt is not authority.
async function observeForReview() {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf8'));
  const candidate = event.pull_request?.head?.sha;
  ok(process.env.GITHUB_EVENT_NAME === 'pull_request' && event.number === PR &&
    event.pull_request?.number === PR && event.repository?.full_name === REPO &&
    event.pull_request?.base?.sha === EV9_TRUSTED_BASE_SHA &&
    event.pull_request?.head?.repo?.full_name === REPO &&
    event.pull_request?.head?.ref === BRANCH && SHA.test(candidate ?? ''),
  'read-only EV-9 evidence requires exact AO-19 PR event');
  let result;
  for (let attempt = 0; attempt < 12; attempt++) {
    try {
      result = await requireActualTrustedEv9Observation(process.env.GITHUB_TOKEN, candidate);
      break;
    } catch (error) {
      if (!String(error.message).includes('observed=0') || attempt === 11) throw error;
      await new Promise(resolve => setTimeout(resolve, 10000));
    }
  }
  ok(Number.isSafeInteger(result?.runId) && Number.isSafeInteger(result?.jobId), 'invalid EV-9 source identities');
  writeFileSync('ao19-ev9-observation.json', JSON.stringify(result, null, 2) + '\n');
  appendFileSync(process.env.GITHUB_OUTPUT, 'run_id=' + result.runId + '\njob_id=' + result.jobId + '\n');
  console.log(result.marker + ' run=' + result.runId + ' job=' + result.jobId);
}
function reviewerSourceProvenance({ run, jobs, logs, comment, verdict, sha }) {
  ok(run.workflow_id === 380851235 &&
    run.path === '.github/workflows/ao6-trusted-independent-review.yml' &&
    run.event === 'issue_comment' && run.conclusion === 'success' &&
    run.status === 'completed' && run.actor?.login === OWNER &&
    run.triggering_actor?.login === OWNER &&
    run.head_sha === verdict.trustedWorkflowSha,
  'trusted review source workflow/actor identity mismatch');
  ok(Array.isArray(jobs) && jobs.length === 1 &&
    jobs[0].name === 'trusted-review' && jobs[0].status === 'completed' &&
    jobs[0].conclusion === 'success', 'trusted review job provenance ambiguous');
  const requestMarker = 'AO6_TRUSTED_REVIEW_REQUEST_RESOLVED pr=450 candidate=' +
    sha + ' task=AO-19';
  const publishedMarker = 'TRUSTED_INDEPENDENT_REVIEW_PASS candidate=' +
    sha + ' comment=' + comment.id;
  ok(typeof logs === 'string', 'trusted reviewer job logs absent');
  const first = logs.indexOf(requestMarker), last = logs.indexOf(publishedMarker);
  ok(first >= 0 && last > first &&
    logs.indexOf(requestMarker, first + 1) < 0 &&
    logs.indexOf(publishedMarker, last + 1) < 0,
  'exact review request and bot comment were not published by the cited trusted job');
  const created = Date.parse(comment.created_at), runCreated = Date.parse(run.created_at);
  ok(Number.isFinite(created) && Number.isFinite(runCreated) && created >= runCreated,
    'trusted comment predates its cited review source run');
}

async function independentProof(token, sha) {
  const comments = await github('/issues/' + PR + '/comments?per_page=100', token);
  ok(comments.length < 100, 'truncated trusted reviewer comments');
  const found = [];
  for (const comment of comments) {
    if (comment.user?.login !== 'github-actions[bot]' ||
      !comment.body?.includes('<!-- ironshade-independent-review:trusted-main-actions:v1 -->')) continue;
    const start = comment.body.indexOf('{', comment.body.indexOf('json'));
    const end = comment.body.lastIndexOf('}');
    ok(start > 0 && end > start, 'malformed trusted review JSON envelope');
    const value = JSON.parse(comment.body.slice(start, end + 1));
    if (value.taskId === 'AO-19' && value.candidateSha === sha) found.push({ comment, value });
  }
  ok(found.length, 'trusted AO-19 exact-SHA reviewer verdict absent');
  found.sort((x, y) => x.comment.id - y.comment.id);
  const latest = found.at(-1);
  const verdict = latest.value;
  ok(verdict.verdict === 'pass' &&
    verdict.reviewerKind === 'trusted-main-copilot-actions' &&
    verdict.sourceWorkflow === 'AO-6 Trusted Independent Review' &&
    verdict.acceptanceChecks?.every(x => x.status === 'satisfied') &&
    verdict.proofChecks?.every(x => x.status === 'credible') &&
    !verdict.findings?.some(x => ['blocking', 'major'].includes(x.severity)),
  'latest independent security review was not a full PASS');
  const run = await github('/actions/runs/' + verdict.sourceRunId, token);
  const jobPage = await github('/actions/runs/' + run.id + '/jobs?per_page=100', token);
  ok(jobPage.total_count === jobPage.jobs?.length, 'trusted review jobs truncated');
  const trustedJob = jobPage.jobs?.filter(x => x.name === 'trusted-review') ?? [];
  ok(trustedJob.length === 1, 'trusted review job not found uniquely');
  const logs = await github('/actions/jobs/' + trustedJob[0].id + '/logs', token, 'GET', undefined, true);
  reviewerSourceProvenance({ run, jobs: trustedJob, logs, comment: latest.comment, verdict, sha });
  return latest.comment;
}

export function verifyOwnerMergeAuthorization({ comments, sha, pull, trustedReview }) {
  ok(pull?.merged === true && pull?.state === 'closed' &&
    typeof pull.merged_at === 'string', 'not a completed merged PR');
  ok(Array.isArray(comments) && comments.length < 100,
    'owner authorization history truncated');
  const reviewTime = Date.parse(trustedReview?.created_at);
  const mergeTime = Date.parse(pull.merged_at);
  ok(Number.isFinite(reviewTime) && Number.isFinite(mergeTime) && mergeTime > reviewTime,
    'merge must occur after successful independent security review');
  const approved = comments.filter(item => item.user?.login === OWNER &&
    item.author_association === 'OWNER' &&
    item.body?.trim() === '/ao19-authorize-merge 450 ' + sha &&
    item.created_at === item.updated_at &&
    Date.parse(item.created_at) > reviewTime &&
    Date.parse(item.created_at) < mergeTime);
  ok(approved.length === 1,
    'missing distinct owner-authored exact-SHA merge approval between review and merge');
  return approved[0].id;
}
async function promote() {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf8'));
  const candidate = ownerEvent(event), token = process.env.GITHUB_TOKEN;
  const verifyFreshOwnerCommand = async () => verifyLiveOwnerPromotionComment({
    event, live: await github('/issues/comments/' + event.comment.id, token),
    now: Date.now(),
  });
  // Query the current authenticated GitHub comment, not just event JSON.
  await verifyFreshOwnerCommand();
  const checkoutSha = process.env.GITHUB_SHA;
  ok(SHA.test(checkoutSha ?? '') &&
    execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() === checkoutSha,
  'bootstrap did not check out trusted main');
  const main = await github('/git/ref/heads/main', token);
  ok(main.object?.sha === checkoutSha, 'main moved since owner authorization');
  const pr = await github('/pulls/' + PR, token);
  ok(pr.state === 'closed' && pr.merged === true && pr.head?.sha === candidate &&
    pr.head?.ref === BRANCH && pr.head?.repo?.full_name === REPO &&
    pr.base?.ref === 'main', 'reviewed AO-19 candidate is not merged unchanged');
  ok(Date.parse(event.comment.created_at) > Date.parse(pr.merged_at),
    'fresh promotion command must be created after reviewed PR was merged');
  const comparison = await github('/compare/' + pr.merge_commit_sha + '...' + checkoutSha, token);
  verifyCurrentMainCloseout({
    pull: pr, mainSha: checkoutSha, comparison,
    graphBytes: readFileSync('agent/task-graph.json'),
    roadmapBytes: readFileSync('docs/content-roadmap.md'),
  });
  const runs = await github('/actions/workflows/pr-candidate.yml/runs?event=pull_request&head_sha=' + candidate + '&per_page=100', token);
  const ci = exactRun(runs, candidate, 'PR Candidate');
  const jobs = await github('/actions/runs/' + ci.id + '/jobs?per_page=100', token);
  ok(jobs.total_count === jobs.jobs?.length, 'CI jobs response truncated');
  technicalProof(jobs.jobs);
  const ao = await github('/actions/workflows/agent-orchestration.yml/runs?event=pull_request&head_sha=' + candidate + '&per_page=100', token);
  exactRun(ao, candidate, 'Agent Orchestration');
  const trustedEv9 = await requireActualTrustedEv9Observation(token, candidate);
  console.log('AO19_TRUSTED_EV9_VERIFIER_PROVENANCE_PASS run=' +
    trustedEv9.runId + ' candidate=' + candidate);
  const reviewedComment = await independentProof(token, candidate);
  const comments = await github('/issues/' + PR + '/comments?per_page=100', token);
  verifyOwnerMergeAuthorization({ comments, sha: candidate, pull: pr,
    trustedReview: reviewedComment });
  const sources = await proposedSources();
  const oldCommit = await github('/git/commits/' + checkoutSha, token);
  const entries = [];
  for (const source of sources) {
    const blob = await github('/git/blobs', token, 'POST',
      { content: source.content, encoding: 'utf-8' });
    ok(blob.sha === source.sha, 'protected Git object digest mismatch: ' + source.path);
    entries.push({ path: source.path, mode: '100644', type: 'blob', sha: source.sha });
  }
  // GitHub Actions token cannot update workflows. Delete the trusted
  // executable helper atomically, leaving the owner-comment workflow inert.
  entries.push({ path: 'tools/ao19-p28f6-route-bootstrap.mjs', mode: '100644',
    type: 'blob', sha: null });
  const tree = await github('/git/trees', token, 'POST',
    { base_tree: oldCommit.tree.sha, tree: entries });
  const commit = await github('/git/commits', token, 'POST', {
    message: 'AO-19 trusted one-shot P28-F6 review route\n\nReviewed: ' +
      candidate + '; exact CI: ' + ci.id + '; helper retired atomically.',
    tree: tree.sha, parents: [checkoutSha],
  });
  // Last privileged action must still be bound to a live, unedited and
  // unexpired comment and the same main head; no stale queued replay.
  await verifyFreshOwnerCommand();
  const finalMain = await github('/git/ref/heads/main', token);
  ok(finalMain.object?.sha === checkoutSha,
    'trusted main changed during promotion preparation');
  const pushed = await github('/git/refs/heads/main', token, 'PATCH',
    { sha: commit.sha, force: false });
  ok(pushed.object?.sha === commit.sha, 'protected main promotion ref update failed');
  console.log('AO19_ONE_SHOT_OWNER_PROMOTION_PASS main=' + commit.sha +
    ' reviewed=' + candidate);
}
async function selfTest() {
  const sha = 'a'.repeat(40);
  const event = {
    action: 'created', repository: { full_name: REPO },
    issue: { number: PR, pull_request: {} }, sender: { login: OWNER },
    comment: { author_association: 'OWNER', user: { login: OWNER },
      body: '/ao19-promote-p28f6-review 450 ' + sha },
  };
  assert.equal(ownerEvent(event), sha);
  const ownerStamp = '2026-11-15T20:00:00Z';
  event.comment.id = 900;
  event.comment.created_at = ownerStamp;
  event.comment.updated_at = ownerStamp;
  const live = { ...event.comment,
    issue_url: 'https://api.github.com/repos/' + REPO + '/issues/' + PR };
  const freshTime = Date.parse(ownerStamp) + 10_000;
  const fresh = { event, live, now: freshTime };
  assert.equal(verifyLiveOwnerPromotionComment(fresh), sha);
  for (const [name, patch] of Object.entries({
    deleted: { live: null },
    wrongId: { live: { ...live, id: 901 } },
    wrongIssue: { live: { ...live, issue_url: live.issue_url.replace('/450', '/449') } },
    wrongUser: { live: { ...live, user: { login: 'attacker' } } },
    wrongAssociation: { live: { ...live, author_association: 'COLLABORATOR' } },
    editedBody: { live: { ...live, body: live.body + ' --edited' } },
    editedTime: { live: { ...live, updated_at: '2026-11-15T20:01:00Z' } },
    changedOriginalEvent: { event: { ...event, comment: { ...event.comment, body: event.comment.body + ' --edited' } } },
    eventEditTimestamp: { event: { ...event, comment: { ...event.comment, updated_at: '2026-11-15T20:01:00Z' } } },
    stale: { now: Date.parse(ownerStamp) + PROMOTION_COMMENT_MAX_AGE_MS + 1 },
    future: { now: Date.parse(ownerStamp) - 1 },
    missingId: { event: { ...event, comment: { ...event.comment, id: null } } },
    badTimestamp: { event: { ...event, comment: { ...event.comment, created_at: 'not-a-date' } } },
  })) assert.throws(() => verifyLiveOwnerPromotionComment({ ...fresh, ...patch }), name);
  console.log('AO19_LIVE_OWNER_COMMENT_FRESHNESS_REGRESSIONS_PASS');
  const mainSha = 'd'.repeat(40), mergeSha = 'e'.repeat(40);
  const graphBytes = readFileSync('agent/task-graph.json');
  const roadmapBytes = readFileSync('docs/content-roadmap.md');
  const closeoutArgs = { pull: { merge_commit_sha: mergeSha }, mainSha,
    comparison: { base_commit: { sha: mergeSha }, head_commit: { sha: mainSha },
      merge_base_commit: { sha: mergeSha }, status: 'ahead', behind_by: 0 },
    graphBytes, roadmapBytes };
  assert.equal(verifyCurrentMainCloseout(closeoutArgs), true);
  for (const [name, patch] of Object.entries({
    missingMerge: { pull: {} },
    differentMerge: { pull: { merge_commit_sha: 'f'.repeat(40) } },
    lostAncestry: { comparison: { ...closeoutArgs.comparison,
      merge_base_commit: { sha: 'f'.repeat(40) } } },
    divergedMain: { comparison: { ...closeoutArgs.comparison,
      status: 'diverged', behind_by: 1 } },
    wrongHead: { comparison: { ...closeoutArgs.comparison,
      head_commit: { sha: 'f'.repeat(40) } } },
    graphDrift: { graphBytes: Buffer.concat([graphBytes, Buffer.from(' ')]) },
    roadmapDrift: { roadmapBytes: Buffer.concat([roadmapBytes, Buffer.from(' ')]) },
    activeAo19: { graphBytes: Buffer.from(JSON.stringify({
      ...JSON.parse(graphBytes), tasks: JSON.parse(graphBytes).tasks.map(t =>
        t.id === 'AO-19' ? { ...t, status: 'active' } : t),
    })) },
    activeOtherAo: { graphBytes: Buffer.from(JSON.stringify({
      ...JSON.parse(graphBytes), tasks: JSON.parse(graphBytes).tasks.map(t =>
        t.id === 'AO-16' ? { ...t, status: 'active' } : t),
    })) },
  })) assert.throws(() => verifyCurrentMainCloseout({ ...closeoutArgs, ...patch }), name);
  console.log('AO19_MAIN_MERGE_AND_CLOSEOUT_REGRESSIONS_PASS');
  for (const patch of [
    { action: 'edited' }, { repository: { full_name: 'attacker/repo' } },
    { issue: { number: 449, pull_request: {} } },
    { sender: { login: 'attacker' } },
    { comment: { ...event.comment, author_association: 'MEMBER' } },
    { comment: { ...event.comment, body: event.comment.body + ' --force' } },
  ]) assert.throws(() => ownerEvent({ ...event, ...patch }));
  const names = ['Candidate Build and Full Verification', 'Independent Review Context',
    'Android PR / Android PR APK', 'Android PR / Android PR API 35 Smoke',
    'Android PR / Android PR API 36 Large Screen', 'Android PR / Android PR Verification',
    'Browser E2E / browser-e2e (desktop)', 'Browser E2E / browser-e2e (mobile-landscape)',
    'PR Candidate Verification'];
  const jobs = names.map(name => ({
    name, status: 'completed', conclusion: 'success',
    steps: name === 'PR Candidate Verification' ? [
      { name: 'Require exact candidate technical gates', conclusion: 'success' },
      { name: 'Require actual exact-SHA independent-review pass', conclusion: 'success' },
    ] : [],
  }));
  technicalProof(jobs);
  for (const name of names) assert.throws(() => technicalProof(
    jobs.map(j => j.name === name ? { ...j, conclusion: 'failure' } : j)));
  assert.throws(() => technicalProof([...jobs, jobs[0]]));
  for (const name of ['Browser E2E / browser-e2e (desktop)',
    'Browser E2E / browser-e2e (mobile-landscape)']) {
    assert.throws(() => technicalProof(jobs.filter(j => j.name !== name)),
      /missing or ambiguous CI job/);
  }
  // Source objects cannot be loaded before the bootstrap validates the
  // patch module's exact object identity. Even negative tests check the pin.
  assert.equal(validateStagedModulePin(), true);
  assert.throws(() => validateStagedModulePin(CONTRACT_PATH, PATCH_SHA),
    /before import/);
  assert.equal((await proposedSources()).length, 4);
  const stamp = '2026-11-15T20:00:00Z', reviewSha = 'c'.repeat(40);
  const reviewSource = {
    workflow_id: 380851235,
    path: '.github/workflows/ao6-trusted-independent-review.yml',
    event: 'issue_comment', status: 'completed', conclusion: 'success',
    actor: { login: OWNER }, triggering_actor: { login: OWNER },
    head_sha: reviewSha, created_at: stamp,
  };
  const trustedJob = { name: 'trusted-review', status: 'completed', conclusion: 'success' };
  const reviewComment = { id: 12345, created_at: '2026-11-15T20:05:00Z' };
  const reviewVerdict = { trustedWorkflowSha: reviewSha };
  const markerLogs = 'AO6_TRUSTED_REVIEW_REQUEST_RESOLVED pr=450 candidate=' +
    sha + ' task=AO-19\nTRUSTED_INDEPENDENT_REVIEW_PASS candidate=' +
    sha + ' comment=12345\n';
  const args = { run: reviewSource, jobs: [trustedJob], logs: markerLogs,
    comment: reviewComment, verdict: reviewVerdict, sha };
  reviewerSourceProvenance(args);
  for (const bad of [
    { run: { ...reviewSource, event: 'pull_request' } },
    { run: { ...reviewSource, actor: { login: 'attacker' } } },
    { run: { ...reviewSource, workflow_id: 42 } },
    { run: { ...reviewSource, head_sha: 'd'.repeat(40) } },
    { jobs: [{ ...trustedJob, conclusion: 'failure' }] },
    { jobs: [trustedJob, trustedJob] },
    { logs: markerLogs.replace('comment=12345', 'comment=12') },
    { logs: markerLogs.replace('task=AO-19', 'task=P28-G9') },
    { logs: markerLogs + markerLogs },
    { comment: { ...reviewComment, created_at: '2026-11-15T19:59:00Z' } },
  ]) assert.throws(() => reviewerSourceProvenance({ ...args, ...bad }));

  // The observer workflow's PR self-test never credits source observation.
  // Require the actual pull_request_target verify-pr-candidate job, verified
  // step and exact trusted-base SHA log marker. Test both permissible GitHub
  // head_sha representations, including an absent pull_requests association.
  const ev9Run = {
    workflow_id: EV9_WORKFLOW_ID, path: EV9_WORKFLOW_PATH,
    event: 'pull_request_target', status: 'completed', conclusion: 'success',
    actor: { login: OWNER }, head_sha: sha,
    pull_requests: [{
      number: PR, head: { sha },
      base: { sha: EV9_TRUSTED_BASE_SHA },
    }],
  };
  const ev9Job = {
    name: 'verify-pr-candidate', status: 'completed', conclusion: 'success',
    steps: [{
      name: 'Verify trusted exact-head observation',
      status: 'completed', conclusion: 'success',
    }],
  };
  const ev9Logs = '2026-11-17T03:23:15Z ' + ev9SuccessMarker(sha) + '\n';
  const ev9Args = { run: ev9Run, jobs: [ev9Job], logs: ev9Logs, candidateSha: sha };
  assert.equal(verifyActualTrustedEv9Observation(ev9Args), true);
  assert.equal(verifyActualTrustedEv9Observation({
    ...ev9Args, run: { ...ev9Run, head_sha: EV9_TRUSTED_BASE_SHA, pull_requests: [] },
  }), true, 'trusted-base head_sha and empty pull_requests must work with exact job log');
  for (const patch of [
    { run: { ...ev9Run, workflow_id: 42 } },
    { run: { ...ev9Run, path: '.github/workflows/fake.yml' } },
    { run: { ...ev9Run, event: 'pull_request' } },
    { run: { ...ev9Run, conclusion: 'failure' } },
    { run: { ...ev9Run, head_sha: 'd'.repeat(40) } },
    { run: { ...ev9Run, actor: { login: 'attacker' } } },
    { run: { ...ev9Run, pull_requests: [{ number: 449 }] } },
    { run: { ...ev9Run, pull_requests: [{
      number: PR, head: { sha: 'd'.repeat(40) }, base: { sha: EV9_TRUSTED_BASE_SHA },
    }] } },
    { jobs: [] },
    { jobs: [ev9Job, ev9Job] },
    { jobs: [{ ...ev9Job, name: 'self-test' }] },
    { jobs: [{ ...ev9Job, conclusion: 'skipped' }] },
    { jobs: [{ ...ev9Job, steps: [] }] },
    { jobs: [{ ...ev9Job, steps: [{
      name: 'Verify trusted exact-head observation', status: 'completed', conclusion: 'failure',
    }] }] },
    { logs: ev9Logs.replace('candidate=' + sha, 'candidate=' + 'd'.repeat(40)) },
    { logs: ev9Logs.replace('trustedBase=' + EV9_TRUSTED_BASE_SHA, 'trustedBase=' + 'e'.repeat(40)) },
    { logs: ev9Logs + ev9Logs },
    { logs: '' },
  ]) assert.throws(() => verifyActualTrustedEv9Observation({ ...ev9Args, ...patch }),
    /EV-9/);

  const trialReview = { created_at: '2026-11-15T19:58:00Z' };
  const trialPull = { state: 'closed', merged: true,
    merged_at: '2026-11-15T20:10:00Z' };
  const approved = { id: 200, user: { login: OWNER },
    author_association: 'OWNER', body: '/ao19-authorize-merge 450 ' + sha,
    created_at: '2026-11-15T20:04:00Z',
    updated_at: '2026-11-15T20:04:00Z' };
  const approvalArgs = { comments: [approved], sha, pull: trialPull,
    trustedReview: trialReview };
  assert.equal(verifyOwnerMergeAuthorization(approvalArgs), 200);
  assert.throws(() => verifyOwnerMergeAuthorization({ ...approvalArgs, comments: [] }));
  assert.throws(() => verifyOwnerMergeAuthorization({ ...approvalArgs,
    comments: [{ ...approved, user: { login: 'attacker' } }] }));
  assert.throws(() => verifyOwnerMergeAuthorization({ ...approvalArgs,
    comments: [{ ...approved, author_association: 'MEMBER' }] }));
  assert.throws(() => verifyOwnerMergeAuthorization({ ...approvalArgs,
    comments: [{ ...approved, body: approved.body.replace(sha, 'b'.repeat(40)) }] }));
  assert.throws(() => verifyOwnerMergeAuthorization({ ...approvalArgs,
    comments: [{ ...approved, updated_at: '2026-11-15T20:05:00Z' }] }));
  assert.throws(() => verifyOwnerMergeAuthorization({ ...approvalArgs,
    comments: [{ ...approved, created_at: '2026-11-15T19:55:00Z' }] }));
  assert.throws(() => verifyOwnerMergeAuthorization({ ...approvalArgs,
    comments: [{ ...approved, created_at: '2026-11-15T20:11:00Z' }] }));
  assert.throws(() => verifyOwnerMergeAuthorization({ ...approvalArgs,
    comments: [approved, approved] }));
  assert.throws(() => verifyOwnerMergeAuthorization({ ...approvalArgs,
    pull: { ...trialPull, merged: false } }));
  console.log('AO19_BOOTSTRAP_SECURITY_SELF_TEST_PASS');
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  (async () => {
    if (process.argv[2] === 'self-test') await selfTest();
    else if (process.argv[2] === 'observe-for-review') await observeForReview();
    else if (process.argv[2] === 'promote') await promote();
    else throw new Error('expected self-test, observe-for-review or promote');
  })().catch(e => {
    console.error('AO19_BOOTSTRAP_FAIL ' + e.message);
    process.exitCode = 1;
  });
}
