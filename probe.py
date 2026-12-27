"""Interactive Phase 1 collector. Only market messages go to disk."""
import asyncio
import csv
import httpx
import json
import logging
import re
import math
import os
import sys
import time
from datetime import datetime, timezone
from getpass import getpass
from pathlib import Path

from dotenv import load_dotenv
from neo_api_client import NeoAPI
from neo_api_client.websocket.feed import SFeedIndex, WsToken


def accept(tick, name, now, previous):
    price = tick.last_traded_price
    stamp = tick.last_trade_time
    if tick.name.casefold() != name.casefold() or not math.isfinite(price) or price <= 0:
        return False
    return previous < stamp and -5 <= now - stamp <= 60


async def collect(client, targets, output, required=0):
    previous = dict.fromkeys(targets, 0)
    counts = dict.fromkeys(targets, 0)
    async with client.create_websocket() as ws:
        await ws.subscribe_index([WsToken(segment, name) for segment, name in targets.items()])
        print("Waiting for fresh prices:", ", ".join(targets.values()))
        async for tick in ws:
            if not isinstance(tick, SFeedIndex):
                continue
            segment = tick.exchange_segment
            if segment not in targets:
                continue
            now = time.time()
            valid = accept(tick, targets[segment], now, previous[segment])
            record = dict(received_at=datetime.fromtimestamp(now, timezone.utc).isoformat(),
                          segment=segment, accepted=valid, message=tick.model_dump(mode="json"))
            output.write(json.dumps(record, allow_nan=False) + "\n")
            if valid:
                previous[segment] = tick.last_trade_time
                counts[segment] += 1
                print(record["received_at"], tick.name, tick.last_traded_price, previous[segment])
                if required and min(counts.values()) >= required:
                    return
    raise ConnectionError("Feed ended")


def authenticate(client, mobile, ucc):
    if re.fullmatch(r"[0-9]{10}", mobile):
        mobile = "+91" + mobile
    if not re.fullmatch(r"\+91[0-9]{10}", mobile):
        raise SystemExit("Check NEO_MOBILE: expected 10 digits with optional +91")
    client.totp_login(mobile_number=mobile, ucc=ucc, totp=getpass("Current TOTP: "))
    config = client.configuration
    if not (config.view_token and config.sid):
        raise SystemExit("Kotak login failed. Check account details and TOTP.")
    client.totp_validate(mpin=getpass("MPIN: "))
    if not (config.edit_token and config.edit_sid):
        raise SystemExit("Kotak MPIN validation failed.")
    print("Kotak session authenticated")


def check_pairs(lines, symbol):
    sides = {"CE": set(), "PE": set()}
    reader = csv.DictReader(lines)
    reader.fieldnames = [key.strip().rstrip(";") for key in reader.fieldnames or []]
    for row in reader:
        if row["pSymbolName"].strip().upper() != symbol:
            continue
        side = row["pOptionType"].strip().upper()
        if side in sides and row["pSymbol"].strip():
            expiry = int(row["pExpiryDate"])
            strike = float(row["dStrikePrice"])
            if expiry > 0 and 0 < strike < math.inf:
                sides[side].add((expiry, strike))
    pairs = sides["CE"] & sides["PE"]
    if not pairs:
        raise SystemExit(f"{symbol}: no matching call/put pairs")
    return len(pairs)


async def main():
    logging.getLogger("neo_api_client").setLevel(logging.CRITICAL + 1)
    load_dotenv(Path(__file__).with_name(".env"))
    required = ["NEO_CONSUMER_KEY", "NEO_MOBILE", "NEO_UCC"]
    missing = [key for key in required if not os.getenv(key)]
    if missing:
        raise SystemExit("Missing local configuration: " + ", ".join(missing))

    client = NeoAPI(consumer_key=os.environ["NEO_CONSUMER_KEY"], timeout=15)
    authenticate(client, os.environ["NEO_MOBILE"], os.environ["NEO_UCC"])
    master = client.scrip_master(exchange_segment="nse_fo")
    if not isinstance(master, str) or not master.startswith("https://"):
        raise ValueError("Expected a master URL")
    print("Master URL received")
    if "--auth-only" in sys.argv:
        return
    if "--check-master" in sys.argv:
        for segment, symbol in [("nse_fo", "NIFTY"), ("bse_fo", "SENSEX")]:
            url = master if segment == "nse_fo" else client.scrip_master(exchange_segment=segment)
            if not isinstance(url, str) or not url.startswith("https://"):
                raise SystemExit(f"{symbol}: missing master URL")
            with httpx.stream("GET", url, timeout=60) as response:
                response.raise_for_status()
                print(symbol, check_pairs(response.iter_lines(), symbol), "matched strike-expiry pairs")
        return
    Path("archive").mkdir(exist_ok=True)
    with Path(f"archive/{time.time_ns()}.jsonl").open("x", buffering=1) as output:
        if "--check-live" in sys.argv:
            targets = {"nse_cm": "Nifty 50", "bse_cm": os.getenv("NEO_SENSEX", "SENSEX")}
            try:
                await asyncio.wait_for(collect(client, targets, output, 2), timeout=90)
            except TimeoutError:
                raise SystemExit("Live check incomplete after 90 seconds. Check market hours and feed names.")
            print("Live check passed: NIFTY and SENSEX")
        else:
            targets = {os.getenv("NEO_SEGMENT", "nse_cm"): os.getenv("NEO_INDEX", "Nifty 50")}
            await collect(client, targets, output, int(os.getenv("PROBE_ONCE") == "1"))


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except Exception as exc:
        raise SystemExit(f"Probe stopped: {type(exc).__name__}") from None
