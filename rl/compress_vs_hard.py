"""Shrink a trained Sumo network (pruning, rounding the weights) and measure the win rate, like notebook cell 8.

    uv run python compress_vs_hard.py --model sumo_dqn_hard_50k.json

Same methods as the notebook, same 500 fixed test rounds, but each version plays against Hard and against the charger.
Nothing is retrained. Results go to results/compress_<time>/ (results.json, results.md).
"""
import argparse
import copy
import json
from datetime import datetime, timezone
from pathlib import Path

import torch

from hard_opponent import HardOpponent
from train_vs_hard import evaluate, load_json, N_EVAL, EVAL_SEED

HERE = Path(__file__).parent


def linears(net):
    return [m for m in net.net if isinstance(m, torch.nn.Linear)]


def prune(net, sparsity):
    net = copy.deepcopy(net)
    ws = [l.weight for l in linears(net)]
    mags = torch.cat([w.detach().abs().flatten() for w in ws])
    threshold = mags.kthvalue(int(sparsity * mags.numel())).values
    with torch.no_grad():
        for w in ws:
            w[w.abs() <= threshold] = 0.0
    return net


def quantise(net, bits):
    net = copy.deepcopy(net)
    qmax = 2 ** (bits - 1) - 1
    with torch.no_grad():
        for l in linears(net):
            scale = (l.weight.abs().amax(dim=1, keepdim=True) / qmax).clamp_min(1e-12)
            l.weight.copy_(torch.round(l.weight / scale).clamp(-qmax, qmax) * scale)
    return net


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--model", default=str(HERE / "sumo_dqn_hard_50k.json"))
    a = p.parse_args()
    net = load_json(a.model)
    versions = {"original": net}
    for s in [0.3, 0.5, 0.7, 0.9]:
        versions[f"prune {int(s * 100)}%"] = prune(net, s)
    for b in [8, 6, 4, 2]:
        versions[f"int{b}"] = quantise(net, b)
    rows = {}
    for name, v in versions.items():
        rows[name] = {"against Hard": evaluate(v, HardOpponent(seed=EVAL_SEED))["win"],
                      "against the charger": evaluate(v, None)["win"]}
        print(f"{name:<10} Hard {rows[name]['against Hard']:.1%}  charger {rows[name]['against the charger']:.1%}", flush=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    out = HERE / "results" / f"compress_{stamp}"
    out.mkdir(parents=True)
    (out / "results.json").write_text(json.dumps({"model": Path(a.model).name, "rounds": N_EVAL, "eval_seed": EVAL_SEED, "results": rows}, indent=2))
    md = [f"# Shrinking {Path(a.model).name}", "", f"Win rate over {N_EVAL} fixed test rounds, no retraining.", "",
          "| version | against Hard | against the charger |", "|---|---|---|"]
    md += [f"| {k} | {v['against Hard']:.1%} | {v['against the charger']:.1%} |" for k, v in rows.items()]
    (out / "results.md").write_text("\n".join(md) + "\n")
    print("results in", out)


if __name__ == "__main__":
    main()
