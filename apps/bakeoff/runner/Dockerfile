# The sandbox every Bakeoff run happens in (runner.ts builds it as bakeoff-agent:<this file's hash>): Debian with
# Node, git, iptables (the run's firewall, sandbox.sh) and Claude Code. The agent runs as `node` (uid 1000) with no
# capabilities; it sees only its run's folder, mounted at /work, and the internet.
FROM node:24-bookworm
RUN apt-get update \
  && apt-get install -y --no-install-recommends iptables \
  && rm -rf /var/lib/apt/lists/*
RUN npm install -g @anthropic-ai/claude-code@2.1.337 && npm cache clean --force
# The agent's commits, unless it names itself; the runner's own commit names "Bakeoff runner" (collect.mjs).
RUN git config --system user.name "Bakeoff agent" \
  && git config --system user.email "agent@bakeoff.invalid" \
  && git config --system init.defaultBranch main \
  && git config --system safe.directory '*'
WORKDIR /work
