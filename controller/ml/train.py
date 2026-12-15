"""Train the shake / click classifier on a laptop from the recorded trials.

    uv run --group ml python ml/train.py                      # data/gestures -> models/gesture.json (+ gesture_rule.json, report.md)
    uv run --group ml python ml/train.py --holdout-person sam # test on a person the model has never seen

What it does:
  1. cuts every trial into 1 s windows every 0.1 s and labels them (rules in controller/dataset.py)
  2. keeps whole trials apart: some trials are only ever used for testing (a window is never tested on a neighbour it was trained with)
  3. picks the tree depth by cross-validation on the training trials
  4. also fits the hand-rule baseline (a grid search over its thresholds) to compare against
  5. tests both on the held-out trials, per window and per event (what the detector on Pi B would really send)
  6. writes the final tree, trained on all trials, as a small JSON file the Pi can use without scikit-learn
"""
from __future__ import annotations

import argparse
import itertools
import json
import random
import sys
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

import numpy as np
from sklearn.metrics import confusion_matrix, f1_score, precision_recall_fscore_support
from sklearn.model_selection import GroupKFold
from sklearn.tree import DecisionTreeClassifier

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from controller.dataset import click_time, load_trials, windows           # noqa: E402
from controller.features import FEATURES, IDX                              # noqa: E402
from controller.gesture import RULE_DEFAULTS, Detector, Model, STRIDE      # noqa: E402

CLASSES = ["click", "none", "shake"]


def build(trials):
    X, y, g, sub, skipped = [], [], [], [], []
    for gi, t in enumerate(trials):
        if t.sub == "click" and click_time(t.ts, t.xs, t.ys, t.zs) is None:
            skipped.append(t.file)
            continue
        for _, label, f in windows(t):
            if label:
                X.append(f); y.append(label); g.append(gi); sub.append(t.sub)
    return np.array(X), np.array(y), np.array(g), np.array(sub), skipped


def split(trials, test_frac, seed, holdout_person):
    if holdout_person:
        test = {i for i, t in enumerate(trials) if t.person == holdout_person}
        if not test or len(test) == len(trials):
            sys.exit(f"--holdout-person {holdout_person!r}: need trials from them and from somebody else")
        return test
    rnd, test = random.Random(seed), set()
    by = defaultdict(list)
    for i, t in enumerate(trials):
        by[t.sub].append(i)
    for idx in by.values():                                   # every kind of trial in the test set, in proportion
        rnd.shuffle(idx)
        test.update(idx[:max(1, round(len(idx) * test_frac))])
    return test


# ---- hand rule baseline -------------------------------------------------------------------------------------------------------
def rule_predict(F, r):
    n, mean, pk = F[:, IDX["n_peaks"]], F[:, IDX["peak_mean"]], F[:, IDX["peak_max"]]
    tail, drift = F[:, IDX["quiet_tail"]], F[:, IDX["drift"]]
    shake = (n >= r["shake_min_peaks"]) & (mean >= r["shake_min_mean"])
    click = (~shake) & (n >= 1) & (n <= r["click_max_peaks"]) & (pk >= r["click_min_peak"]) & (tail >= r["click_min_tail"]) & (drift <= r["click_max_drift"])
    return np.where(shake, "shake", np.where(click, "click", "none"))


def fit_rule(X, y):
    best, best_f1 = dict(RULE_DEFAULTS), -1
    grid = itertools.product([3, 4, 5, 6], [0.3, 0.4, 0.5, 0.7, 0.9], [2, 3, 4], [0.4, 0.6, 0.8, 1.0, 1.4], [0.2, 0.4, 0.8])
    for sp, sm, cm, cp, cd in grid:
        r = {**RULE_DEFAULTS, "shake_min_peaks": sp, "shake_min_mean": sm, "click_max_peaks": cm, "click_min_peak": cp, "click_max_drift": cd}
        f1 = f1_score(y, rule_predict(X, r), average="macro", labels=CLASSES, zero_division=0)
        if f1 > best_f1:
            best, best_f1 = r, f1
    return best


# ---- tree <-> JSON ------------------------------------------------------------------------------------------------------------
def tree_json(clf):
    t, nodes = clf.tree_, []
    for i in range(t.node_count):
        if t.children_left[i] == -1:
            v = t.value[i][0]
            nodes.append({"leaf": [round(float(p), 4) for p in v / v.sum()]})
        else:
            nodes.append({"f": int(t.feature[i]), "t": round(float(t.threshold[i]), 5), "l": int(t.children_left[i]), "r": int(t.children_right[i])})
    return nodes


def small_tree(Xtr, ytr, depth, k, seed, imp_order):
    """The optimised variant: a tree that may only use the k most important features of the full tree (indices stay the original ones)."""
    cols = imp_order[:k]
    clf = DecisionTreeClassifier(max_depth=depth, min_samples_leaf=5, class_weight="balanced", random_state=seed).fit(Xtr[:, cols], ytr)
    return clf, cols


