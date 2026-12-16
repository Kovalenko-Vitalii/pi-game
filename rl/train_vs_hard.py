"""Train the Sumo DQN against the Hard rule-based opponent, then compare it with the model we already have.

    uv run python train_vs_hard.py                      # same settings as the notebook: 3,000 episodes
    uv run python train_vs_hard.py --episodes 8000      # a stronger opponent may need longer
    uv run python train_vs_hard.py --episodes 50000 --snapshot-every 10000 --out sumo_dqn_hard_50k.json
                                                        # long run; also saves the weights every 10,000 episodes

Nothing is overwritten: the new weights go to sumo_dqn_hard.json (the game's sumo_dqn.json stays as it is).
Every run writes its numbers to results/vs_hard_<time>/ (results.json and results.md), so the figures can be quoted.
"""
import argparse
import json
import random
import time
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import torch

from hard_opponent import HardOpponent
from sumo_agent import QNet, SumoAgent
from sumo_env import SumoEnv

HERE = Path(__file__).parent
N_EVAL, EVAL_SEED = 500, 10_000          # the same test rounds as the notebook


def load_json(path):
    """Read a model saved by SumoAgent.export() back into a network."""
    layers = json.loads(Path(path).read_text())["layers"]
    net = QNet(len(layers[0]["W"][0]), len(layers[-1]["b"]), len(layers[0]["b"]))
    linears = [m for m in net.net if isinstance(m, torch.nn.Linear)]
    for lin, layer in zip(linears, layers):
        lin.weight.data = torch.tensor(layer["W"], dtype=torch.float32)
        lin.bias.data = torch.tensor(layer["b"], dtype=torch.float32)
    return net


def evaluate(net, opponent):
    """Win / loss / draw rates over N_EVAL fixed rounds, the network playing greedily."""
    env = SumoEnv(opponent=opponent)
    counts = {"win": 0, "loss": 0, "draw": 0}
    for ep in range(N_EVAL):
        obs, _ = env.reset(seed=EVAL_SEED + ep)
        done = False
        while not done:
            with torch.no_grad():
                action = int(net(torch.as_tensor(obs)).argmax())
            obs, _, terminated, truncated, info = env.step(action)
            done = terminated or truncated
        counts["win" if info["winner"] == 0 else "loss" if info["winner"] == 1 else "draw"] += 1
    return {k: v / N_EVAL for k, v in counts.items()}


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--episodes", type=int, default=3000)
    p.add_argument("--seed", type=int, default=0)
    p.add_argument("--out", default=str(HERE / "sumo_dqn_hard.json"))
    p.add_argument("--snapshot-every", type=int, default=0,
                   help="also save the weights every N episodes (name_10000.json, ...), to fall back on if training gets worse")
    p.add_argument("--old", default=str(HERE / "sumo_dqn.json"), help="the model to compare with (trained against the simple charger)")
    a = p.parse_args()

    random.seed(a.seed); np.random.seed(a.seed); torch.manual_seed(a.seed)
    env = SumoEnv(opponent=HardOpponent(seed=a.seed))
    agent = SumoAgent(env, learning_rate=1e-3, initial_epsilon=1.0, epsilon_decay=1 / 1500, final_epsilon=0.05)
    t0 = time.time()
    done = 0
    while done < a.episodes:
        n = min(a.snapshot_every or a.episodes, a.episodes - done)
        agent.train(n, seed=a.seed, log_every=min(n, 500) if a.episodes <= 10_000 else n)
        done += n
        print(f"after {done} episodes: win rate over the last 500 training rounds {np.mean(agent.win_history[-500:]):.2f}", flush=True)
        if a.snapshot_every and done < a.episodes:
            snap = Path(a.out).with_name(f"{Path(a.out).stem}_{done}.json")
            agent.export(str(snap), name="sumo_dqn_hard")
            print(f"snapshot saved: {snap}", flush=True)
    minutes = (time.time() - t0) / 60
    agent.export(a.out, name="sumo_dqn_hard")
    print(f"saved {a.out} ({minutes:.1f} min)")

    rows = {"new, trained against Hard": agent.q}
    if Path(a.old).exists():
        rows["old, trained against the charger"] = load_json(a.old)
    results = {}
    for name, net in rows.items():
        results[name] = {
            "against Hard": evaluate(net, HardOpponent(seed=EVAL_SEED)),
            "against the charger": evaluate(net, None),
        }
        print(name, json.dumps(results[name]))

    out_dir = HERE / "results" / ("vs_hard_" + datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ"))
    out_dir.mkdir(parents=True, exist_ok=True)
    meta = {"episodes": a.episodes, "seed": a.seed, "train_minutes": round(minutes, 1), "eval_rounds": N_EVAL, "eval_seed": EVAL_SEED,
            "last_500_training_win_rate": round(float(np.mean(agent.win_history[-500:])), 3), "weights": a.out}
    (out_dir / "results.json").write_text(json.dumps({"settings": meta, "results": results}, indent=2))
    lines = [f"# Sumo: trained against Hard ({a.episodes} episodes, seed {a.seed})", "",
             f"Win rate over {N_EVAL} fixed test rounds, the network playing greedily.", "",
             "| model | against Hard | against the charger |", "|---|---|---|"]
    for name, r in results.items():
        lines.append(f"| {name} | {r['against Hard']['win']:.1%} | {r['against the charger']['win']:.1%} |")
    (out_dir / "results.md").write_text("\n".join(lines) + "\n")
    print(f"results in {out_dir}")


if __name__ == "__main__":
    main()
