#!/bin/bash
# A run, inside its container (runner.ts starts it as root with NET_ADMIN, its prompt as $1, its model as $2 and its
# effort as $3, each empty for the agent's default, and its agent as $4: claude-code, with its token in the
# environment, or antigravity, with its sign-in mounted read-only at /run/agy/token; and the run's trace folder at
# /trace):
#   1. A firewall: the container reaches the internet and its DNS server, and nothing on this machine, its LAN, its
#      tailnet or the container network (OrbStack forwards host.docker.internal to the Mac's loopback services).
#   2. Then, as `node` with every capability dropped for good: an empty repository with one empty commit (unless the
#      runner made the repository already: a convert run's, seed.mjs), and the agent on exactly the prompt, to its end,
#      its output as stream-json lines on stdout. Antigravity's CLI keeps its sign-in in a file in a container (it
#      finds no keyring there): a copy of the read-only one, which goes with the container.
#   3. The agent's own session files go to /trace, which the runner keeps as the run's trace: Claude Code's whole
#      ~/.claude/projects is /trace; of Antigravity's ~/.gemini/antigravity-cli only brain/ is (/trace/brain), never
#      the folder that holds its sign-in.
set -euo pipefail

iptables -A OUTPUT -o lo -j ACCEPT
dns=$(awk '/^nameserver/ { print $2; exit }' /etc/resolv.conf)
iptables -A OUTPUT -d "$dns" -p udp --dport 53 -j ACCEPT
iptables -A OUTPUT -d "$dns" -p tcp --dport 53 -j ACCEPT
for net in 0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 127.0.0.0/8 169.254.0.0/16 172.16.0.0/12 192.0.0.0/24 192.168.0.0/16 198.18.0.0/15 224.0.0.0/3; do
  iptables -A OUTPUT -d "$net" -j REJECT
done
# No IPv6 at all: the container's v6 network reaches the host too.
ip6tables -P OUTPUT DROP
ip6tables -A OUTPUT -o lo -j ACCEPT

exec setpriv --reuid=node --regid=node --init-groups --inh-caps=-all --bounding-set=-all --no-new-privs -- \
  env HOME=/home/node bash -c '
    set -euo pipefail
    if [ ! -d .git ]; then
      git init -q
      git commit -q --allow-empty -m "Empty start"
    fi
    if [ "$4" = antigravity ]; then
      mkdir -p ~/.gemini/antigravity-cli /trace/brain
      ln -s /trace/brain ~/.gemini/antigravity-cli/brain
      install -m 600 /run/agy/token ~/.gemini/antigravity-cli/antigravity-oauth-token
      exec agy -p "$1" ${2:+--model "$2"} ${3:+--effort "$3"} --output-format stream-json --dangerously-skip-permissions
    fi
    mkdir -p ~/.claude
    ln -s /trace ~/.claude/projects
    exec claude -p "$1" ${2:+--model "$2"} ${3:+--effort "$3"} --output-format stream-json --verbose --dangerously-skip-permissions
  ' run "$1" "$2" "$3" "${4:-claude-code}"