def remap(nodes, cols):
    return [dict(n, f=int(cols[n["f"]])) if "f" in n else n for n in nodes]


def model_dict(kind, **kw):
    return {"kind": kind, "features": FEATURES, "classes": CLASSES, **kw}


# ---- evaluation ---------------------------------------------------------------------------------------------------------------
def window_report(y, p, sub):
    pr, rc, f1, _ = precision_recall_fscore_support(y, p, labels=CLASSES, zero_division=0)
    cm = confusion_matrix(y, p, labels=CLASSES)
    fp_by_sub = {s: float(np.mean(p[(sub == s)] != "none")) for s in sorted(set(sub)) if s not in ("click", "shake")}
    return {"precision": dict(zip(CLASSES, map(float, pr))), "recall": dict(zip(CLASSES, map(float, rc))), "f1": dict(zip(CLASSES, map(float, f1))),
            "macro_f1": float(f1.mean()), "confusion": cm.tolist(), "false_alarm_rate_by_none_kind": fp_by_sub}


def event_report(model, trials):
    """Stream each test trial through the detector exactly as Pi B does and count what it would have sent."""
    res = {"click": [0, 0, 0], "shake": [0, 0, 0]}           # trials, found exactly right, with a wrong or extra event
    none_events, none_seconds, lat = Counter(), 0.0, {"click": [], "shake": []}
    for t in trials:
        det, ev = Detector(model), []
        for a in zip(t.ts, t.xs, t.ys, t.zs):
            e = det.feed(*a)
            if e:
                ev.append((a[0], e[0]))
        kinds = [k for _, k in ev]
        if t.sub in res:
            res[t.sub][0] += 1
            ok = kinds.count(t.sub) >= 1 and all(k == t.sub for k in kinds) and (t.sub == "shake" or len(kinds) == 1)
            res[t.sub][1] += ok
            res[t.sub][2] += (not ok) and bool(kinds)
            if ok and t.sub == "click" and (tp := click_time(t.ts, t.xs, t.ys, t.zs)) is not None:
                lat["click"].append(ev[0][0] - tp)
            if ok and t.sub == "shake":
                lat["shake"].append(ev[0][0])
        else:
            none_seconds += t.ts[-1]
            none_events.update(kinds)
    out = {k: {"trials": v[0], "detected_right": v[1], "wrong_or_extra_event": v[2]} for k, v in res.items()}
    out["none_seconds"] = round(none_seconds, 1)
    out["false_events_per_minute"] = round(sum(none_events.values()) / max(none_seconds, 1e-9) * 60, 2)
    out["false_events"] = dict(none_events)
    out["latency_s"] = {k: (round(float(np.median(v)), 2) if v else None) for k, v in lat.items()}
    return out


