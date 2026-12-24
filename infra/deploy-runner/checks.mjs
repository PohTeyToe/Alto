// What a run of the deploy runner says on GitHub: the "Deploy" check of its commit, and of each push it took the place
// of. GitHub shows a commit's newest check alone, so a commit that has its own result never gets another one here.

/** A run that ended with a result of its own: live, failed, or given up for a newer commit. */
const settled = (run) => Boolean(run.ok || run.error || run.superseded);

/**
 * The checks to post for `record` (runner.mjs deploy), asked for by `reasons`: { sha, conclusion, title, summary } each.
 * `recent`: the runs before it; `state`: the commit live now (`deployed`) and the one that failed last (`failed`).
 * `times`: how long the run took, and its phases as a table. A commit left out for a newer one passes, naming that one;
 * when that one failed, it is neutral, as neither is live.
 */
export function checksOf(record, reasons, { recent, state, times: { live, phases } }) {
  const short = (sha) => String(sha).slice(0, 8);
  const checks = [];
  if (record.ok) checks.push({ sha: record.sha, conclusion: "success", title: `Live in ${live}`, summary: `${short(record.sha)} is live on https://alto-os.com.\n\n${phases}` });
  else if (record.superseded) checks.push(instead(record.sha, record.superseded));
  else if (record.error)
    checks.push({ sha: record.sha, conclusion: "failure", title: `Failed at ${Object.keys(record.times).at(-1) ?? "start"}`, summary: `${record.error}\n\nThe runner's log: ~/.alto-deploy-runner/logs/runner/${record.log} on the Mac mini.\n\n${phases}` });
  // The other pushes that asked for this run. A push's event can come after its pre-push deployed it, or failed: such a
  // commit has its check.
  const others = new Set(reasons.map((r) => r.after).filter((sha) => sha && sha !== record.sha && sha !== state.deployed && sha !== state.failed && !recent.some((run) => run.sha === sha && settled(run))));
  for (const sha of others) checks.push(record.error ? { sha, conclusion: "neutral", title: `Not live: ${short(record.sha)}, newer, failed`, summary: `${short(record.sha)} took its place and failed to deploy: its Deploy check says why.` } : instead(sha, record.superseded ?? record.sha));
  return checks;

  function instead(sha, by) {
    return { sha, conclusion: "success", title: `Superseded by ${short(by)}`, summary: `${short(by)}, newer, carries this commit and deploys in its place: its Deploy check has the result.` };
  }
}
