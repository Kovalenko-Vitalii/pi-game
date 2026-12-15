# Messaging benchmark, 20261215T233106Z

Sender: Linux-6.18.65+rpt-rpi-v8-aarch64-with-glibc2.41, Python 3.13.5, paho-mqtt 2.2.0. Broker/echo: 192.168.30.111:1883. 3 independent runs x 200 messages per condition, 1 message(s) in flight, sender-side time.monotonic() only. Payload: recorded trial filip_20261215-145446_001_shake.csv.

| condition | payload (bytes) | median latency (ms) | p95 latency (ms) | throughput, median (range) msg/s | missing | duplicates | sent |
|---|---|---|---|---|---|---|---|
| QoS 0, raw | 1920 | 6.15 | 13.52 | 82 (74 to 101) | 0 | 0 | 600 |
| QoS 1, raw | 1920 | 62.22 | 535.08 | 9 (9 to 10) | 0 | 0 | 600 |
| QoS 0, derived | 226 | 5.87 | 12.08 | 77 (76 to 111) | 0 | 0 | 600 |
| QoS 1, derived | 226 | 61.55 | 542.83 | 8 (8 to 10) | 0 | 0 | 600 |
