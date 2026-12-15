#!/usr/bin/env bash
# One-time setup of Pi B (Raspberry Pi OS with a Sense HAT).
set -euo pipefail
cd "$(dirname "$0")/.."

sudo apt update
sudo apt install -y python3-sense-hat mosquitto-clients
command -v uv >/dev/null || curl -LsSf https://astral.sh/uv/install.sh | sh

# The Sense HAT library comes from apt, so the environment must see the system packages.
export PATH="$HOME/.local/bin:$PATH"
rm -rf .venv
uv venv --system-site-packages --python /usr/bin/python3
uv sync
uv run python -c "from sense_hat import SenseHat; print('Sense HAT library ok')"
echo "Done. Start:  uv run controller --broker-host <address of Pi A> -v"
