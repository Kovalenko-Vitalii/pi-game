# Sumo: a small game, a DQN agent, and how we test it

A round platform, two discs, one winner. A neural network learns to play the game by trial and error. This README explains the game, the agent, and how we check that the agent is any good.

## The game

- Two discs (you and the opponent) start opposite each other on a round platform.
- Each disc can push in one of 8 directions, or stay still.
- After 4 seconds the platform starts to shrink.
- A disc loses when its **centre** leaves the platform. The other disc wins the round.
- If both fall at once, or 60 seconds pass, the round is a draw.

Numbers (platform size, push strength, friction and so on) are in `config.json`. They match the browser game, minus the brace move.

## The environment (`sumo_env.py`)

This wraps the game in Gymnasium's standard shape, so any learning code can use it.

| | |
|---|---|
| **What the agent sees** | 9 numbers: its own position and speed, the opponent's position and speed, and the current platform radius. All scaled to roughly -1 to 1. |
| **What the agent does** | One of 9 choices: stay, or push in one of 8 directions. |
| **Reward** | +1 for winning a round, -1 for losing, 0 for a draw. Nothing in between. |
| **One episode** | One round. |
| **Timing** | The game runs 60 steps per second. The agent chooses an action every 4 steps (about 15 decisions per second) and holds it. |
| **The opponent** | A simple charger that heads straight for you with some random wobble. You can pass in your own opponent function. |

The agent always plays side 0. The view is flipped for the opponent, so one network could play either side.

## The agent (`sumo_agent.py`)

It uses **DQN** (Deep Q-Network). In simple terms:

1. **A Q-value is a score.** For the current situation, the network gives each of the 9 actions a score for "how good is this for winning, in the long run".
2. **Acting.** The agent normally picks the highest-scoring action.
3. **Exploring.** To discover new things, it sometimes picks a random action instead. This chance is called epsilon. It starts at 100% and falls to 5%.
4. **Remembering.** Every step is saved in a memory. The network learns from random batches of old steps, not just the latest one, which keeps learning stable.
5. **Learning.** The network is nudged so its score for an action matches "the reward I got, plus the best score of the next situation". A second, slowly updated copy of the network provides that target. This also stabilises learning.
6. **Discount.** Rewards that arrive sooner count a little more than later ones (0.99 per decision).

The network is small: 9 inputs, two layers of 64, 9 outputs. `export()` writes it to a JSON file for the browser game.

## Validation: how we know it works

Training win rates are misleading because the agent is still exploring randomly. So we test separately:

- **Greedy play.** No random moves. The agent always takes its best-scoring action.
- **Many rounds.** 500 test episodes. We count wins, losses and draws.
- **Same rounds for every comparison.** Each test episode has a fixed start position and opponent wobble, so a changed agent plays exactly the same rounds as the original.
- **Read the result with care.** With 500 rounds, a win rate is only accurate to about 3 to 4 points. A single training run is one sample; another run can score noticeably differently.

A random agent wins about 10% against this opponent. The trained agent wins roughly 80 to 95% in our runs, depending on the run.

## Making the network smaller (`sumo.ipynb`)

The notebook trains the agent, validates it, then tries two ways to shrink it:

- **Pruning:** set the smallest weights to zero.
- **Quantisation:** round weights to fewer bits (8, 6, 4, 2). This is simulated, so it shows the effect on play, not a real speed-up.

Nothing is retrained afterwards. The notebook has charts for training progress and for the results below. Win rate over the same 500 rounds, from the saved run:

| Variant | Wins |
|---|---|
| Original (float32) | 90.2% |
| Prune 30% | 83.8% |
| Prune 50% | 70.8% |
| Prune 70% | 22.8% |
| Prune 90% | 3.0% |
| int8 | 89.2% |
| int6 | 56.6% |
| int4 | 24.4% |
| int2 | 0.6% |

Light shrinking (int8, 30% pruning) is safe-ish. Going further breaks the agent, because the original network barely prefers its best action over the next best (median gap 0.002), so small weight changes flip its choices. This network is tiny (about 21 KB), so shrinking it gains nothing on a Raspberry Pi. We keep it as a documented negative result. Several runs gave the same overall pattern but different exact numbers, so read the notes at the end of the notebook before quoting a figure.

## Playing against it

The last section of the notebook runs the game in your browser, with you against the trained agent. Run the cell, click the game, and use the arrow keys or WASD. The JavaScript uses the same numbers as `sumo_env.py` and the network exported to `sumo_dqn.json`, so no Python is needed while you play. The same page is saved as `sumo_play.html`.

## Files

| File | What it is |
|---|---|
| `config.json` | Game numbers |
| `sumo_env.py` | The game as a Gymnasium environment |
| `sumo_agent.py` | The DQN agent: train, validate, export |
| `sumo.ipynb` | Training, validation, pruning, quantisation, charts, notes, play-against-it cell |

## Running it

```
uv add torch matplotlib   # needed by the agent and the charts; not in pyproject.toml yet
uv run jupyter lab    # or open sumo.ipynb in your editor and select the .venv kernel
```

Training 3,000 episodes took about 1 to 2 minutes on a laptop-class CPU in our test.

## Known limits

- The opponent is weak and the agent has only learned to beat it. It has not been tested against other styles.
- One trained network per run, and runs vary.
- Pruning and quantisation were not followed by retraining. Fine-tuning would likely recover some of the lost strength.
- The browser game has to be updated to read this 9-number observation and 9 actions. Its current loader expects the older 13-number, 18-action version with brace.
