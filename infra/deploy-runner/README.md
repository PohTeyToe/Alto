# Deploy runner

Deploys appOS's main on every push from one warm machine, in seconds: the same deploy as the Deploy workflow
(`.github/workflows/deploy.yml`), without a runner to start, a cold install or a cold build. The workflow stays as the
fallback: it waits up to 45 s for the runner to put its commit live, and deploys it itself only when the runner hasn't.

- `runner.mjs`: the runner (it says how a deploy goes). One deploy at a time, at most one more queued, always of the
  newest main; it installs only when the lockfile or a package.json moved.
- `relay/`: `appos-deploy-hook`, the Worker GitHub's push webhook calls, which hands each delivery to the runner over
  the WebSocket the runner keeps open to it, so the runner needs no public address. It holds no secret; the runner
  checks each delivery's signature. Deployed by hand (`relay/wrangler.jsonc` says how).
- `Dockerfile`, `compose.yaml`: the container. Its volumes: `appos-deploy-runner-data` (the checkout, node_modules,
  pnpm's store) and `appos-deploy-runner-secrets`. Its logs are a folder on the host.
- `install.sh`: on Simon's Mac mini, builds and (re)starts it with its secrets from nomOS's store, and installs the
  launchd job `com.yonom.appos-deploy-runner`, which starts OrbStack and the container at login.

## Secrets (files in `/run/secrets`, root's alone)

| file                    | nomOS secret                         | what                                               |
| ----------------------- | ------------------------------------ | -------------------------------------------------- |
| `deploy_key`            | `APPOS_DEPLOY_RUNNER_DEPLOY_KEY`     | read-only SSH deploy key of assistant-ui/appOS     |
| `webhook_secret`        | `APPOS_DEPLOY_RUNNER_WEBHOOK_SECRET` | the push webhook's secret                          |
| `cloudflare_api_token`  | `APPOS_DEPLOY_CLOUDFLARE_TOKEN`      | deploys appos, appos-cloud and appos-sandbox       |
| `appos_cli_release_key` | `APPOS_CLI_RELEASE_KEY`              | signs the CLI's release                            |

Elsewhere: put the four files in a volume mounted at `/run/secrets` (mode 0600, owner root) and run the image.

## Running it

- State, the running deploy and the last runs: `curl -s localhost:47870`
- Deploy main now (a commit that failed is tried again only this way or by its push): `curl -X POST localhost:47870/kick`
- Each run: `~/.appos-deploy-runner/logs/runs.jsonl` (phase times, push to live), `runner.log` (a line each; a failure
  says `deploy failed`), `runs/<sha>.log` (all its output).
- Restart: `docker restart appos-deploy-runner`. After changing the runner or a secret: `sh infra/deploy-runner/install.sh`.
