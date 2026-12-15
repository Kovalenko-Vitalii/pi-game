# Shake and click classifier: results

Trained 2026-12-15T23:27:29 on 172 recorded trials from filip; tested on 53 held-out trials. Tree depth 6 (chosen by cross-validation on training trials only).

## Per window (1 s of motion, a decision every 0.1 s)

**Decision tree**

| class | precision | recall | F1 |
|---|---|---|---|
| click | 0.80 | 1.00 | 0.89 |
| none | 1.00 | 0.97 | 0.99 |
| shake | 0.98 | 1.00 | 0.99 |

Confusion matrix (rows: true, columns: predicted; click, none, shake)

```
   74      0      0
   18    766      2
    0      0    120
```

False alarms (share of windows from these 'none' recordings that were called click or shake): bump 0.0%, idle 0.0%, press 0.0%, steer 0.0%

**Hand-set rule**

| class | precision | recall | F1 |
|---|---|---|---|
| click | 0.51 | 0.47 | 0.49 |
| none | 0.95 | 0.96 | 0.95 |
| shake | 1.00 | 1.00 | 1.00 |

Confusion matrix (rows: true, columns: predicted; click, none, shake)

```
   35     39      0
   33    753      0
    0      0    120
```

False alarms (share of windows from these 'none' recordings that were called click or shake): bump 5.5%, idle 0.0%, press 0.0%, steer 0.0%

**Reduced-feature tree (4 features: n_peaks, peak_max, z_share, first_peak_pos)**

| class | precision | recall | F1 |
|---|---|---|---|
| click | 0.76 | 1.00 | 0.87 |
| none | 1.00 | 0.97 | 0.98 |
| shake | 0.98 | 1.00 | 0.99 |

Confusion matrix (rows: true, columns: predicted; click, none, shake)

```
   74      0      0
   23    760      3
    0      0    120
```

False alarms (share of windows from these 'none' recordings that were called click or shake): bump 1.5%, idle 0.0%, press 0.0%, steer 0.0%

## Per event (what Pi B would really send, with confirmation and grace period)

| | tree | rule | reduced tree |
|---|---|---|---|
| click trials found exactly right | 12/12 | 12/12 | 12/12 |
| shake trials found exactly right | 6/10 | 10/10 | 6/10 |
| false events per minute of 'none' motion (92.7 s tested) | 0.0 | 1.29 | 0.0 |
| median delay, click (from the swing) | 0.37 s | 0.75 s | 0.37 s |
| median delay, shake (from the start of the trial) | 1.08 s | 1.19 s | 1.08 s |

## What the tree looks at

n_peaks 0.95, peak_max 0.03, z_share 0.01, first_peak_pos 0.01, quiet_tail 0.01

Rule thresholds found: {"shake_min_peaks": 6, "shake_min_mean": 0.3, "click_max_peaks": 4, "click_min_peak": 1.0, "click_min_tail": 0.25, "click_max_drift": 0.8}
