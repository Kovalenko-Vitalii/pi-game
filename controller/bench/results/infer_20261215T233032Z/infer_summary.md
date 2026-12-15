# Inference latency, 20261215T233032Z

Machine: Linux-6.18.65+rpt-rpi-v8-aarch64-with-glibc2.41 / aarch64, Python 3.13.5. 200 consecutive calls x 3 runs per model, time.monotonic_ns(); one call = features of a 1 s window + prediction. Windows: 172 recorded trials from data/gestures. Peak memory of this process: 26 MB (includes Python itself).

| model | run | calls | median (ms) | p95 (ms) | max (ms) |
|---|---|---|---|---|---|
| rule (baseline) | 1 | 200 | 0.5116 | 0.5792 | 0.7169 |
| rule (baseline) | 2 | 200 | 0.5160 | 0.5733 | 0.6560 |
| rule (baseline) | 3 | 200 | 0.5131 | 0.5537 | 0.6506 |
| rule (baseline) | all | 600 | 0.5137 | 0.5650 | 0.7169 |
| tree (trained) | 1 | 200 | 0.5135 | 0.5309 | 0.5424 |
| tree (trained) | 2 | 200 | 0.5244 | 0.6149 | 0.7937 |
| tree (trained) | 3 | 200 | 0.5156 | 0.5341 | 0.5423 |
| tree (trained) | all | 600 | 0.5169 | 0.5626 | 0.7937 |
| reduced tree (optimised) | 1 | 200 | 0.5201 | 0.5349 | 0.5480 |
| reduced tree (optimised) | 2 | 200 | 0.5189 | 0.5360 | 0.5469 |
| reduced tree (optimised) | 3 | 200 | 0.5138 | 0.5308 | 0.6128 |
| reduced tree (optimised) | all | 600 | 0.5181 | 0.5349 | 0.6128 |
