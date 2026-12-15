import json
import random
from collections import deque

import gymnasium as gym
import numpy as np
import torch
import torch.nn as nn


class QNet(nn.Module):
    """Plain MLP: obs -> one Q value per action. Only Linear + ReLU, so it exports cleanly to JSON."""

    def __init__(self, n_obs: int, n_actions: int, hidden: int = 64):
        super().__init__()
        self.net = nn.Sequential(
            nn.Linear(n_obs, hidden), nn.ReLU(),
            nn.Linear(hidden, hidden), nn.ReLU(),
            nn.Linear(hidden, n_actions),
        )

    def forward(self, x):
        return self.net(x)


class SumoAgent():
    def __init__(
        self,
        env: gym.Env,
        learning_rate: float,
        initial_epsilon: float,
        epsilon_decay: float,
        final_epsilon: float,
        discount_factor: float = 0.99,
        hidden: int = 64,
        buffer_size: int = 50_000,
        batch_size: int = 64,
        warmup: int = 1_000,
        target_sync: int = 500,
    ):
        self.env = env
        self.n_obs = env.observation_space.shape[0]
        self.n_actions = int(env.action_space.n)
        self.discount_factor = discount_factor
        self.epsilon = initial_epsilon
        self.epsilon_decay = epsilon_decay
        self.final_epsilon = final_epsilon
        self.lr = learning_rate
        self.training_error = []
        self.win_history = []  # 1 if the agent won the episode, else 0

        self.batch_size = batch_size
        self.warmup = warmup
        self.target_sync = target_sync
        self.buffer = deque(maxlen=buffer_size)
        self.updates = 0

        self.q = QNet(self.n_obs, self.n_actions, hidden)
        self.q_target = QNet(self.n_obs, self.n_actions, hidden)
        self.q_target.load_state_dict(self.q.state_dict())
        self.optimizer = torch.optim.Adam(self.q.parameters(), lr=learning_rate)

    # ---- acting --------------------------------------------------------------------
    def get_action(self, obs: np.ndarray, greedy: bool = False) -> int:
        if not greedy and random.random() < self.epsilon:
            return random.randrange(self.n_actions)
        with torch.no_grad():
            return int(self.q(torch.as_tensor(obs, dtype=torch.float32)).argmax().item())

    # ---- learning ------------------------------------------------------------------
    def update(
        self,
        obs: np.ndarray,
        action: int,
        reward: float,
        terminated: bool,
        next_obs: np.ndarray,
    ):
        """Store the transition, then take one gradient step (Double DQN, Huber loss)."""
        self.buffer.append((obs, action, reward, float(terminated), next_obs))
        if len(self.buffer) < max(self.warmup, self.batch_size):
            return

        batch = random.sample(self.buffer, self.batch_size)
        o, a, r, d, o2 = (np.array(x) for x in zip(*batch))
        o = torch.as_tensor(o, dtype=torch.float32)
        o2 = torch.as_tensor(o2, dtype=torch.float32)
        a = torch.as_tensor(a, dtype=torch.int64).unsqueeze(1)
        r = torch.as_tensor(r, dtype=torch.float32)
        d = torch.as_tensor(d, dtype=torch.float32)

        q_sa = self.q(o).gather(1, a).squeeze(1)
        with torch.no_grad():
            best = self.q(o2).argmax(dim=1, keepdim=True)              # online net picks the action
            q_next = self.q_target(o2).gather(1, best).squeeze(1)      # target net scores it
            target = r + self.discount_factor * q_next * (1.0 - d)

        loss = nn.functional.smooth_l1_loss(q_sa, target)
        self.optimizer.zero_grad()
        loss.backward()
        nn.utils.clip_grad_norm_(self.q.parameters(), 10.0)
        self.optimizer.step()

        self.training_error.append(loss.item())
        self.updates += 1
        if self.updates % self.target_sync == 0:
            self.q_target.load_state_dict(self.q.state_dict())

    def train(self, n_episodes: int, seed: int = 0, log_every: int = 100):
        wins = deque(maxlen=log_every)
        for ep in range(n_episodes):
            obs, info = self.env.reset(seed=seed if ep == 0 else None)
            done = False
            while not done:
                action = self.get_action(obs)
                next_obs, reward, terminated, truncated, info = self.env.step(action)
                self.update(obs, action, reward, terminated, next_obs)  # a timeout is not a true end, so it still bootstraps
                obs = next_obs
                done = terminated or truncated
            self.decay_epsilon()
            wins.append(1.0 if info["winner"] == 0 else 0.0)
            self.win_history.append(wins[-1])
            if (ep + 1) % log_every == 0:
                print(f"episode {ep + 1}: win rate (last {len(wins)}) {np.mean(wins):.2f}, epsilon {self.epsilon:.2f}")

    def decay_epsilon(self):
        self.epsilon = max(self.final_epsilon, self.epsilon - self.epsilon_decay)

    def validate(self, n_episodes: int, seed: int = 12345):
        """Play greedily (no exploration). Returns win / loss / draw rates."""
        counts = {"win": 0, "loss": 0, "draw": 0}
        for ep in range(n_episodes):
            obs, info = self.env.reset(seed=seed if ep == 0 else None)
            done = False
            while not done:
                obs, reward, terminated, truncated, info = self.env.step(self.get_action(obs, greedy=True))
                done = terminated or truncated
            counts["win" if info["winner"] == 0 else "loss" if info["winner"] == 1 else "draw"] += 1
        rates = {k: v / n_episodes for k, v in counts.items()}
        print(f"validation over {n_episodes} episodes: {rates}")
        return rates

    # ---- export for the browser game -----------------------------------------------
    def export(self, path: str, name: str = "sumo_dqn"):
        """Write weights in the game's JSON format (layers of W[out][in], b, act)."""
        linears = [m for m in self.q.net if isinstance(m, nn.Linear)]
        layers = []
        for i, lin in enumerate(linears):
            layers.append({
                "W": lin.weight.detach().numpy().tolist(),
                "b": lin.bias.detach().numpy().tolist(),
                "act": "relu" if i < len(linears) - 1 else "linear",
            })
        with open(path, "w") as f:
            json.dump({"name": name, "game": "sumo", "frame_skip": 4,
                       "actions": self.n_actions, "layers": layers}, f)
