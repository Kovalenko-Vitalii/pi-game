"""Turns Sense HAT joystick events (pressed / released per direction) into a held state. Pure, no hardware."""
from __future__ import annotations


class JoyState:
    def __init__(self):
        self.held: set[str] = set()

    def apply(self, direction: str, action: str):
        if action == "pressed":
            self.held.add(direction)
        elif action == "released":
            self.held.discard(direction)
        # "held" repeats are ignored: we already know it is down

    @property
    def value(self) -> tuple[int, int, bool]:
        x = ("right" in self.held) - ("left" in self.held)
        y = ("down" in self.held) - ("up" in self.held)
        return x, y, "middle" in self.held
