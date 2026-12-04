#!/bin/bash
# One-time setup so the Clover bot on this Mac keeps working without you:
#   1. the Mac never goes to sleep (and turns itself back on after a power cut),
#   2. the bot can sign itself back in to Clover (you type the bot's password here; it stays on this Mac),
#   3. your phone gets an alert when the bot needs you.
# Run in Terminal on the Mac mini:  bash ~/clover-estimator-current/scripts/mini-stay-signed-in.sh
set -uo pipefail
ENV_FILE="$HOME/.clover-worker.env"
PLIST="$HOME/Library/LaunchAgents/com.fixro.clover-worker.plist"
say() { printf '\n\033[1m%s\033[0m\n' "$1"; }
[ -f "$ENV_FILE" ] || { echo "No bot settings file at $ENV_FILE. Run the Mac mini setup first."; exit 1; }

# Replace (or add) one KEY=value line in the settings file, safely quoted.
setvar() {
  local key="$1" val="$2" tmp
  tmp=$(mktemp)
  grep -v "^$key=" "$ENV_FILE" > "$tmp" || true
  printf '%s=%q\n' "$key" "$val" >> "$tmp"
  cat "$tmp" > "$ENV_FILE"; rm -f "$tmp"; chmod 600 "$ENV_FILE"
}

say "1/3  Keep the Mac awake"
echo "Recent sleeps on this Mac (the bot can't work while it's asleep):"
pmset -g log 2>/dev/null | grep -E "Entering Sleep|^.{20,30} Sleep " | tail -5 || true
echo
echo "macOS will ask for your Mac password (the one you use to log in to this Mac)."
sudo pmset -a sleep 0 disksleep 0 standby 0 powernap 0 autorestart 1 \
  && echo "Done: the Mac stays awake (the screen can still turn off) and restarts by itself after a power cut."

say "2/3  Let the bot sign itself back in"
read -r -p "Store slug [leal-glass]: " SLUG; SLUG=${SLUG:-leal-glass}
KEY=$(printf '%s' "$SLUG" | tr '[:lower:]' '[:upper:]' | sed 's/[^A-Z0-9]/_/g')
read -r -p "The bot's Clover email [jonathan.r.soto+estimator@gmail.com]: " BOTEMAIL
BOTEMAIL=${BOTEMAIL:-jonathan.r.soto+estimator@gmail.com}
read -r -s -p "The bot's Clover password (hidden, saved only on this Mac): " BOTPASS; echo
if [ -n "$BOTPASS" ]; then
  setvar "CLOVER_EMAIL_$KEY" "$BOTEMAIL"
  setvar "CLOVER_PASSWORD_$KEY" "$BOTPASS"
  echo "Saved for $SLUG (only your Mac user can read the file)."
else
  echo "Skipped (nothing typed)."
fi
unset BOTPASS

say "3/3  Phone alerts"
TOPIC=$(grep '^ALERT_NTFY_TOPIC=' "$ENV_FILE" | cut -d= -f2-)
if [ -z "$TOPIC" ]; then
  TOPIC="fixro-bot-$(LC_ALL=C tr -dc 'a-z0-9' < /dev/urandom | head -c 16)"
  setvar ALERT_NTFY_TOPIC "$TOPIC"
fi
echo "Your private alert topic:  $TOPIC"
echo "  a) On your iPhone install the free app 'ntfy', tap +, and subscribe to that topic."
echo "  b) In Railway > web > Variables add ALERT_NTFY_TOPIC with the same value."

say "Restarting the bot with the new settings"
launchctl bootout "gui/$(id -u)" "$PLIST" 2>/dev/null || true
sleep 2
launchctl bootstrap "gui/$(id -u)" "$PLIST" && echo "Bot restarted. All set."
