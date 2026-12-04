#!/bin/bash
# One-time setup for a dedicated Mac (the Mac mini) that runs the Clover bot all the time.
# Run in Terminal:  bash ~/clover-estimator/setup-mini.sh
# It installs Node if needed, puts the bot's settings file in place, and registers the bot to start by itself
# at every login (no Terminal window to keep open). Safe to run again.
set -euo pipefail
REPO="jsotoey/clover-estimator"; BRANCH="claude/milestones-1-2"
ENV_FILE="$HOME/.clover-worker.env"
PLIST="$HOME/Library/LaunchAgents/com.fixro.clover-worker.plist"
LOG="$HOME/Library/Logs/clover-worker.log"
say() { printf '\n\033[1m%s\033[0m\n' "$1"; }

say "1/4  Node.js"
if command -v node >/dev/null && [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ]; then
  echo "Already installed: node $(node -v)"
elif command -v brew >/dev/null; then
  brew install node
else
  echo "Downloading Node.js 22. macOS will ask for your Mac password to install it."
  PKG=$(curl -fsSL https://nodejs.org/dist/latest-v22.x/ | grep -oE 'node-v22\.[0-9]+\.[0-9]+\.pkg' | head -1)
  curl -fL --progress-bar -o /tmp/node.pkg "https://nodejs.org/dist/latest-v22.x/$PKG"
  sudo installer -pkg /tmp/node.pkg -target /
fi

say "2/4  Google Chrome"
if [ -x "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" ]; then echo "Found."
else echo "Install Google Chrome from google.com/chrome (drag it into Applications), then run this again."; exit 1; fi

say "3/4  The bot's settings file"
if [ -f "$ENV_FILE" ]; then echo "Already in place."
elif [ -f "$HOME/Downloads/clover-worker.env" ]; then
  mv "$HOME/Downloads/clover-worker.env" "$ENV_FILE"; chmod 600 "$ENV_FILE"
  echo "Moved from Downloads into place (only your user can read it)."
else
  echo "Not found. AirDrop clover-worker.env from the MacBook to this Mac first (it lands in Downloads), then run this again."; exit 1
fi
# Same user name on both Macs is expected; point the bot's data folder at this Mac's home either way.
sed -i '' "s#^DATA_DIR=.*#DATA_DIR=$HOME/clover-worker-data#" "$ENV_FILE"
mkdir -p "$HOME/clover-worker-data"

say "4/4  Start the bot now and at every login"
curl -fsSL "https://raw.githubusercontent.com/$REPO/$BRANCH/scripts/mac-autorun.sh" -o "$HOME/.clover-runner.sh"
chmod +x "$HOME/.clover-runner.sh"
mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.fixro.clover-worker</string>
  <key>ProgramArguments</key><array>
    <string>/usr/bin/caffeinate</string><string>-i</string><string>/bin/bash</string><string>$HOME/.clover-runner.sh</string>
  </array>
  <key>EnvironmentVariables</key><dict>
    <key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict></plist>
PL
launchctl bootout "gui/$(id -u)" "$PLIST" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Started. It now starts by itself every time you log in to this Mac."
echo
echo "To watch it:  tail -f ~/Library/Logs/clover-worker.log"
echo "To stop it:   launchctl bootout gui/\$(id -u) $PLIST"
echo
echo "Next: in the app, open the Clover tab and tap 'Sign the bot in'. Sign in on THIS Mac as the bot's login."
