"""Read-only Kotak front-expiry index option windows."""
import csv
import math
import time
from datetime import datetime, timedelta, timezone
import httpx
from neo_api_client.websocket.feed import WsToken

IST = timezone(timedelta(hours=5, minutes=30))
markets = {"nse_cm": ("nse_fo", "NIFTY"), "bse_cm": ("bse_fo", "SENSEX")}


def contracts(lines, symbol, now):
    reader = csv.DictReader(lines)
    reader.fieldnames = [k.strip().rstrip(";") for k in reader.fieldnames or []]
    groups = {}
    for row in reader:
        if row["pSymbolName"].strip().upper() != symbol:
            continue
        side = row["pOptionType"].strip().upper()
        token = row["pSymbol"].strip()
        if side not in ("CE", "PE") or not token:
            continue
        date = datetime.fromtimestamp(int(row["pExpiryDate"]), timezone.utc).date()
        end = datetime(date.year,date.month,date.day,15,30,tzinfo=IST).timestamp()
        if not now < end < now + 60*86400:
            continue
        strike = float(row["dStrikePrice"]) / 100
        if math.isfinite(strike) and strike > 0:
            groups.setdefault(end, {}).setdefault(strike, {})[side] = token
    if not groups:
        raise ValueError("expiry")
    expiry = min(groups)
    return expiry, {k:pair for k,pair in groups[expiry].items() if len(pair)==2}


def master(client, segment, symbol):
    url = client.scrip_master(exchange_segment=segment)
    if not isinstance(url,str) or not url.startswith("https://"):
        raise ValueError("master")
    with httpx.stream("GET",url,timeout=40,trust_env=False) as response:
        response.raise_for_status()
        return contracts(response.iter_lines(),symbol,time.time())


class Window:
    def __init__(self, segment, symbol):
        self.segment, self.symbol = segment, symbol
        self.state = "Waiting for a fresh " + symbol + " index tick"
        self.quotes = {}
        self.tokens = {}
        self.spot = self.stamp = 0
        self.expiry = 0
        self.started = False

    async def subscribe(self, client, ws, lock):
        import asyncio
        try:
            self.state = "Loading Kotak option master"
            self.expiry, pairs = await asyncio.to_thread(master, client, self.segment, self.symbol)
            strikes = sorted(pairs)
            if len(strikes)<5 or not strikes[0] < self.spot < strikes[-1]:
                self.state = "No matching ATM pairs - check master strike scale"
                return
            i = min(range(len(strikes)),key=lambda j:abs(strikes[j]-self.spot))
            for strike in strikes[max(0,i-20):i+21]:
                for side,token in pairs[strike].items():
                    if token in self.tokens:
                        raise ValueError("duplicate token")
                    self.tokens[token] = (strike,side)
            self.state = "Subscribing to options"
            async with lock:
                await ws.subscribe_scrips([WsToken(self.segment,t) for t in self.tokens])
            self.state = "Waiting for option trades and OI"
        except Exception:
            self.state = "Option master or subscription failed - reconnect Kotak"
            self.tokens.clear()

    def receive(self, tick, now):
        token = str(tick.instrument_token)
        stamp = tick.last_trade_time
        if (token in self.tokens and tick.exchange_segment == self.segment
                and self.quotes.get(token,{}).get("stamp",0) <= stamp <= now+5
                and stamp >= now-90 and math.isfinite(tick.last_traded_price)
                and tick.last_traded_price>0 and tick.open_interest>=0):
            self.quotes[token] = dict(stamp=stamp, price=tick.last_traded_price,oi=tick.open_interest)

    def snapshot(self, now):
        rows = {}
        for token, (strike,side) in self.tokens.items():
            quote = self.quotes.get(token)
            if quote and -5 <= now-quote["stamp"] <= 90:
                rows.setdefault(strike,dict(strike=strike))[side] = quote
        pairs = [rows[k] for k in sorted(rows) if len(rows[k])==3]
        return dict(state=self.state,spot=self.spot,stamp=self.stamp,expiry=self.expiry,
                    expected=len(self.tokens)//2,rows=pairs)