def md_table(name, rep):
    L = [f"**{name}**", "", "| class | precision | recall | F1 |", "|---|---|---|---|"]
    L += [f"| {c} | {rep['precision'][c]:.2f} | {rep['recall'][c]:.2f} | {rep['f1'][c]:.2f} |" for c in CLASSES]
    L += ["", "Confusion matrix (rows: true, columns: predicted; " + ", ".join(CLASSES) + ")", "", "```"]
    L += ["  ".join(f"{v:5d}" for v in row) for row in rep["confusion"]] + ["```", ""]
    L.append("False alarms (share of windows from these 'none' recordings that were called click or shake): " +
             ", ".join(f"{k} {v:.1%}" for k, v in rep["false_alarm_rate_by_none_kind"].items()) + "\n")
    return "\n".join(L)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", default=str(ROOT / "data" / "gestures"))
    ap.add_argument("--out", default=str(ROOT / "models"))
    ap.add_argument("--test-frac", type=float, default=0.3)
    ap.add_argument("--holdout-person", default="")
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--small-k", type=int, default=4, help="features the optimised (reduced-feature) tree may use")
    a = ap.parse_args()

    trials = load_trials(a.data)
    if len(trials) < 20:
        sys.exit(f"only {len(trials)} trials in {a.data}: record more first (uv run record --person NAME)")
    test_idx = split(trials, a.test_frac, a.seed, a.holdout_person)
    X, y, g, sub, skipped = build(trials)
    te = np.isin(g, list(test_idx))
    print(f"{len(trials)} trials ({len(test_idx)} held out for testing), {len(y)} windows, classes {dict(Counter(y))}")
    for f in skipped:
        print("  skipped (no clear single click):", f)

    # depth by cross-validation, on training trials only
    Xtr, ytr, gtr = X[~te], y[~te], g[~te]
    cv = {}
    for depth in (2, 3, 4, 5, 6, 8):
        s = []
        for a_, b_ in GroupKFold(n_splits=min(5, len(set(gtr)))).split(Xtr, ytr, gtr):
            m = DecisionTreeClassifier(max_depth=depth, min_samples_leaf=5, class_weight="balanced", random_state=a.seed).fit(Xtr[a_], ytr[a_])
            s.append(f1_score(ytr[b_], m.predict(Xtr[b_]), average="macro", labels=CLASSES, zero_division=0))
        cv[depth] = float(np.mean(s))
    depth = max(cv, key=lambda d: (round(cv[d], 3), -d))             # the shallowest among near ties
    print("cross-validated macro F1 by depth:", {d: round(v, 3) for d, v in cv.items()}, "-> depth", depth)

    tree = DecisionTreeClassifier(max_depth=depth, min_samples_leaf=5, class_weight="balanced", random_state=a.seed).fit(Xtr, ytr)
    rule = fit_rule(Xtr, ytr)
    tree_model = Model(model_dict("tree", nodes=tree_json(tree)))
    rule_model = Model(model_dict("rule", rule=rule))
    test_trials = [trials[i] for i in sorted(test_idx)]
    order = [int(i) for i in np.argsort(-tree.feature_importances_)]
    k = max(1, min(a.small_k, len(order)))
    small, cols = small_tree(Xtr, ytr, depth, k, a.seed, order)
    small_model = Model(model_dict("tree", nodes=remap(tree_json(small), cols)))
    reports = {"tree": window_report(y[te], tree.predict(X[te]), sub[te]), "rule": window_report(y[te], rule_predict(X[te], rule), sub[te]),
               "small": window_report(y[te], small.predict(X[te][:, cols]), sub[te])}
    events = {"tree": event_report(tree_model, test_trials), "rule": event_report(rule_model, test_trials), "small": event_report(small_model, test_trials)}

    imp = sorted(zip(FEATURES, tree.feature_importances_), key=lambda p: -p[1])
    # the model that is used: the same settings, trained on every trial
    final = DecisionTreeClassifier(max_depth=depth, min_samples_leaf=5, class_weight="balanced", random_state=a.seed).fit(X, y)
    meta = {"trained": datetime.now().isoformat(timespec="seconds"), "trials": len(trials), "windows": int(len(y)), "depth": depth,
            "people": sorted({t.person for t in trials}), "tested_on": "held-out person " + a.holdout_person if a.holdout_person else f"{len(test_idx)} held-out trials",
            "test_macro_f1": reports["tree"]["macro_f1"]}
    final_small, cols_all = small_tree(X, y, depth, k, a.seed, order)
    small_meta = {**meta, "features_used": [FEATURES[i] for i in cols], "test_macro_f1": reports["small"]["macro_f1"]}
    out = Path(a.out); out.mkdir(exist_ok=True)
    (out / "gesture_small.json").write_text(json.dumps(model_dict("tree", nodes=remap(tree_json(final_small), cols_all), meta=small_meta), separators=(",", ":")))
    (out / "gesture.json").write_text(json.dumps(model_dict("tree", nodes=tree_json(final), meta=meta), separators=(",", ":")))
    (out / "gesture_rule.json").write_text(json.dumps(model_dict("rule", rule=rule, meta=meta), indent=1))
    (out / "report.json").write_text(json.dumps({"meta": meta, "cv_macro_f1": cv, "windows": reports, "events": events, "rule": rule,
                                                 "feature_importance": dict(imp)}, indent=1))

    L = ["# Shake and click classifier: results", "", f"Trained {meta['trained']} on {len(trials)} recorded trials from {', '.join(meta['people'])}; "
         f"tested on {meta['tested_on']}. Tree depth {depth} (chosen by cross-validation on training trials only).", ""]
    L += ["## Per window (1 s of motion, a decision every 0.1 s)", "", md_table("Decision tree", reports["tree"]), md_table("Hand-set rule", reports["rule"]),
          md_table(f"Reduced-feature tree ({k} features: {', '.join(FEATURES[i] for i in cols)})", reports["small"]),
          "## Per event (what Pi B would really send, with confirmation and grace period)", "",
          "| | tree | rule | reduced tree |", "|---|---|---|---|"]
    E = events
    for kind in ("click", "shake"):
        L.append(f"| {kind} trials found exactly right | " + " | ".join(f"{E[m][kind]['detected_right']}/{E[m][kind]['trials']}" for m in ("tree", "rule", "small")) + " |")
    L += [f"| false events per minute of 'none' motion ({E['tree']['none_seconds']} s tested) | " + " | ".join(str(E[m]['false_events_per_minute']) for m in ("tree", "rule", "small")) + " |",
          "| median delay, click (from the swing) | " + " | ".join(f"{E[m]['latency_s']['click']} s" for m in ("tree", "rule", "small")) + " |",
          "| median delay, shake (from the start of the trial) | " + " | ".join(f"{E[m]['latency_s']['shake']} s" for m in ("tree", "rule", "small")) + " |", "",
          "## What the tree looks at", "", ", ".join(f"{n} {v:.2f}" for n, v in imp if v > 0.005), "", "Rule thresholds found: " + json.dumps(rule), ""]
    (out / "report.md").write_text("\n".join(L))
    print("\n".join(L))
    print(f"wrote {out}/gesture.json, gesture_rule.json, gesture_small.json, report.md, report.json")


if __name__ == "__main__":
    main()
