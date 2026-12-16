# Shrinking sumo_dqn_hard_50k.json

Win rate over 500 fixed test rounds, no retraining.

| version | against Hard | against the charger |
|---|---|---|
| original | 55.4% | 84.2% |
| prune 30% | 1.6% | 31.0% |
| prune 50% | 0.0% | 0.8% |
| prune 70% | 0.0% | 0.0% |
| prune 90% | 0.0% | 0.0% |
| int8 | 45.4% | 84.0% |
| int6 | 16.4% | 73.2% |
| int4 | 0.0% | 0.0% |
| int2 | 0.0% | 1.0% |
