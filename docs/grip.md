# How to hold Pi B

The Sense HAT controller is held in **both hands**, LED side up, like a small game pad.

```
              far from you  =  UP
        ┌────────────────────────────┐
        │ ::::::::: 40-pin header :::│╲
        │  ┌──────────┐              │ ┃ Ethernet
        │  │ 8 x 8    │  sensors     │ ┃ USB
 LEFT   │  │ LEDs     │              │ ┃ USB        RIGHT = ports edge
        │  └──────────┘              │ ┃
        │ (L thumb)          (stick) │╱   <- right thumb
        └────────────────────────────┘
              nearest you  =  DOWN
```

- **Up** is the edge with the 40-pin header, away from you. **Right** is the edge where the Pi's Ethernet and USB ports are.
- **Left thumb** rests under the bottom left corner, **right thumb** is on the joystick at the bottom right, fingers behind the board.
- The stick is the only button: tap = fire (Shooter) or shockwave (Balance), hold for 2 s = pause. The menus use the stick too.
- Steering is marble-style: tip the board toward the way you want to go, so tip the far (header) edge down to go up, and the
  ports edge down to go right.
- `uv run controller --calibrate` is done in this grip. It lights the top row (the header edge), then the right column (the
  ports edge), and you press the stick to say "ready".
