"""Run:  uv run game-host        then open http://localhost:8000"""
from __future__ import annotations

import argparse
import logging
import socket
from pathlib import Path

import os

from .monitor import Monitor, start_feed, start_retention
from .webserver import create_app

DEFAULT_WEB = Path(__file__).resolve().parents[3] / "web"
DEFAULT_AUDIT = Path(__file__).resolve().parents[2] / "data" / "audit.jsonl"


def main(argv=None):
    p = argparse.ArgumentParser(prog="game-host", description=__doc__)
    p.add_argument("--web-dir", default=str(DEFAULT_WEB))
    p.add_argument("--port", type=int, default=8000)
    p.add_argument("--host", default="0.0.0.0", help="0.0.0.0 lets other machines (Pi B, a phone) open the game too")
    p.add_argument("--mqtt-host", default=os.environ.get("ARCADE_MQTT_HOST", "localhost"), help="the broker the dashboard listens to")
    p.add_argument("--mqtt-port", type=int, default=int(os.environ.get("ARCADE_MQTT_PORT", "1883")))
    p.add_argument("--audit-file", default=str(DEFAULT_AUDIT), help="where gesture events and connection changes are logged")
    p.add_argument("--no-dashboard", action="store_true")
    a = p.parse_args(argv)
    if not (Path(a.web_dir) / "index.html").exists():
        raise SystemExit(f"no index.html in {a.web_dir}")
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    try:
        ip = socket.gethostbyname(socket.gethostname())
    except OSError:
        ip = "this machine's address"
    logging.getLogger("game_host").info("game on http://localhost:%d  (other devices: http://%s:%d)", a.port, ip, a.port)
    monitor = None
    if not a.no_dashboard:
        monitor = Monitor(a.audit_file)
        start_retention(monitor)               # the log is kept for one week
        # credentials, when the broker has them (R8), come from the environment, never from a file in the repo
        start_feed(monitor, a.mqtt_host, a.mqtt_port, os.environ.get("ARCADE_MQTT_USER"), os.environ.get("ARCADE_MQTT_PASSWORD"))
        logging.getLogger("game_host").info("dashboard on http://localhost:%d/dashboard", a.port)
    create_app(a.web_dir, monitor).run(host=a.host, port=a.port, threaded=True)


if __name__ == "__main__":
    main()
