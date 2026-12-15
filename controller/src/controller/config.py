from __future__ import annotations

import argparse
import os
from dataclasses import dataclass


def _env(name, default):
    v = os.environ.get("ARCADE_" + name)
    return type(default)(v) if v is not None else default


@dataclass
class Config:
    broker_host: str = "localhost"
    broker_port: int = 1883
    hz: int = 30
    sim: bool = False
    sim_shake: bool = False
    full_deg: float = 30.0
    dead_deg: float = 3.0
    flip_x: bool = False
    flip_y: bool = False
    swap: bool = False
    gesture_model: str = ""
    calibrate: bool = False
    orientation: str = ""
    no_gesture: bool = False
    verbose: bool = False


def parse(argv=None) -> Config:
    d = Config()
    p = argparse.ArgumentParser(prog="controller", description="Pi B: Sense HAT -> MQTT")
    p.add_argument("--broker-host", default=_env("BROKER_HOST", d.broker_host), help="the machine running mosquitto (Pi A or your laptop)")
    p.add_argument("--broker-port", type=int, default=_env("BROKER_PORT", d.broker_port))
    p.add_argument("--hz", type=int, default=_env("HZ", d.hz), help="how often the sensors are read")
    p.add_argument("--sim", action="store_true", help="no Sense HAT: simulated tilt and joystick")
    p.add_argument("--sim-shake", action="store_true", help="with --sim: also send a shake event every 20 s")
    p.add_argument("--full-deg", type=float, default=d.full_deg, help="degrees of tilt that count as full (1.0)")
    p.add_argument("--dead-deg", type=float, default=d.dead_deg, help="degrees of tilt that are ignored")
    p.add_argument("--flip-x", action="store_true")
    p.add_argument("--flip-y", action="store_true")
    p.add_argument("--swap", action="store_true", help="swap the tilt axes (if the Pi is mounted sideways)")
    p.add_argument("--gesture-model", default=_env("GESTURE_MODEL", d.gesture_model), help="model file for shake and click (default: models/gesture.json)")
    p.add_argument("--calibrate", action="store_true", help="measure how the Sense HAT is mounted (two tips of the board), save it and exit")
    p.add_argument("--orientation", default=_env("ORIENTATION", d.orientation), help="the file --calibrate writes (default: orientation.json in controller/)")
    p.add_argument("--no-gesture", action="store_true", help="do not detect shake and click")
    p.add_argument("-v", "--verbose", action="store_true")
    return Config(**vars(p.parse_args(argv)))
