import json

import pytest

from game_host.monitor import Monitor, TOPIC
from game_host.webserver import create_app


class Clock:
    def __init__(self): self.t = 1_800_000_000.0
    def __call__(self): return self.t
    def tick(self, s): self.t += s


def state(seq, x=0.0, y=0.0, press=0, jx=0):
    return json.dumps({"t": 1, "seq": seq, "joy": {"x": jx, "y": 0, "press": press}, "tilt": {"x": x, "y": y}}).encode()


def make(tmp_path=None):
    c = Clock()
    m = Monitor(tmp_path / "audit.jsonl" if tmp_path else None, clock=c, mono=c)
    return m, c


def online(m, c, hat="sense_hat"):
    m.handle(TOPIC + "/status", json.dumps({"state": "online", "hat": hat}).encode())
    m.handle(TOPIC + "/state", state(1)); c.tick(0.1)


def test_nothing_received_yet():
    m, c = make()
    s = m.snapshot()
    assert s["controller"]["online"] is False and s["live"] is None and s["gestures"]["last"] is None
    assert s["link"]["rate_hz"] == 0.0 and s["broker"]["connected"] is False


def test_controller_online_needs_status_and_fresh_state():
    m, c = make()
    m.handle(TOPIC + "/state", state(1))
    assert m.snapshot()["controller"]["online"] is False               # no status message yet
    m.handle(TOPIC + "/status", b'{"state":"online","hat":"simulated"}')
    assert m.snapshot()["controller"]["online"] is True
    c.tick(2.0)
    assert m.snapshot()["controller"]["online"] is False               # went quiet
    assert m.snapshot()["controller"]["state_age_ms"] == 2000
    m.handle(TOPIC + "/state", state(2)); m.handle(TOPIC + "/status", b'{"state":"offline"}')
    assert m.snapshot()["controller"]["online"] is False               # last will


def test_rate_gaps_and_loss():
    m, c = make()
    m.handle(TOPIC + "/status", b'{"state":"online","hat":"sense_hat"}')
    seq = 0
    for i in range(100):
        seq += 1 if i != 50 else 3                                     # two messages never arrived
        m.handle(TOPIC + "/state", state(seq)); c.tick(0.05)
    s = m.snapshot()["link"]
    assert s["received"] == 100 and s["lost"] == 2 and abs(s["loss_pct"] - 100 * 2 / 102) < 0.01
    assert abs(s["rate_hz"] - 20) < 1.5 and s["gap_p50_ms"] == pytest.approx(50, abs=1) and s["gap_max_ms"] >= s["gap_p95_ms"]
    m.handle(TOPIC + "/state", state(1)); assert m.snapshot()["link"]["lost"] == 2      # a restarted controller is not a loss


def test_live_values_are_clamped_and_typed():
    m, c = make(); online(m, c)
    m.handle(TOPIC + "/state", json.dumps({"seq": 2, "joy": {"x": 7, "y": "no", "press": 1}, "tilt": {"x": 9, "y": -0.5, "extra": "x" * 50}}).encode())
    assert m.snapshot()["live"] == {"joy": {"x": 1, "y": 0, "press": True}, "tilt": {"x": 1.0, "y": -0.5}}


def test_events_are_whitelisted_and_logged(tmp_path):
    m, c = make(tmp_path); online(m, c)
    m.handle(TOPIC + "/event", json.dumps({"t": 5, "type": "shake", "confidence": 0.93, "raw": [1, 2, 3], "name": "secret"}).encode())
    c.tick(3)
    m.handle(TOPIC + "/event", b'{"type":"click","confidence":7}')
    m.handle(TOPIC + "/event", b'{"type":"explode","confidence":1}')
    m.handle(TOPIC + "/event", b'not json'); m.handle("other/topic", b'{}'); m.handle(TOPIC + "/event", b"x" * 5000)
    ev = m.events_since(0)
    assert [(e["id"], e["type"], e["confidence"]) for e in ev] == [(1, "shake", 0.93), (2, "click", 1.0)]
    assert set(ev[0]) == {"id", "ts", "type", "confidence", "device_ms"}
    s = m.snapshot()
    assert s["gestures"]["counts"] == {"shake": 1, "click": 1} and s["gestures"]["last"]["type"] == "click"
    assert s["link"]["bad_messages"] == 1 and s["link"]["ignored"] == 3
    assert [e["id"] for e in m.events_since(1)] == [2]
    lines = [json.loads(x) for x in (tmp_path / "audit.jsonl").read_text().splitlines()]
    assert [x["kind"] for x in lines] == ["start", "controller", "event", "event"]
    text = (tmp_path / "audit.jsonl").read_text()
    assert "raw" not in text and "secret" not in text and "joy" not in text          # nothing that was not whitelisted, no motion data


