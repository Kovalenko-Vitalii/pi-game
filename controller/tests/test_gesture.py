import csv

from controller.dataset import check_trial, click_time, windows, Trial, load_trials
from controller.features import FEATURES, IDX, window_features
from controller.gesture import Detector, Model
from controller.recorder import make_plan, run_session
from synth import make


def feats(kind, **kw):
    ts, xs, ys, zs = make(kind, **kw)
    a = [i for i, t in enumerate(ts) if 0.5 <= t < 1.5]
    return window_features([ts[i] for i in a], [xs[i] for i in a], [ys[i] for i in a], [zs[i] for i in a])


def events(model, kind, **kw):
    d = Detector(model)
    ts, xs, ys, zs = make(kind, **kw)
    out = []
    for t, x, y, z in zip(ts, xs, ys, zs):
        e = d.feed(t, x, y, z)
        if e:
            out.append((round(t, 2), e[0]))
    return out


RULE = Model({"kind": "rule", "features": FEATURES})


def test_features_tell_the_motions_apart():
    shake, click, steer = feats("shake"), feats("click"), feats("steer")
    assert shake[IDX["n_peaks"]] >= 4
    assert 1 <= click[IDX["n_peaks"]] <= 3 and click[IDX["peak_max"]] > 0.8
    assert steer[IDX["n_peaks"]] == 0                      # slow tilting is not a swing
    assert steer[IDX["drift"]] > click[IDX["drift"]]


def test_rule_detector_streams():
    assert events(RULE, "click") and all(k == "click" for _, k in events(RULE, "click")) and len(events(RULE, "click")) == 1
    sh = events(RULE, "shake")
    assert len(sh) == 1 and sh[0][1] == "shake"            # one shake is one event, not a stream
    assert events(RULE, "steer") == [] and events(RULE, "bump") == []


def test_cooldown_and_rearm():
    d = Detector(RULE, cooldown=1.0)
    ts, xs, ys, zs = make("shake", seconds=6)
    n = sum(1 for t, x, y, z in zip(ts, xs, ys, zs) if d.feed(t, x, y, z))
    assert n == 1                                          # still shaking: no second event until it has been calm


def test_tree_model_walks_the_nodes():
    tree = {"kind": "tree", "features": FEATURES, "classes": ["click", "none", "shake"],
            "nodes": [{"f": IDX["n_peaks"], "t": 3.5, "l": 1, "r": 2}, {"leaf": [0.0, 1.0, 0.0]}, {"leaf": [0.0, 0.1, 0.9]}]}
    m = Model(tree)
    assert m.predict(feats("shake")) == ("shake", 0.9)
    assert m.predict(feats("steer"))[0] == "none"


def test_old_model_with_other_features_is_refused():
    try:
        Model({"kind": "rule", "features": ["a"]})
        assert False
    except ValueError:
        pass


def test_check_trial_and_labelling():
    assert check_trial("click", *make("click")) is None
    assert "click" in check_trial("click", *make("steer"))
    assert check_trial("shake", *make("shake")) is None
    assert check_trial("shake", *make("click")) is not None
    ts, xs, ys, zs = make("click", at=1.2)
    assert abs(click_time(ts, xs, ys, zs) - 1.2) < 0.1
    w = windows(Trial("f", "click", "p", "s", ts, xs, ys, zs))
    labels = {round(s, 1): l for s, l, _ in w}
    assert labels[0.5] == "click" and labels[1.0] == "click" and labels[0.0] == "none" and labels[1.5] == "none"
    assert labels[0.4] == "none"                           # the click is in the last 0.25 s of this window: not sure yet
    assert labels[1.2] == "none"                           # the click has only just started in this window
    sw = windows(Trial("f", "shake", "p", "s", *make("shake")))
    assert sw[0][1] is None and sw[10][1] == "shake"       # the start of a shake is not used


def test_recorder_session_writes_manifest(tmp_path):
    class Dev:
        n = 0
        def read_accel(self):
            import time; time.sleep(0.005)
            ts, xs, ys, zs = make("shake", seconds=4, hz=200)
            Dev.n += 1; i = Dev.n % len(ts)
            return xs[i], ys[i], zs[i]
        def fill(self, rgb): pass
    plan = [("steer", 2), ("idle", 1)]
    run_session(Dev(), tmp_path, "me", plan, seconds=0.5, say=lambda *_: None, sleep=lambda s: None)
    rows = list(csv.DictReader(open(tmp_path / "manifest.csv")))
    assert [r["sub"] for r in rows] == ["steer", "steer", "idle"] and all(r["label"] == "none" for r in rows)
    assert len(load_trials(tmp_path)) == 3
    assert len(make_plan(2, seed=1)) == 12
