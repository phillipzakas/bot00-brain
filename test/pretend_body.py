"""A robot body without hardware: the real wheel and flip program and the real brain link, on a computer.
python3 pretend_body.py <folder with the body's firmware> <port> <key>"""
import asyncio
import json
import sys
import time
import types

sys.path.insert(0, sys.argv[1])
import demo_config as cfg
from brain_link import run
from motion import Motion
from radar import Scan
from web import Web

wheels, servos = {}, {}


async def main():
    m = Motion(cfg, wheels.__setitem__, servos.__setitem__)
    m.scan = Scan(cfg)
    person = bytes.fromhex("aaff0300" + "5882" + "a486" + "0080" + "6801" + "00" * 16 + "55cc")      # 0.6 m right, 1.7 m ahead
    web = Web(m, time.monotonic, lambda d: None)
    link = asyncio.create_task(run(web, types.SimpleNamespace(BRAIN_HOST="127.0.0.1", BRAIN_PORT=int(sys.argv[2]), BODY_KEY=sys.argv[3])))
    seen, last = None, time.monotonic()
    while not link.done():
        t = time.monotonic()
        m.tick(t, t - last)
        m.scan.radar.feed(person, t)
        m.scan.tick(t, any(m.now.values()))
        last = t
        now = {"wheels": {k: round(v, 2) for k, v in wheels.items()}, "angle": round(m.angle)}
        if now != seen:
            seen = now
            print(json.dumps(now), flush=True)
        await asyncio.sleep(.02)

asyncio.run(main())
