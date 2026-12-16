"""What the dashboard knows: it listens to the controller's MQTT topics and keeps a few numbers.

Data minimisation, on purpose:
  - the motion stream (arcade/controller/state) is NOT stored: only the latest message and running counters live in memory
  - gesture events and connection changes are kept (last 500 in memory, all in the audit file data/audit.jsonl), as a whitelist:
    kind, type, confidence and the controller's own timestamp. Nothing else a message might carry is copied.
  - retention: one week. Anything logged more than 7 days ago is deleted, from the file and from the table
"""
from __future__ import annotations

import csv
import io
import json
import logging
import threading
import time
from collections import Counter, deque
from datetime import datetime, timezone
from pathlib import Path

TOPIC = "arcade/controller"
GESTURES = ("shake", "click")
FRESH = 1.5            # seconds without a state message before the controller counts as gone (the same rule as the game)
MAX_PAYLOAD = 2048
RETENTION_S = 7 * 24 * 3600   # how long the audit trail is kept: one week
log = logging.getLogger("game_host.monitor")


def _pct(sorted_vals, p):
    if not sorted_vals:
        return None
    return sorted_vals[min(len(sorted_vals) - 1, int(p / 100 * len(sorted_vals)))]


def _num(v, lo, hi, default=0.0):
    return max(lo, min(hi, float(v))) if isinstance(v, (int, float)) and not isinstance(v, bool) else default


