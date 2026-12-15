"""Runs the whole recorded-data -> trained model -> detector chain on SYNTHETIC trials, to prove the code works.
The model that is shipped is trained only on data recorded on the Sense HAT."""
import json
import random
import sys

import pytest

pytest.importorskip("sklearn")
from controller.gesture import Detector, Model            # noqa: E402
from controller.recorder import save_trial                # noqa: E402
from synth import make                                    # noqa: E402


def test_train_then_detect(tmp_path, monkeypatch):
    r, n = random.Random(1), 0
    for sub, count in (("click", 16), ("shake", 12), ("idle", 6), ("steer", 12), ("bump", 12), ("press", 8)):
        for _ in range(count):
            n += 1
            kw = {"click": dict(amp=r.uniform(0.7, 1.5), at=r.uniform(0.8, 2.0)), "shake": dict(amp=r.uniform(0.6, 1.4), freq=r.uniform(2.5, 5)),
                  "bump": dict(at=r.uniform(0.5, 2))}.get(sub, {})
            save_trial(tmp_path / "d", f"{n:03d}_{sub}.csv", sub, "ab"[n % 2], "s", make("idle" if sub in ("press",) else sub, seed=n, **kw))
    sys.path.insert(0, str(__import__("pathlib").Path(__file__).parents[1] / "ml"))
    import train
    monkeypatch.setattr(sys, "argv", ["train", "--data", str(tmp_path / "d"), "--out", str(tmp_path / "m")])
    train.main()
    m = Model.load(tmp_path / "m" / "gesture.json")
    assert (tmp_path / "m" / "report.md").exists()
    d, got = Detector(m), []
    ts, xs, ys, zs = make("shake", seed=999)
    for a in zip(ts, xs, ys, zs):
        e = d.feed(*a)
        if e:
            got.append(e[0])
    assert got == ["shake"]
    assert json.loads((tmp_path / "m" / "report.json").read_text())["windows"]["tree"]["recall"]["shake"] > 0.9
    small = Model.load(tmp_path / "m" / "gesture_small.json")          # the optimised variant: a tree that uses at most 4 features
    used = {n["f"] for n in small.nodes if "f" in n}
    assert 1 <= len(used) <= 4
    assert json.loads((tmp_path / "m" / "report.json").read_text())["windows"]["small"]["recall"]["shake"] > 0.8
