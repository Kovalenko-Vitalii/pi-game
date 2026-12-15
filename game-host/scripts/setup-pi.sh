#!/usr/bin/env bash
# One-time setup of Pi A (Raspberry Pi OS). Installs mosquitto and the Python environment.
set -euo pipefail
cd "$(dirname "$0")/.."

sudo apt update
sudo apt install -y mosquitto mosquitto-clients
command -v uv >/dev/null || curl -LsSf https://astral.sh/uv/install.sh | sh

# Another file in conf.d may already open port 1883 (opening it twice makes mosquitto refuse to start).
if sudo grep -qsE '^[[:space:]]*listener[[:space:]]+1883' $(ls /etc/mosquitto/conf.d/*.conf 2>/dev/null | grep -v '/arcade.conf$'); then
  echo "Port 1883 is already configured elsewhere in /etc/mosquitto/conf.d; adding only the WebSocket listener."
  awk '/^listener 1883/{skip=1;next} /^listener /{skip=0} !skip' mosquitto/arcade.conf | sudo tee /etc/mosquitto/conf.d/arcade.conf >/dev/null
else
  sudo cp mosquitto/arcade.conf /etc/mosquitto/conf.d/arcade.conf
fi
sudo systemctl enable --now mosquitto
sudo systemctl restart mosquitto

export PATH="$HOME/.local/bin:$PATH"
uv sync
echo "Done. Start the game:  uv run game-host"
