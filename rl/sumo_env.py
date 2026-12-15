import json
import math
from pathlib import Path
from typing import Optional

import numpy as np
import gymnasium as gym
from gymnasium import spaces


class SumoEnv(gym.Env):
    """One round of Sumo Bumpers, no brace. Mirrors js/sumo-sim.js.

    Episode = one round. The agent is always side 0; the observation is rotated
    180 degrees for side 1, so the same network can play either side in the game.
    Reward: +1 win, -1 loss, 0 draw. Draw by timeout is `truncated`.
    """

    metadata = {"render_modes": []}

    def __init__(self, opponent=None, config_path=None):
        path = Path(config_path) if config_path else Path(__file__).with_name("config.json")
        self.c = json.loads(path.read_text())
        self.opponent = opponent  # callable(obs) -> int in 0..8, or None for a simple charger

        # 9 numbers: own pos (2), own vel (2), opponent pos (2), opponent vel (2), platform radius (1)
        self.observation_space = spaces.Box(-np.inf, np.inf, shape=(9,), dtype=np.float32)
        # DQN needs a discrete action set: 0 = stay, 1..8 = push at (d-1) * 45 degrees
        self.action_space = spaces.Discrete(9)
        self._action_to_direction = {0: (0.0, 0.0)}
        for d in range(1, 9):
            a = (d - 1) * math.pi / 4
            self._action_to_direction[d] = (math.cos(a), math.sin(a))

    # ---- helpers -------------------------------------------------------------------
    def _decode(self, side, idx):
        s = 1.0 if side == 0 else -1.0
        dx, dy = self._action_to_direction[int(idx)]
        return dx * s, dy * s

    def _observe(self, side):
        c = self.c
        s = 1.0 if side == 0 else -1.0
        me, op = side, 1 - side
        return np.array([
            (self.p[me, 0] - c["CX"]) / c["R0"] * s, (self.p[me, 1] - c["CY"]) / c["R0"] * s,
            self.v[me, 0] / c["VMAX"] * s, self.v[me, 1] / c["VMAX"] * s,
            (self.p[op, 0] - c["CX"]) / c["R0"] * s, (self.p[op, 1] - c["CY"]) / c["R0"] * s,
            self.v[op, 0] / c["VMAX"] * s, self.v[op, 1] / c["VMAX"] * s,
            self.R / c["R0"],
        ], dtype=np.float32)

    def _get_obs(self):
        return self._observe(0)

    def _get_info(self):
        return {"t": self.t, "radius": self.R, "winner": self.winner}

    def _opponent_action(self):
        obs = self._observe(1)
        if self.opponent is not None:
            return int(self.opponent(obs))
        # simple charger: head for the agent, with some angle noise
        dx, dy = obs[4] - obs[0], obs[5] - obs[1]
        if math.hypot(dx, dy) < 1e-6:
            return 0
        ang = math.atan2(dy, dx) + self.np_random.normal(0.0, self.c["OPP_NOISE"])
        k = int(round(ang / (math.pi / 4))) % 8
        return 1 + k

    # ---- gym API -------------------------------------------------------------------
    def reset(self, seed: Optional[int] = None, options=None):
        super().reset(seed=seed)
        c = self.c
        angle = (options or {}).get("angle")
        if angle is None:
            angle = self.np_random.uniform(0.0, 2 * math.pi)
        cx, cy = math.cos(angle) * c["START"], math.sin(angle) * c["START"]
        self.p = np.array([[c["CX"] - cx, c["CY"] - cy], [c["CX"] + cx, c["CY"] + cy]], dtype=np.float64)
        self.v = np.zeros((2, 2), dtype=np.float64)
        self.R = float(c["R0"])
        self.t = 0.0
        self.winner = -1  # -1 running, 0 agent, 1 opponent, 2 draw
        self.timed_out = False
        return self._get_obs(), self._get_info()

    def _tick(self, a0, a1):
        c = self.c
        dt = c["DT"]
        self.t += dt
        if self.t > c["GRACE"]:
            self.R = max(c["RMIN"], c["R0"] - (self.t - c["GRACE"]) * c["SHRINK"])

        damp = math.exp(-c["DAMP"] * dt)
        for i, (ax, ay) in enumerate((a0, a1)):
            k = c["ACC"] * dt
            self.v[i, 0] += ax * k
            self.v[i, 1] += ay * k
            self.v[i] *= damp
            sp = math.hypot(self.v[i, 0], self.v[i, 1])
            if sp > c["VMAX"]:
                self.v[i] *= c["VMAX"] / sp
            self.p[i] += self.v[i] * dt

        # disc against disc
        dx, dy = self.p[1] - self.p[0]
        d = math.hypot(dx, dy)
        min_d = c["DISC"] * 2
        if d < min_d:
            if d < 1e-6:
                dx, dy, d = 1.0, 0.0, 1.0
            nx, ny = dx / d, dy / d
            m0 = m1 = c["M"]
            over = min_d - d
            w0, w1 = m1 / (m0 + m1), m0 / (m0 + m1)
            self.p[0] -= (nx * over * w0, ny * over * w0)
            self.p[1] += (nx * over * w1, ny * over * w1)
            vn = (self.v[1, 0] - self.v[0, 0]) * nx + (self.v[1, 1] - self.v[0, 1]) * ny
            if vn < 0:
                j = -(1 + c["REST"]) * vn / (1 / m0 + 1 / m1)
                self.v[0] -= (j / m0 * nx, j / m0 * ny)
                self.v[1] += (j / m1 * nx, j / m1 * ny)

        # falling off: centre outside the platform
        out = [math.hypot(self.p[i, 0] - c["CX"], self.p[i, 1] - c["CY"]) > self.R for i in range(2)]
        if out[0] or out[1]:
            self.winner = 2 if (out[0] and out[1]) else (1 if out[0] else 0)
        elif self.t > c["ROUND_MAX"]:
            self.winner = 2
            self.timed_out = True

    def step(self, action):
        a0 = self._decode(0, action)
        a1 = self._decode(1, self._opponent_action())
        for _ in range(self.c["FRAME_SKIP"]):
            self._tick(a0, a1)
            if self.winner != -1:
                break

        truncated = self.timed_out
        terminated = self.winner != -1 and not truncated
        reward = 1.0 if self.winner == 0 else (-1.0 if self.winner == 1 else 0.0)
        return self._get_obs(), reward, terminated, truncated, self._get_info()


gym.register(
    id="my_env/Sumo-v0",
    entry_point=SumoEnv,
)
