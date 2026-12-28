from datetime import date, datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
import json
import math
import time
import os
import httpx
from dotenv import load_dotenv
from kotak_feed import register
from pydantic import BaseModel, Field

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

root = Path(__file__).parent
data_dir = Path(os.environ.get("GAMMA_LAB_DATA", root))
load_dotenv(data_dir / ".env")
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
feed = register(app, data_dir / "archive")
app.mount("/assets", StaticFiles(directory=root / "dist"), name="assets")
ist = timezone(timedelta(hours=5, minutes=30))


@app.get("/")
def index():
    return FileResponse(root / "index.html")


@lru_cache(maxsize=64)
def records(path: Path, modified_ns: int):
    days = {}
    with path.open(encoding="utf-8", errors="replace") as stream:
        for line in stream:
            try:
                event = json.loads(line)
                if event["accepted"] is not True:
                    continue
                tick = event["message"]
                stamp = int(tick["last_trade_time"])
                price = float(tick["last_traded_price"])
                name = {"nse_cm": "NIFTY", "bse_cm": "SENSEX"}[event["segment"]]
                day = datetime.fromtimestamp(stamp, ist).date()
                if math.isfinite(price) and price > 0:
                    days.setdefault(day, []).append((name, stamp, price))
            except (KeyError, ValueError, TypeError, OverflowError, OSError):
                continue
    return days


def archives(day: date | None = None, recent=False):
    series = {"NIFTY": [], "SENSEX": []}
    available = set()
    for path in sorted((data_dir / "archive").glob("*.jsonl")):
        if not path.stem.isdecimal():
            continue
        stat = path.stat()
        if recent and stat.st_mtime < time.time()-86400:
            continue
        days = records(path, stat.st_mtime_ns)
        available.update(days)
        for name, stamp, price in days.get(day, []):
            series[name].append((stamp, price))
    return series, sorted(available, reverse=True)


def candles(series):
    result = {}
    for symbol, ticks in series.items():
        bars = {}
        for stamp, price in sorted(set(ticks)):
            start = stamp // 60 * 60
            bar = bars.setdefault(start, dict(time=start, open=price, high=price, low=price))
            bar.update(high=max(price, bar["high"]), low=min(price, bar["low"]), close=price)
        result[symbol] = dict(bars=list(bars.values()), last=max(ticks)[0] if ticks else None)
    return result


@app.get("/api/archive")
def archive(day: date | None = None):
    series, dates = archives(day)
    return dict(dates=dates, indices=candles(series))


@app.get("/api/gamma/{symbol}/session")
async def gamma_session(symbol: str, after: int = 0):
    window = feed.windows.get({"NIFTY":"nse_cm","SENSEX":"bse_cm"}.get(symbol))
    if not window:
        return []
    return [frame for key, frame in window.history.items() if key > after]


@app.get("/api/gamma/{symbol}")
async def gamma(symbol: str):
    window = feed.windows.get({"NIFTY":"nse_cm","SENSEX":"bse_cm"}.get(symbol))
    now = time.time()
    if not window:
        return dict(state=feed.state, rows=[], now=now)
    return dict(**window.snapshot(now),now=now)


@app.get("/api/status")
def status():
    now = datetime.now(ist)
    minute = now.hour * 60 + now.minute
    result = candles(archives(now.date(), recent=True)[0])
    return dict(indices=result, closed=now.weekday() >= 5 or not 555 <= minute < 930,
                kotak=feed.state, configured=feed.active(), now=now.timestamp())


class Question(BaseModel):
    prompt: str = Field(min_length=1, max_length=12000)


@app.post("/api/ask")
async def ask(body: Question, request: Request):
    if request.headers.get("origin") not in {"http://127.0.0.1:8000", "http://localhost:8000"}:
        raise HTTPException(403, "Local dashboard requests only.")
    key = os.getenv("ANTHROPIC_API_KEY")
    model = os.getenv("ANTHROPIC_MODEL")
    if not key or not model:
        raise HTTPException(503, "Set ANTHROPIC_API_KEY and ANTHROPIC_MODEL in .env and restart the server.")
    try:
        async with httpx.AsyncClient(timeout=40, trust_env=False) as client:
            response = await client.post("https://api.anthropic.com/v1/messages",
                headers={"x-api-key": key, "anthropic-version": "2023-06-01"},
                json={"model": model, "max_tokens": 900,
                      "system": "Explain synthetic options data only. Mention assumptions. No trading instructions.",
                      "messages": [{"role": "user", "content": body.prompt}]})
            response.raise_for_status()
            answer = "\n".join(b["text"] for b in response.json()["content"] if b["type"] == "text")
            if not answer:
                raise ValueError()
            return {"answer": answer}
    except httpx.HTTPStatusError as exc:
        raise HTTPException(502, f"Claude returned HTTP {exc.response.status_code}. Check model and API access.") from None
    except (httpx.HTTPError, ValueError, KeyError, TypeError):
        raise HTTPException(502, "Unable to read Claude response.") from None
