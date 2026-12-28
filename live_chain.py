"""Read-only Kotak front-expiry index option windows."""
import asyncio
import csv
import math
import time
from datetime import datetime, timedelta, timezone
import httpx
from neo_api_client.websocket.feed import WsToken

IST = timezone(timedelta(hours=5, minutes=30))
CLOCK_SKEW = 15  # BSE timestamps can lead the PC clock by several seconds.
markets = {"nse_cm": ("nse_fo", "NIFTY"), "bse_cm": ("bse_fo", "SENSEX")}


def expiry_date(row):
    # Kotak FO segments do not share an epoch. Use the exchange calendar date.
    value = (row.get("readableExpiryDate") or "").strip().upper()
    if value:
        day, month, year = value.split("-")
        months = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split()
        return datetime(int(year), months.index(month)+1, int(day)).date()
    return datetime.fromtimestamp(int(row["pExpiryDate"]), timezone.utc).date()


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
        try:
            date = expiry_date(row)
        except (TypeError,ValueError,OverflowError,OSError):
            continue
        end = datetime(date.year,date.month,date.day,15,30,tzinfo=IST).timestamp()
        if not now < end < now + 60*86400:
            continue
        try:
            strike = round(float(row["dStrikePrice"]) / 100, 2)
        except (TypeError, ValueError):
            continue
        if math.isfinite(strike) and strike > 0:
            groups.setdefault(end, {}).setdefault(strike, {})[side] = token
    if not groups:
        raise ValueError("expiry")
    for expiry in sorted(groups):
        pairs = {k:pair for k,pair in groups[expiry].items() if len(pair)==2}
        if len(pairs)>=5:
            return expiry, pairs
    raise ValueError("No complete CE/PE window")


def master(client, segment, symbol):
    for attempt in range(3):
        url = client.scrip_master(exchange_segment=segment)
        if isinstance(url,str) and url.startswith("https://"):
            break
        if attempt < 2:
            time.sleep(2**attempt)
    if not isinstance(url,str) or not url.startswith("https://"):
        raise ValueError("master")
    with httpx.stream("GET",url,timeout=40,follow_redirects=True) as response:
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
        self.history = {}
        self.started = False
        self.retry_after = 0
        self.next_snapshot = 0
        self.snapshot_state = ""
        self.attempts = 0

    async def subscribe(self, client, ws, lock):
        self.retry_after = math.inf
        try:
            self.state = "Loading Kotak option master"
            async with lock:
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
        except Exception as exc:
            self.attempts += 1
            detail = type(exc).__name__
            if isinstance(exc, httpx.HTTPStatusError):
                detail = "HTTP " + str(exc.response.status_code)
            stage = "Subscription" if self.state.startswith("Subscribing") else "Contract master"
            self.state = f"{stage} failed ({detail})"
            if self.attempts < 4:
                wait = 30 * 2**(self.attempts-1)
                self.state += f" - retry on next tick after {wait}s"
                self.retry_after = time.time()+wait
                self.started = False
            else:
                self.state += " - reconnect Kotak"
            self.tokens.clear()
            self.quotes.clear()

    def receive(self, tick, now):
        token = str(tick.instrument_token)
        stamp = tick.last_trade_time
        if (token in self.tokens and tick.exchange_segment == self.segment
                and self.quotes.get(token,{}).get("stamp",0) <= stamp <= now+CLOCK_SKEW
                and stamp >= now-90 and math.isfinite(tick.last_traded_price)
                and tick.last_traded_price>0 and tick.open_interest>=0):
            self.quotes[token] = dict(stamp=stamp, price=tick.last_traded_price,oi=tick.open_interest)

    def merge_quotes(self, data, now):
        if not isinstance(data,list):
            raise ValueError("Quote response")
        count = 0
        for item in data:
            try:
                token = str(item["exchange_token"])
                stamp = int(item["lstup_time"])
                price = float(item["ltp"])
                oi = int(item["open_int"])
            except (KeyError,TypeError,ValueError,OverflowError):
                continue
            if (token in self.tokens and now-90 <= stamp <= now+CLOCK_SKEW and price>0
                    and math.isfinite(price) and oi>=0 and stamp>self.quotes.get(token,{}).get("stamp",0)):
                self.quotes[token] = dict(stamp=stamp,price=price,oi=oi)
                count += 1
        return count

    async def refresh(self, client, lock):
        # Stay below the SDK ceiling of 50; 50 returned a gateway fault in live testing. Only backfill missing fresh pairs
        # in the current window; a liquid stream needs no periodic quote requests.
        try:
            async with lock:
                now = time.time()
                if not self.tokens or now-self.stamp>60 or now>=self.expiry:
                    return
                fresh = self.snapshot(now)["rows"]
                if len(fresh)>=min(20,len(self.tokens)//2) and fresh[0]["strike"]<self.spot<fresh[-1]["strike"]:
                    self.snapshot_state = ""
                    return
                ordered=sorted(self.tokens,key=lambda token:abs(self.tokens[token][0]-self.spot))
                missing=[token for token in ordered if now-self.quotes.get(token,{}).get("stamp",0)>60][:36]
                if not missing:
                    return
                instruments=[dict(exchange_segment=self.segment,instrument_token=t) for t in missing]
                result=await asyncio.to_thread(client.quotes, instrument_tokens=instruments, quote_type="all")
                count=self.merge_quotes(result,time.time())
                self.snapshot_state = f"REST refreshed {count} legs"
                self.sample(time.time())
        except Exception as exc:
            self.snapshot_state = "Quotes failed ("+type(exc).__name__+")"
        finally:
            self.next_snapshot = time.time()+60

    def sample(self, now):
        minute = int(now // 60)
        if not self.quotes or now-self.stamp > 60 or now >= self.expiry:
            return
        if minute in self.history and now-self.history[minute]["now"] < 5:
            return
        frame = self.snapshot(now)
        if len(frame["rows"]) >= 5:
            self.history[minute] = dict(**frame,now=now)
            if len(self.history)>375:
                del self.history[min(self.history)]

    def snapshot(self, now):
        rows = {}
        for token, (strike,side) in self.tokens.items():
            quote = self.quotes.get(token)
            if quote and -CLOCK_SKEW <= now-quote["stamp"] <= 90:
                rows.setdefault(strike,dict(strike=strike))[side] = quote
        pairs = [rows[k] for k in sorted(rows) if len(rows[k])==3]
        state = self.state
        if pairs:
            state = "Receiving options"
        elif self.quotes:
            state = "Waiting for fresh paired trades"
        if self.snapshot_state:
            state += " | " + self.snapshot_state
        return dict(state=state,spot=self.spot,stamp=self.stamp,expiry=self.expiry,
                    expected=len(self.tokens)//2,rows=pairs)