def test_history_survives_a_restart(tmp_path):
    m, c = make(tmp_path); m.handle(TOPIC + "/event", b'{"type":"shake","confidence":0.8}')
    m2, _ = make(tmp_path)
    assert [e["type"] for e in m2.events_since(0)] == ["shake"] and m2.snapshot()["gestures"]["counts"]["shake"] == 1


def test_entries_older_than_a_week_are_deleted(tmp_path):
    m, c = make(tmp_path)
    m.handle(TOPIC + "/event", b'{"type":"shake","confidence":0.8}')
    c.tick(7 * 24 * 3600); m.purge_old()                      # exactly a week old: still kept
    assert len(m.events_since(0)) == 1
    m.handle(TOPIC + "/event", b'{"type":"click","confidence":0.9}')
    c.tick(1); m.purge_old()                                  # the shake is now older than a week, the click is not
    assert [e["type"] for e in m.events_since(0)] == ["click"] and m.snapshot()["gestures"]["counts"] == {"shake": 0, "click": 1}
    kinds = [json.loads(x)["kind"] for x in (tmp_path / "audit.jsonl").read_text().splitlines()]
    assert kinds == ["event", "purge"]                        # the old lines are gone; a note that a deletion happened is left


def test_broker_changes_are_logged(tmp_path):
    m, c = make(tmp_path)
    m.set_broker(True, "localhost:1883"); m.set_broker(True, "localhost:1883"); m.set_broker(False)
    kinds = [json.loads(x) for x in (tmp_path / "audit.jsonl").read_text().splitlines()]
    assert [k["kind"] for k in kinds] == ["start", "broker", "broker"] and kinds[1]["connected"] is True and kinds[2]["connected"] is False


def test_api(tmp_path):
    (tmp_path / "index.html").write_text("game")
    m, c = make(); online(m, c)
    m.handle(TOPIC + "/event", b'{"type":"shake","confidence":0.9,"t":123}')
    cl = create_app(str(tmp_path), m).test_client()
    assert cl.get("/api/state").get_json()["controller"]["online"] is True
    assert cl.get("/api/events?since=0").get_json()["events"][0]["type"] == "shake"
    assert cl.get("/api/events?since=1").get_json() == {"events": []}
    assert cl.get("/api/events?since=abc").status_code == 400
    csv = cl.get("/api/events.csv")
    assert csv.mimetype == "text/csv" and csv.text.splitlines()[0] == "id,time_utc,type,confidence,controller_ms" and ",shake,0.9,123" in csv.text
    page = cl.get("/dashboard")
    assert page.status_code == 200 and b"control room" in page.data and page.headers["Cache-Control"] == "no-cache"
    for ref in (b'href="/dashboard/dashboard.css"', b'src="/dashboard/dashboard.js"'):       # absolute, so /dashboard and /dashboard/ both work
        assert ref in page.data
    assert cl.get("/dashboard/dashboard.js").status_code == 200 and cl.get("/dashboard/dashboard.css").status_code == 200
    assert cl.get("/dashboard/nope.js").status_code == 404
    assert cl.get("/").data == b"game"                                     # the game is still served


def test_without_monitor_there_is_no_dashboard(tmp_path):
    (tmp_path / "index.html").write_text("game")
    cl = create_app(str(tmp_path)).test_client()
    assert cl.get("/api/state").status_code == 404 and cl.get("/dashboard").status_code == 404
