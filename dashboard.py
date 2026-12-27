from datetime import datetime, timedelta, timezone
from pathlib import Path
import json
import math
import time

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

root = Path(__file__).parent
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
app.mount("/assets", StaticFiles(directory=root / "dist"), name="assets")
ist = timezone(timedelta(hours=5, minutes=30))


@app.get("/")
def index():
    return FileResponse(root / "index.html")


def session():
    today = datetime.now(ist).date()
    series = {"NIFTY": [], "SENSEX": []}
    for path in sorted((root / "archive").glob("*.jsonl")):
        if not path.stem.isdecimal() or path.stat().st_mtime < time.time() - 86400:
            continue
        with path.open() as stream:
            for line in stream:
                try:
                    event = json.loads(line)
                    if event["accepted"] is not True:
                        continue
                    tick = event["message"]
                    stamp = int(tick["last_trade_time"])
                    price = float(tick["last_traded_price"])
                    name = {"nse_cm": "NIFTY", "bse_cm": "SENSEX"}[event["segment"]]
                    if datetime.fromtimestamp(stamp, ist).date() == today and math.isfinite(price) and price > 0:
                        series[name].append((stamp, price))
                except (KeyError, ValueError, TypeError, OverflowError, OSError):
                    continue
    return series


@app.get("/api/status")
def status():
    now = datetime.now(ist)
    minute = now.hour * 60 + now.minute
    result = {}
    for symbol, ticks in session().items():
        bars = {}
        for stamp, price in sorted(set(ticks)):
            start = stamp // 60 * 60
            bar = bars.setdefault(start, dict(time=start, open=price, high=price, low=price))
            bar.update(high=max(price, bar["high"]), low=min(price, bar["low"]), close=price)
        result[symbol] = dict(bars=list(bars.values()), last=max(ticks)[0] if ticks else None)
    return dict(indices=result, closed=now.weekday() >= 5 or not 555 <= minute < 930,
                configured=(root / ".env").is_file(), now=now.timestamp())
