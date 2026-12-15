"""Features of one window of accelerometer samples (in g). Pure Python, so the exact same code runs while training on a laptop
and while detecting on Pi B (no numpy needed there).

Idea: take away the slow part (gravity and deliberate tilting, which the game uses to steer), then look at the quick swings that
are left. A click is one quick swing up and down, a shake is several. Everything else (steering, a press of the stick, putting the
board down) should look like neither.
"""
from __future__ import annotations

import math
from bisect import bisect_left, bisect_right

WINDOW = 1.0        # seconds of samples one decision looks at
HP_SPAN = 0.3       # the slow part is a moving average this long; subtracting it leaves the quick swings
PEAK_THR = 0.3      # g: a swing (a half cycle) smaller than this does not count as a peak
MIN_PEAK_S = 0.03   # a swing shorter than this is noise

FEATURES = [
    "std_hp",          # g, spread of the quick part (the busiest axis)
    "rms_mag",         # g, root mean square of the quick part over all axes
    "mag_max",         # g, the biggest quick acceleration
    "n_peaks",         # swings on the busiest axis (a click is 1 to 3, a shake is more)
    "peak_max",        # g, the biggest swing
    "peak_mean",       # g, the average swing
    "peak_interval",   # s, median time between swings (0 with fewer than two)
    "first_peak_pos",  # 0..1, where the first swing is in the window (1 when there is none)
    "quiet_tail",      # s, how long it has been calm since the last swing (a click is only sure once this is long enough)
    "z_share",         # 0..1, share of the quick energy on the axis pointing out of the board
    "drift",           # g, how far the slow part moved from the start to the end of the window (steering has a lot)
]
IDX = {n: i for i, n in enumerate(FEATURES)}


def highpass(ts, v, span=HP_SPAN):
    """v minus its moving average over `span` seconds (centred). ts must be increasing."""
    n = len(v)
    pre = [0.0]
    for x in v:
        pre.append(pre[-1] + x)
    half = span / 2
    out = []
    for i in range(n):
        a = bisect_left(ts, ts[i] - half, 0, i + 1)
        b = bisect_right(ts, ts[i] + half, i, n)
        out.append(v[i] - (pre[b] - pre[a]) / (b - a))
    return out


def find_peaks(ts, v, thr=PEAK_THR):
    """Half cycles of v (a run with one sign) whose biggest value is at least thr -> [(time, size)]."""
    peaks = []
    sign, big, big_t, start = 0, 0.0, 0.0, 0.0
    for t, x in zip(ts, v):
        s = 1 if x > 0 else -1 if x < 0 else sign
        if s != sign:
            if sign and big >= thr and t - start >= MIN_PEAK_S:
                peaks.append((big_t, big))
            sign, big, big_t, start = s, abs(x), t, t
        elif abs(x) > big:
            big, big_t = abs(x), t
    if sign and big >= thr and ts[-1] - start >= MIN_PEAK_S:
        peaks.append((big_t, big))
    return peaks


def busiest_axis(hp):
    var = [sum(x * x for x in h) / len(h) for h in hp]
    return max(range(3), key=lambda i: var[i]), var


def window_features(ts, xs, ys, zs):
    """-> list of floats in the order of FEATURES. ts: seconds, increasing; xs, ys, zs: g."""
    n = len(ts)
    dur = ts[-1] - ts[0] if n > 1 else 0.0
    calm = [0.0] * len(FEATURES)
    calm[IDX["first_peak_pos"]] = 1.0
    calm[IDX["quiet_tail"]] = dur
    if n < 20 or dur < 0.5 * WINDOW:
        return calm
    hp = [highpass(ts, v) for v in (xs, ys, zs)]
    dom, var = busiest_axis(hp)
    total = sum(var) or 1e-12
    mag = [math.sqrt(a * a + b * b + c * c) for a, b, c in zip(*hp)]
    peaks = find_peaks(ts, hp[dom])
    amps = [p[1] for p in peaks]
    gaps = sorted(b[0] - a[0] for a, b in zip(peaks, peaks[1:]))
    a = bisect_right(ts, ts[0] + 0.25)
    b = bisect_left(ts, ts[-1] - 0.25)
    drift = max(abs(sum(v[b:]) / max(1, n - b) - sum(v[:a]) / max(1, a)) for v in (xs, ys, zs))
    f = calm[:]
    f[IDX["std_hp"]] = math.sqrt(max(var))
    f[IDX["rms_mag"]] = math.sqrt(sum(m * m for m in mag) / n)
    f[IDX["mag_max"]] = max(mag)
    f[IDX["n_peaks"]] = float(len(peaks))
    if peaks:
        f[IDX["peak_max"]] = max(amps)
        f[IDX["peak_mean"]] = sum(amps) / len(amps)
        f[IDX["first_peak_pos"]] = (peaks[0][0] - ts[0]) / dur
        f[IDX["quiet_tail"]] = ts[-1] - peaks[-1][0]
    if gaps:
        f[IDX["peak_interval"]] = gaps[len(gaps) // 2]
    f[IDX["z_share"]] = var[2] / total
    f[IDX["drift"]] = drift
    return f