class Monitor:
    def __init__(self, audit_path=None, keep=500, clock=time.time, mono=time.monotonic):
        self.clock, self.mono = clock, mono
        self.lock = threading.Lock()
        self.audit_path = Path(audit_path) if audit_path else None
        self.started = clock()
        self.broker = {"connected": False, "host": "", "since": None}
        self.status = None                       # the retained {"state","hat"} message
        self.state = None                        # the latest {"joy","tilt"}
        self.state_at = None
        self.arrivals = deque(maxlen=400)
        self.gaps = deque(maxlen=300)            # seconds between state messages
        self.received = self.lost = self.bad = self.ignored = 0
        self.last_seq = None
        self.events = deque(maxlen=keep)
        self.counts = Counter()
        self.next_id = 1
        self.purge_old()                         # a dashboard started after a long break clears the old log first
        self._load_history(keep)
        self._audit({"kind": "start"})

    # ---- audit file ---------------------------------------------------------------------------------------------------------
    def _iso(self, ts):
        return datetime.fromtimestamp(ts, timezone.utc).isoformat(timespec="milliseconds")

    def _audit(self, rec):
        rec = {"ts": self._iso(self.clock()), **rec}
        if not self.audit_path:
            return
        try:
            self.audit_path.parent.mkdir(parents=True, exist_ok=True)
            with open(self.audit_path, "a") as f:
                f.write(json.dumps(rec, separators=(",", ":")) + "\n")
        except OSError as e:
            log.warning("audit file: %s", e)

    def _cutoff(self):
        """The oldest time still kept: 7 days ago, as the same text the log uses for times."""
        return self._iso(self.clock() - RETENTION_S)

    def purge_old(self):
        """Retention: drop everything logged more than a week ago, from the table and the file."""
        cutoff = self._cutoff()
        with self.lock:
            self.events = deque((e for e in self.events if e["ts"] >= cutoff), maxlen=self.events.maxlen)
            self.counts = Counter(e["type"] for e in self.events)
            if not self.audit_path or not self.audit_path.exists():
                return
            try:
                lines = self.audit_path.read_text().splitlines()
                keep = []
                for line in lines:
                    try:
                        if json.loads(line)["ts"] >= cutoff:
                            keep.append(line)
                    except (ValueError, KeyError, TypeError):
                        pass                              # a line we cannot read is not worth keeping
                if len(keep) == len(lines):
                    return
                tmp = self.audit_path.with_suffix(".tmp")
                tmp.write_text("".join(line + "\n" for line in keep))
                tmp.replace(self.audit_path)
                self._audit({"kind": "purge", "before": cutoff, "removed": len(lines) - len(keep)})
            except OSError as e:
                log.warning("retention: %s", e)

    def _load_history(self, keep):
        """Earlier gesture events from the audit file, so a restart does not empty the table."""
        if not self.audit_path or not self.audit_path.exists():
            return
        try:
            for line in self.audit_path.read_text().splitlines()[-5000:]:
                r = json.loads(line)
                if r.get("kind") == "event":
                    self._remember(r["ts"], r["type"], r["confidence"], r.get("device_ms"))
        except (OSError, ValueError, KeyError):
            log.warning("could not read the old audit file; starting with an empty table")

    def _remember(self, ts, kind, conf, device_ms):
        self.events.append({"id": self.next_id, "ts": ts, "type": kind, "confidence": conf, "device_ms": device_ms})
        self.next_id += 1
        self.counts[kind] += 1

    # ---- inputs -------------------------------------------------------------------------------------------------------------
    def set_broker(self, connected, host=""):
        with self.lock:
            if connected != self.broker["connected"] or host != self.broker["host"]:
                self.broker = {"connected": connected, "host": host or self.broker["host"], "since": self.clock()}
                self._audit({"kind": "broker", "connected": connected, "host": self.broker["host"]})

    def handle(self, topic, payload):
        if len(payload) > MAX_PAYLOAD:
            self.ignored += 1
            return
        try:
            m = json.loads(payload)
            if not isinstance(m, dict):
                raise ValueError
        except ValueError:
            self.bad += 1
            return
        with self.lock:
            if topic == TOPIC + "/state":
                self._on_state(m)
            elif topic == TOPIC + "/event":
                self._on_event(m)
            elif topic == TOPIC + "/status":
                self._on_status(m)
            else:
                self.ignored += 1

    def _on_state(self, m):
        now = self.mono()
        joy, tilt = m.get("joy") if isinstance(m.get("joy"), dict) else {}, m.get("tilt") if isinstance(m.get("tilt"), dict) else {}
        self.state = {"joy": {"x": int(_num(joy.get("x"), -1, 1)), "y": int(_num(joy.get("y"), -1, 1)), "press": bool(joy.get("press"))},
                      "tilt": {"x": round(_num(tilt.get("x"), -1, 1), 3), "y": round(_num(tilt.get("y"), -1, 1), 3)}}
        if self.state_at is not None:
            self.gaps.append(now - self.state_at)
        self.state_at = now
        self.arrivals.append(now)
        self.received += 1
        seq = m.get("seq")
        if isinstance(seq, int) and not isinstance(seq, bool):
            if self.last_seq is not None and seq > self.last_seq + 1:
                self.lost += seq - self.last_seq - 1          # a gap in the numbering: messages that never arrived
            self.last_seq = seq                               # (a smaller number means the controller restarted)

    def _on_event(self, m):
        kind = m.get("type")
        if kind not in GESTURES:
            self.ignored += 1
            return
        conf = round(_num(m.get("confidence"), 0, 1), 3)
        dev = m.get("t") if isinstance(m.get("t"), int) and not isinstance(m.get("t"), bool) else None
        ts = self._iso(self.clock())
        self._remember(ts, kind, conf, dev)
        self._audit({"kind": "event", "type": kind, "confidence": conf, "device_ms": dev})

    def _on_status(self, m):
        st, hat = m.get("state"), m.get("hat")
        if st not in ("online", "offline"):
            self.ignored += 1
            return
        new = {"state": st, "hat": hat if isinstance(hat, str) and len(hat) < 20 else ""}
        if new != self.status:
            self._audit({"kind": "controller", **new})
        self.status = new

    # ---- outputs ------------------------------------------------------------------------------------------------------------
    def snapshot(self):
        with self.lock:
            now, wall = self.mono(), self.clock()
            age = None if self.state_at is None else now - self.state_at
            online = bool(self.status and self.status["state"] == "online" and age is not None and age < FRESH)
            recent = [t for t in self.arrivals if now - t <= 5]
            rate = round(len(recent) / 5, 1)
            gaps = sorted(g * 1000 for g in self.gaps)
            total = self.received + self.lost
            last = self.events[-1] if self.events else None
            return {
                "server_time": self._iso(wall),
                "uptime_s": round(wall - self.started),
                "broker": dict(self.broker),
                "controller": {"online": online, "hat": (self.status or {}).get("hat", ""), "reported": (self.status or {}).get("state"),
                               "state_age_ms": None if age is None else round(age * 1000)},
                "live": self.state,
                "link": {"rate_hz": rate if online else 0.0, "gap_p50_ms": _r(_pct(gaps, 50)), "gap_p95_ms": _r(_pct(gaps, 95)),
                         "gap_max_ms": _r(gaps[-1] if gaps else None), "received": self.received, "lost": self.lost,
                         "loss_pct": round(100 * self.lost / total, 2) if total else 0.0, "bad_messages": self.bad, "ignored": self.ignored},
                "gestures": {"counts": {k: self.counts.get(k, 0) for k in GESTURES},
                             "last": None if not last else {**last, "age_s": round(max(0, wall - datetime.fromisoformat(last["ts"]).timestamp()), 1)}},
            }

    def events_since(self, since=0, limit=100):
        with self.lock:
            return [e for e in self.events if e["id"] > since][-limit:]

    def csv(self):
        with self.lock:
            out = io.StringIO()
            w = csv.writer(out)
            w.writerow(["id", "time_utc", "type", "confidence", "controller_ms"])
            w.writerows([e["id"], e["ts"], e["type"], e["confidence"], e["device_ms"] if e["device_ms"] is not None else ""] for e in self.events)
            return out.getvalue()


def _r(v):
    return None if v is None else round(v, 1)


def start_retention(monitor, every=3600):
    """Once an hour, delete whatever is older than the retention period."""
    def loop():
        while True:
            time.sleep(every)
            monitor.purge_old()
    threading.Thread(target=loop, daemon=True, name="retention").start()


def start_feed(monitor, host="localhost", port=1883, user=None, password=None):
    """Subscribe the monitor to the controller's topics. Returns the paho client (stop with client.loop_stop())."""
    import paho.mqtt.client as mqtt
    cl = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=f"dashboard-{int(time.time()) % 100000}")
    if user:
        cl.username_pw_set(user, password)

    def on_connect(client, userdata, flags, rc, props=None):
        client.subscribe([(TOPIC + "/state", 0), (TOPIC + "/event", 1), (TOPIC + "/status", 1)])
        monitor.set_broker(rc == 0, f"{host}:{port}")

    cl.on_connect = on_connect
    cl.on_disconnect = lambda *a: monitor.set_broker(False, f"{host}:{port}")
    cl.on_message = lambda c, u, msg: monitor.handle(msg.topic, bytes(msg.payload))
    cl.reconnect_delay_set(1, 10)
    cl.connect_async(host, port, keepalive=15)
    cl.loop_start()
    return cl
