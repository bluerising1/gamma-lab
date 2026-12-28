"""Single local Kotak index session. Persist only accepted market prices."""
import asyncio
from live_chain import Window, markets
import json
import logging
import re
import time
from datetime import datetime, timezone

from fastapi import HTTPException, Request
from neo_api_client import NeoAPI
from neo_api_client.websocket.feed import SFeedIndex, SFeedScrip, WsToken
from probe import accept

targets = {"nse_cm": "Nifty 50", "bse_cm": "SENSEX"}


class Feed:
    def __init__(self, folder):
        self.folder = folder
        self.windows = {}
        self.task = None
        self.state = "Disconnected"

    def active(self):
        return self.task is not None and not self.task.done()

    def login(self, fields):
        key, mobile, ucc, totp, mpin = fields
        client = NeoAPI(consumer_key=key, timeout=15)
        client.totp_login(mobile_number=mobile, ucc=ucc, totp=totp)
        config = client.configuration
        if not (config.view_token and config.sid):
            self.state = "Login failed. Check API key, mobile, UCC and current TOTP."
            return None
        self.state = "Validating MPIN"
        client.totp_validate(mpin=mpin)
        if not (config.edit_token and config.edit_sid):
            self.state = "MPIN validation failed. Check your MPIN before retrying."
            return None
        return client

    async def run(self, fields):
        jobs = []
        client = None
        try:
            client = await asyncio.to_thread(self.login, fields)
            del fields
            if client is None:
                return
            self.state = "Authenticated · opening stream"
            self.folder.mkdir(exist_ok=True, parents=True)
            self.windows = {k: Window(*markets[k]) for k in targets}
            subscription_lock = asyncio.Lock()
            previous = dict.fromkeys(targets, 0)
            async with client.create_websocket() as ws:
                await ws.subscribe_index([WsToken(s, n) for s, n in targets.items()])
                self.state = "Subscribed · waiting for fresh prices"
                with (self.folder / f"{time.time_ns()}.jsonl").open("x", buffering=1) as output:
                    async for tick in ws:
                        if isinstance(tick, SFeedScrip):
                            for window in self.windows.values():
                                window.receive(tick,time.time())
                            continue
                        if not isinstance(tick, SFeedIndex):
                            continue
                        segment = tick.exchange_segment
                        now = time.time()
                        if segment not in targets or not accept(tick, targets[segment], now, previous[segment]):
                            continue
                        previous[segment] = tick.last_trade_time
                        window = self.windows[segment]
                        window.spot, window.stamp = tick.last_traded_price, tick.last_trade_time
                        window.sample(now)
                        if window.tokens and now >= window.next_snapshot:
                            window.next_snapshot = float("inf")
                            jobs[:] = [j for j in jobs if not j.done()]
                            jobs.append(asyncio.create_task(window.refresh(client,subscription_lock)))
                        if not window.started and now >= window.retry_after:
                            window.started = True
                            jobs.append(asyncio.create_task(window.subscribe(client,ws,subscription_lock)))
                        record = dict(received_at=datetime.fromtimestamp(now, timezone.utc).isoformat(),
                                      segment=segment, accepted=True,
                                      message=dict(last_trade_time=tick.last_trade_time,
                                                   last_traded_price=tick.last_traded_price))
                        output.write(json.dumps(record, allow_nan=False) + "\n")
                        self.state = "Subscribed"
            self.state = "Stream ended · reconnect"
        except asyncio.CancelledError:
            self.state = "Disconnected"
            raise
        except Exception:
            self.state = ("Stream failed · check connection and reconnect" if client
                          else "Login failed · check Kotak access and connectivity")
        finally:
            self.windows = {}
            for job in jobs:
                job.cancel()
            await asyncio.gather(*jobs, return_exceptions=True)
            if client:
                try:
                    await asyncio.to_thread(client.logout)
                except Exception:
                    self.state = "Local feed stopped · Kotak logout unconfirmed"

    async def stop(self):
        if self.active():
            self.task.cancel()
            await asyncio.gather(self.task, return_exceptions=True)
            self.state = "Disconnected"


def credentials(data):
    if not isinstance(data, dict):
        raise HTTPException(400, "Invalid form")
    values = [data.get(k) for k in ("key", "mobile", "ucc", "totp", "mpin")]
    if not all(isinstance(v,str) and 0 < len(v.strip()) <= 512 for v in values):
        raise HTTPException(400, "Complete all five fields")
    key, mobile, ucc, totp, mpin = [v.strip() for v in values]
    if re.fullmatch("[0-9]{10}",mobile):
        mobile = "+91" + mobile
    if not re.fullmatch(r"\+91[0-9]{10}",mobile) or not re.fullmatch("[0-9]{6}",totp) or not mpin.isascii() or not mpin.isdigit():
        raise HTTPException(400, "Check mobile, six-digit TOTP and numeric MPIN")
    return key, mobile, ucc, totp, mpin


def register(app, folder):
    for name in ("neo_api_client", "httpx", "httpcore"):
        logging.getLogger(name).setLevel(logging.CRITICAL + 1)
    feed = Feed(folder)

    @app.post("/api/kotak/{action}")
    async def control(action: str, request: Request):
        host = request.headers.get("host")
        if (host not in {"127.0.0.1:8000","localhost:8000"} or request.headers.get("origin") != "http://" + host
                or request.headers.get("x-gamma-feed") != "1" or request.headers.get("content-type") != "application/json"):
            raise HTTPException(403)
        if action == "disconnect":
            if feed.state in ("Signing in","Validating MPIN","Disconnecting"):
                raise HTTPException(409,"Wait for the current operation")
            feed.state = "Disconnecting"
            await feed.stop()
            feed.state = "Disconnected"
        elif action == "connect":
            try:
                fields = credentials(await request.json())
            except ValueError:
                raise HTTPException(400,"Invalid form") from None
            if feed.active() or feed.state == "Disconnecting":
                raise HTTPException(409,"Session already active")
            feed.state = "Signing in"
            feed.task = asyncio.create_task(feed.run(fields))
        else:
            raise HTTPException(404)
        return {"state": feed.state}

    app.router.add_event_handler("shutdown", feed.stop)
    return feed
