"""Serves ../web (the games) and the dashboard. The game's browser connects to the broker by itself (WebSocket, port 9001)."""
from __future__ import annotations

from pathlib import Path

from flask import Flask, Response, abort, jsonify, request, send_from_directory

DASH = Path(__file__).parent / "dashboard"


def create_app(web_dir: str, monitor=None) -> Flask:
    app = Flask(__name__, static_folder=None)

    @app.get("/api/health")
    def health():
        return jsonify(ok=True)

    if monitor is not None:
        @app.get("/api/state")
        def state():
            return nocache(jsonify(monitor.snapshot()))

        @app.get("/api/events")
        def events():
            try:
                since = max(0, int(request.args.get("since", 0)))
                limit = max(1, min(500, int(request.args.get("limit", 100))))
            except ValueError:
                abort(400)
            return nocache(jsonify(events=monitor.events_since(since, limit)))

        @app.get("/api/events.csv")
        def events_csv():
            return nocache(Response(monitor.csv(), mimetype="text/csv", headers={"Content-Disposition": "attachment; filename=gestures.csv"}))

        @app.get("/dashboard")
        @app.get("/dashboard/")
        def dashboard():
            return nocache(send_from_directory(DASH, "index.html"))

        @app.get("/dashboard/<path:path>")
        def dashboard_files(path):
            return nocache(send_from_directory(DASH, path))

    @app.get("/")
    def index():
        return send_from_directory(web_dir, "index.html")

    @app.get("/<path:path>")
    def files(path):
        return nocache(send_from_directory(web_dir, path))

    return app


def nocache(r):
    r.headers["Cache-Control"] = "no-cache"
    return r
