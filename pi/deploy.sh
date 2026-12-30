#!/bin/sh
# Put Krahoot on the Raspberry Pi and restart it there. Safe to run again after any change,
# but not during a game: games live in memory, so a restart ends them.
set -e
cd "$(dirname "$0")/.."
rsync -az --delete --exclude .git --exclude node_modules --exclude .node --exclude .venv --exclude tv.env ./ pi:krahoot/
ssh pi sh -se <<'REMOTE'
cd ~/krahoot
# Debian's Node is too old for the game, so it gets its own copy.
node=node-v24.24.0-linux-arm64
sum=1d72b6c0f94bed300f455af7a57c373b1b899cf6768c51176b336a200db5de31
if [ ! -x .node/bin/node ]; then
  curl -fsSO "https://nodejs.org/dist/v24.24.0/$node.tar.xz"
  echo "$sum  $node.tar.xz" | sha256sum -c -
  mkdir -p .node && tar -xJf "$node.tar.xz" -C .node --strip-components=1
  rm "$node.tar.xz"
fi
PATH="$PWD/.node/bin:$PATH" npm ci --omit=dev --ignore-scripts --no-fund --no-audit
[ -d .venv ] || python3 -m venv .venv
.venv/bin/pip install -q PyChromecast==14.1.1
# Which TV to use. List them with: ~/krahoot/.venv/bin/python ~/krahoot/pi/cast.py --list
[ -f tv.env ] || echo 'CAST_NAME="Living Room"' > tv.env
# The password in the admin link. Delete the line and deploy again for a new one.
grep -q '^ADMIN_KEY=.' tv.env || printf '\nADMIN_KEY=%s\n' "$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')" >> tv.env
# Where people outside the Wi-Fi join. Only works while Funnel is on: see pi/README.md. Leave it empty for never.
if ! grep -q '^PUBLIC_URL=' tv.env; then
  name=$(tailscale status --json | python3 -c 'import json, sys; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))') || name=
  if [ -n "$name" ]; then echo "PUBLIC_URL=https://$name" >> tv.env; fi
fi
chmod 600 tv.env
mkdir -p ~/.config/systemd/user
cp pi/krahoot.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable -q krahoot
systemctl --user restart krahoot
sleep 2
systemctl --user is-active krahoot
address=$(ip -4 route get 1.1.1.1 | sed -n 's/.* src \([0-9.]*\).*/\1/p')
echo "Admin page, for you only: http://$address:4317/admin#$(sed -n 's/^ADMIN_KEY=//p' tv.env | tail -n 1)"
if grep -q '^PUBLIC_URL=.' tv.env && ! tailscale funnel status 2>/dev/null | grep -q 4318; then
  echo "Funnel is off, so the join link won't work for anybody. Turn it on, or turn off joining from outside on the admin page."
fi
REMOTE
