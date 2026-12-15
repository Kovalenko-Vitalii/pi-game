# Messaging benchmark, 20261215T231037Z

Sender: Linux-6.18.65+rpt-rpi-v8-aarch64-with-glibc2.41, Python 3.13.5, paho-mqtt 2.2.0. Broker/echo: 192.168.30.111:1883. 3 independent runs x 200 messages per condition, 1 message(s) in flight, sender-side time.monotonic() only. Payload: generated placeholder (no recordings found).

| condition | payload (bytes) | median latency (ms) | p95 latency (ms) | throughput, median (range) msg/s | missing | duplicates | sent |
|---|---|---|---|---|---|---|---|
| QoS 0, raw | 1956 | 6.06 | 12.66 | 66 (53 to 81) | 0 | 0 | 600 |
| QoS 1, raw | 1956 | 62.45 | 543.08 | 9 (8 to 10) | 0 | 0 | 600 |
| QoS 0, derived | 228 | 5.74 | 11.05 | 79 (78 to 91) | 0 | 0 | 600 |
| QoS 1, derived | 228 | 61.00 | 520.80 | 10 (10 to 11) | 0 | 0 | 600 |
