// Refuses to deploy a commit that did not reach main through a merged pull request.
// The ruleset on main already refuses direct pushes; this is the second layer, in case the
// ruleset is ever turned off: a commit that skipped the PR and its checks never becomes a deployment.
//
// Passes only when the commit being deployed is the merge of a pull request into main whose
// "Checks" job (ci.yml) succeeded on its final commit. No approval is required.

const { GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_SHA } = process.env;

async function github(path) {
  const response = await fetch(`https://api.github.com/repos/${GITHUB_REPOSITORY}${path}`, {
    headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
  });
  if (!response.ok) throw new Error(`GitHub API ${path}: ${response.status}`);
  return response.json();
}

function refuse(reason) {
  console.log(`::error title=Deploy refused::${reason}`);
  process.exit(1);
}

const isThisMerge = (pull) => pull.merged_at && pull.base.ref === 'main' && pull.merge_commit_sha === GITHUB_SHA;

// GitHub links a merge commit to its PR a few seconds to minutes after the merge, and this
// workflow starts right away. So the lookup waits and retries, and also scans the most
// recently updated PRs into main, which list the merge commit as soon as the merge happens.
async function findMergedPr() {
  const delays = [0, 10, 20, 30, 60, 90]; // seconds, about 3.5 minutes in total
  for (const [attempt, delay] of delays.entries()) {
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay * 1000));
    const byCommit = (await github(`/commits/${GITHUB_SHA}/pulls`)).find(isThisMerge);
    if (byCommit) return byCommit;
    const recent = (await github('/pulls?state=closed&base=main&sort=updated&direction=desc&per_page=50')).find(isThisMerge);
    if (recent) return recent;
    console.log(`Attempt ${attempt + 1}: no merged PR found for ${GITHUB_SHA.slice(0, 7)} yet.`);
  }
  return undefined;
}

const pr = await findMergedPr();
if (!pr) refuse(`Commit ${GITHUB_SHA.slice(0, 7)} did not come from a merged pull request. Changes reach main only through a PR.`);

const { check_runs: checks } = await github(`/commits/${pr.head.sha}/check-runs?check_name=Checks&per_page=100`);
if (!checks.some((run) => run.conclusion === 'success')) refuse(`The checks (typecheck, lint, tests, build) did not pass on the final commit of PR #${pr.number}.`);

console.log(`PR #${pr.number} by ${pr.user.login}, checks passed.`);
