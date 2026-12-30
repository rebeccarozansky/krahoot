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
mkdir -p ~/.config/systemd/user
cp pi/krahoot.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable -q krahoot
systemctl --user restart krahoot
sleep 2
systemctl --user is-active krahoot
REMOTE
