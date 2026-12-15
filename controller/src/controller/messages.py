"""What goes over MQTT (also documented in ../docs/protocol.md).

arcade/controller/state   QoS 0   {"t", "seq", "joy": {"x": -1|0|1, "y": -1|0|1, "press": 0|1}, "tilt": {"x": -1..1, "y": -1..1}}
                                  x: right is +, y: down is + (up on the stick is -1). Sent when something changes, and at least every 0.1 s.
arcade/controller/event   QoS 1   {"t", "type": "shake", "confidence": 0..1}
arcade/controller/status  QoS 1   retained {"state": "online" | "offline", "hat": "sense_hat" | "simulated"}
                                  The broker publishes {"state": "offline"} if Pi B disappears (MQTT last will).
"""
from __future__ import annotations

import json
import time

TOPIC = "arcade/controller"


def state_message(seq: int, joy: tuple, tilt: tuple, t_ms: int | None = None) -> str:
    return json.dumps({
        "t": int(time.time() * 1000) if t_ms is None else t_ms,
        "seq": seq,
        "joy": {"x": joy[0], "y": joy[1], "press": 1 if joy[2] else 0},
        "tilt": {"x": round(tilt[0], 3), "y": round(tilt[1], 3)},
    }, separators=(",", ":"))


def event_message(kind: str, confidence: float, t_ms: int | None = None) -> str:
    return json.dumps({"t": int(time.time() * 1000) if t_ms is None else t_ms, "type": kind,
                       "confidence": round(confidence, 3)}, separators=(",", ":"))


def status_message(state: str, hat: str = "") -> str:
    d = {"state": state}
    if hat:
        d["hat"] = hat
    return json.dumps(d, separators=(",", ":"))
