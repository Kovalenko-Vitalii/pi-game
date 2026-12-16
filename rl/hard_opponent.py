"""The Hard rule-based Sumo opponent, in Python, so the agent can train against it.

This is a port of the `hard` level in web/js/sumo-ai.js, with the same rules and numbers:
  1. Aim a little ahead of where you are going, and get onto the centre side of you.
  2. When it is behind you (seen from the centre), push you outward, off the platform.
  3. Edge safety first: near the edge, or moving outward fast, it steers back to the centre.
It only uses the observation, like the trained network. Pass an instance as `opponent` to SumoEnv:

    env = SumoEnv(opponent=HardOpponent(seed=0))
"""
import json
import math
import random
from pathlib import Path


def _idx_from_vec(vx, vy):
    """Nearest of the 8 push directions, as an action 1..8 (0 = stay)."""
    if math.hypot(vx, vy) < 1e-6:
        return 0
    k = math.floor(math.atan2(vy, vx) / (math.pi / 4) + 0.5) % 8
    return 1 + k


class HardOpponent:
    def __init__(self, config_path=None, seed=0, think=0.09, sigma=0.30, lead=0.08):
        path = Path(config_path) if config_path else Path(__file__).with_name("config.json")
        self.c = json.loads(path.read_text())
        self.dt = self.c["DT"] * self.c["FRAME_SKIP"]        # game time that passes between two calls
        self.think, self.sigma, self.lead = think, sigma, lead
        self.rng = random.Random(seed)
        self.reset()

    def reset(self):
        self.timer, self.last = 0.0, 0

    def __call__(self, obs):
        self.timer -= self.dt
        if self.timer > 0:                                    # it only re-thinks every `think` seconds
            return self.last
        self.timer = self.think

        c = self.c
        R0, VM, r = c["R0"], c["VMAX"], c["DISC"]
        px, py, vx, vy = float(obs[0]) * R0, float(obs[1]) * R0, float(obs[2]) * VM, float(obs[3]) * VM
        ox, oy = float(obs[4]) * R0, float(obs[5]) * R0
        ovx, ovy, R = float(obs[6]) * VM, float(obs[7]) * VM, float(obs[8]) * R0

        ox += ovx * self.lead                                 # aim where it is going
        oy += ovy * self.lead
        oR = math.hypot(ox, oy) or 1.0
        ux, uy = ox / oR, oy / oR                             # outward direction at the opponent
        along, o_along = px * ux + py * uy, ox * ux + oy * uy
        lat = (px - ox) * -uy + (py - oy) * ux                # sideways offset from the line through the opponent
        behind = along < o_along - r * 0.6 and abs(lat) < r * 1.4
        if behind:
            dx, dy = ux * 1.0 + (ox - px) * 0.01, uy * 1.0 + (oy - py) * 0.01            # push outward
        else:
            dx, dy = ox - ux * (r * 2 + 12) - px, oy - uy * (r * 2 + 12) - py            # get to the centre side of them

        pr = math.hypot(px, py) or 1.0                        # stay on the platform
        out_speed = (px * vx + py * vy) / pr
        margin = R - pr
        careful = margin < 34 + max(0.0, out_speed) ** 2 / 2400
        if careful and (out_speed > -10 or margin < 14):
            dx, dy = -px, -py

        ang = math.atan2(dy, dx) + self.rng.gauss(0.0, 1.0) * self.sigma
        m = math.hypot(dx, dy)
        self.last = 0 if m < 1e-6 else _idx_from_vec(math.cos(ang), math.sin(ang))
        return self.last
