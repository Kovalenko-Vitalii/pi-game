"""Run:  uv run controller --broker-host <Pi A or laptop>            (on Pi B, with the Sense HAT)
         uv run controller --sim                                     (laptop, no hardware)"""
from __future__ import annotations

import logging
import signal
import threading
import time
from pathlib import Path

import paho.mqtt.client as mqtt

from . import config as cfg
from .gesture import load_detector
from .hat import SenseHatDevice, SimDevice
from .messages import TOPIC, event_message, state_message, status_message
from .tilt import Orientation, TiltMapper

log = logging.getLogger("controller")
ORIENTATION_FILE = Path(__file__).resolve().parents[2] / "orientation.json"
HEARTBEAT = 0.1          # seconds: send at least this often, so the game knows we are alive
EPS = 0.01               # smaller tilt changes are not worth a message


def main(argv=None):
    c = cfg.parse(argv)
    logging.basicConfig(level=logging.DEBUG if c.verbose else logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    stop = threading.Event()
    signal.signal(signal.SIGINT, lambda *_: stop.set())
    signal.signal(signal.SIGTERM, lambda *_: stop.set())

    dev = SimDevice() if c.sim else SenseHatDevice()
    orient_file = Path(c.orientation) if c.orientation else ORIENTATION_FILE
    if c.calibrate:
        from .calibrate import CalibrationError, calibrate
        from .recorder import wait_for_start
        wait = wait_for_start(dev)

        def ask(text):
            print("\n" + text + "\nPress Enter (or the stick) when ready.")
            wait()
        try:
            o = calibrate(dev, ask)
        except CalibrationError as e:
            raise SystemExit(f"Calibration failed: {e}")
        finally:
            dev.close()
        o.save(orient_file)
        print(f"\nSaved to {orient_file}: {o.to_dict()}\nStart the controller normally; the LED dot now moves toward the edge you tip down.")
        return
    orient = Orientation.load(orient_file)
    log.info("orientation: %s%s", orient.to_dict(), "" if orient_file.exists() else "  (default; run --calibrate once)")
    mapper = TiltMapper(c.full_deg, c.dead_deg, flip_x=c.flip_x, flip_y=c.flip_y, swap=c.swap)

    connected = threading.Event()
    cl = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="controller")
    cl.will_set(TOPIC + "/status", status_message("offline"), qos=1, retain=True)

    def on_connect(client, userdata, flags, rc, props=None):
        log.info("MQTT connected (%s)", rc)
        client.publish(TOPIC + "/status", status_message("online", dev.name), qos=1, retain=True)
        connected.set()

    cl.on_connect = on_connect
    cl.on_disconnect = lambda *a: (log.warning("MQTT disconnected"), connected.clear())
    cl.reconnect_delay_set(1, 10)
    cl.connect_async(c.broker_host, c.broker_port, keepalive=15)
    cl.loop_start()
    log.info("%s -> %s:%d  (%s)", dev.name, c.broker_host, c.broker_port, TOPIC)

    detector = None if (c.no_gesture or c.sim) else load_detector(c.gesture_model or None)
    log.info("shake and click: %s", "on" if detector else "off (no model in models/gesture.json; record and train one, see ml/README.md)")

    # The IMU is read in its own thread at about 100 Hz: the gesture detector needs that, the 30 Hz loop below only uses the latest sample.
    latest = [0.0, 0.0, 1.0]

    def sampler():
        while not stop.is_set():
            ax, ay, az = dev.read_accel()
            latest[:] = ax, ay, az
            ev = detector.feed(time.monotonic(), ax, ay, az) if detector else None
            if ev:
                cl.publish(TOPIC + "/event", event_message(ev[0], ev[1]), qos=1)
                log.info("%s (%.2f)", ev[0], ev[1])

    threading.Thread(target=sampler, daemon=True, name="sampler").start()

    seq, last, last_t, last_shake, n, t_stat = 0, None, 0.0, time.monotonic(), 0, time.monotonic()
    dt = 1.0 / c.hz
    try:
        while not stop.is_set():
            t0 = time.monotonic()
            ax, ay, az = latest
            joy = dev.read_joy()
            tx, ty = mapper.update(*orient.apply(ax, ay, az))
            cur = (joy, round(tx / EPS), round(ty / EPS))
            if cur != last or t0 - last_t >= HEARTBEAT:
                seq += 1
                cl.publish(TOPIC + "/state", state_message(seq, joy, (tx, ty)), qos=0)
                last, last_t, n = cur, t0, n + 1
            if c.sim and c.sim_shake and t0 - last_shake >= 20:
                last_shake = t0
                cl.publish(TOPIC + "/event", event_message("shake", 0.95), qos=1)
                log.info("simulated shake")
            dev.show(tx, ty, connected.is_set())
            if c.verbose and t0 - t_stat >= 2:
                log.debug("%.0f msg/s  tilt %.2f %.2f  joy %s", n / (t0 - t_stat), tx, ty, joy)
                n, t_stat = 0, t0
            time.sleep(max(0.0, dt - (time.monotonic() - t0)))
    finally:
        try:
            cl.publish(TOPIC + "/status", status_message("offline"), qos=1, retain=True).wait_for_publish(timeout=1)
        except RuntimeError:
            pass                                  # the broker was not reachable: nothing to tell it
        cl.loop_stop(); cl.disconnect(); dev.close()


if __name__ == "__main__":
    main()
