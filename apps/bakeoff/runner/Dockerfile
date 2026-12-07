# The sandbox every Bakeoff run happens in (runner.ts builds it as bakeoff-agent:<this file's hash>): Debian with
# Node, git, iptables (the run's firewall, sandbox.sh), Claude Code, Antigravity's CLI and a web bundle packer. The agent runs as `node`
# (uid 1000) with no capabilities; it sees only its run's folder, mounted at /work (and a convert run appOS's kit,
# read-only at /appos), and the internet.
FROM node:24-bookworm
RUN apt-get update \
  && apt-get install -y --no-install-recommends iptables \
  && rm -rf /var/lib/apt/lists/*
RUN npm install -g @anthropic-ai/claude-code@2.1.337 && npm cache clean --force
# Antigravity's CLI (agy), its Linux build of one version, checked against the sha512 its release manifest gives
# (antigravity.google/cli/install.sh reads the same manifests). No sign-in in the image: a run of it gets one read-only
# (sandbox.sh).
RUN set -eu; \
  case "$(dpkg --print-architecture)" in \
    arm64) url=linux-arm/cli_linux_arm64.tar.gz; sum=dc0b974affde9623b159eec34d72fd48f0d220538a7fa60c68ff78615e65b732a3e02069f0c46c3c7d25493a19f9a6da6fe60dd71d35dc3eb1dc5718b747d446 ;; \
    amd64) url=linux-x64/cli_linux_x64.tar.gz; sum=b14aeb6be86ba4111ed327e18c6b7b624bb17d34dbf9d72b9e3abb77af7caf1108a45fe6f480764f1e95adeb684bc4112642bc0ce4d5a7637a6eef74edf85e0a ;; \
  esac; \
  curl -fsSL -o /tmp/agy.tar.gz "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.25-4542227695927296/$url"; \
  echo "$sum  /tmp/agy.tar.gz" | sha512sum -c -; \
  tar -xzf /tmp/agy.tar.gz -C /tmp antigravity; \
  install -m 755 /tmp/antigravity /usr/local/bin/agy; \
  rm -f /tmp/agy.tar.gz /tmp/antigravity
# The packer appOS's CLI uses (src/lib/pack.ts in its kit, which a convert run mounts at /appos; runner.ts links the
# kit's node_modules here).
RUN npm install -g wbn@0.0.10 && npm cache clean --force
# The agent's commits, unless it names itself; the runner's own commit names "Bakeoff runner" (collect.mjs).
RUN git config --system user.name "Bakeoff agent" \
  && git config --system user.email "agent@bakeoff.invalid" \
  && git config --system init.defaultBranch main \
  && git config --system safe.directory '*'
WORKDIR /work
