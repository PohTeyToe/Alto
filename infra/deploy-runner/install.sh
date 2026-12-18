#!/bin/sh
# Builds and starts Alto's deploy runner on this Mac (README.md), with its secrets from nomOS's store put in the
# alto-deploy-runner-secrets volume (root's alone in the container), and its launchd job, which starts OrbStack and
# the container at login (Docker's restart policy restarts it if it stops). Run again after changing the runner, or to
# refresh a secret: the container is made anew, its volumes (the warm checkout, node_modules) stay.
#   sh infra/deploy-runner/install.sh
# The Mac's Alto clone (~/code/appos, or ALTO_GIT=<its .git>) is mounted read-only, for pushes from this Mac.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
home="$HOME/.alto-deploy-runner"

# The runner before the Alto rename (appos-deploy-runner): its folder moves here and a link to it stays at the old path,
# its containers and launchd jobs go, and its data and logs volumes are copied into the new ones. The old volumes stay
# as they were, for going back to it.
if [ -d "$HOME/.appos-deploy-runner" ] && [ ! -L "$HOME/.appos-deploy-runner" ] && [ ! -e "$home" ]; then
  mv "$HOME/.appos-deploy-runner" "$home"
  ln -s "$home" "$HOME/.appos-deploy-runner"
fi
for job in appos-deploy-runner appos-deploy-watch; do
  launchctl bootout "gui/$(id -u)/com.yonom.$job" 2>/dev/null || true
  rm -f "$HOME/Library/LaunchAgents/com.yonom.$job.plist"
done
mkdir -p "$home/logs/runner"
orbctl start >/dev/null 2>&1 || true
docker compose -f "$here/compose.yaml" build -q
docker rm -f appos-deploy-runner appos-deploy-logs >/dev/null 2>&1 || true
for v in data logs; do
  if docker volume inspect "appos-deploy-runner-$v" >/dev/null 2>&1 && ! docker volume inspect "alto-deploy-runner-$v" >/dev/null 2>&1; then
    docker volume create "alto-deploy-runner-$v" >/dev/null
    docker run --rm --entrypoint sh -v "appos-deploy-runner-$v:/from:ro" -v "alto-deploy-runner-$v:/to" alto-deploy-runner -c "cp -a /from/. /to/"
    echo "volume alto-deploy-runner-$v: copied from appos-deploy-runner-$v"
  fi
done
docker volume create alto-deploy-runner-secrets >/dev/null

# <nomOS secret> <file in /run/secrets> [<its name before the Alto rename>]; one that isn't in the store yet is skipped
# (the runner says what it lacks).
put() {
  if { value=$(nomos secret get "$1" --reveal 2>/dev/null) && [ -n "$value" ]; } || { [ -n "${3:-}" ] && value=$(nomos secret get "$3" --reveal 2>/dev/null) && [ -n "$value" ]; }; then
    printf '%s\n' "$value" | docker run -i --rm --entrypoint sh -v alto-deploy-runner-secrets:/s alto-deploy-runner \
      -c "umask 077 && cat > /s/$2 && chown 0:0 /s/$2"
    echo "secret $2: from nomOS's store"
  else
    echo "secret $2: $1 isn't in nomOS's store (or isn't granted to the CLI); skipped"
  fi
}
put ALTO_DEPLOY_RUNNER_DEPLOY_KEY deploy_key APPOS_DEPLOY_RUNNER_DEPLOY_KEY
put ALTO_DEPLOY_RUNNER_WEBHOOK_SECRET webhook_secret APPOS_DEPLOY_RUNNER_WEBHOOK_SECRET
put ALTO_CLI_RELEASE_KEY alto_cli_release_key APPOS_CLI_RELEASE_KEY
put ALTO_DEPLOY_CLOUDFLARE_TOKEN cloudflare_api_token APPOS_DEPLOY_CLOUDFLARE_TOKEN
# The GitHub App that posts each deploy's check run (assistant-ui-harvest; it needs Checks: write on Alto).
put HARVEST_APP_ID github_app_id
put HARVEST_APP_PRIVATE_KEY github_app_key

docker compose -f "$here/compose.yaml" up -d --force-recreate
# Its pre-push hook, which tells the runner of a push to main (sh scripts/pre-push.sh install, as pnpm install does).
(cd "$here/../.." && sh scripts/pre-push.sh install) || true

# At login: OrbStack (it doesn't start by itself here), then the container. A failed start is a launchd job's failed
# exit, which nomOS's error sources report.
plist="$HOME/Library/LaunchAgents/com.yonom.alto-deploy-runner.plist"
cat > "$plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.yonom.alto-deploy-runner</string>
  <key>ProgramArguments</key>
  <array><string>/bin/sh</string><string>-c</string><string>orbctl start &amp;&amp; for i in 1 2 3 4 5 6; do docker start alto-deploy-runner alto-deploy-logs &amp;&amp; exit 0; sleep 10; done; exit 1</string></array>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string></dict>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>$home/logs/launchd.log</string>
  <key>StandardErrorPath</key><string>$home/logs/launchd.log</string>
</dict>
</plist>
PLIST
launchctl bootout "gui/$(id -u)/com.yonom.alto-deploy-runner" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$plist"

# Every 2 minutes: the watchdog (watch.mjs), which says in watch.log when the runner is down or main isn't live.
cp "$here/watch.mjs" "$home/watch.mjs"
watch="$HOME/Library/LaunchAgents/com.yonom.alto-deploy-watch.plist"
cat > "$watch" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.yonom.alto-deploy-watch</string>
  <key>ProgramArguments</key>
  <array><string>$(command -v node)</string><string>$home/watch.mjs</string></array>
  <key>StartInterval</key><integer>120</integer>
  <key>StandardOutPath</key><string>$home/logs/watch.log</string>
  <key>StandardErrorPath</key><string>$home/logs/watch.log</string>
</dict>
</plist>
PLIST
launchctl bootout "gui/$(id -u)/com.yonom.alto-deploy-watch" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$watch"
echo "running: curl -s localhost:47870; logs in ~/.alto-deploy-runner/logs (the runner's in runner/)"
