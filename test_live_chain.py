import asyncio
import time
import unittest
from types import SimpleNamespace
from unittest.mock import patch, AsyncMock
from live_chain import Window, contracts
from neo_api_client.websocket.feed import SFeedScrip


class Chain(unittest.IsolatedAsyncioTestCase):
    async def test_pairs(self):
        now = int(time.time())
        lines = ["pSymbolName,pOptionType,pSymbol,pExpiryDate,dStrikePrice;"]
        for expiry in [now-86400,now+86400,now+8*86400]:
            for k in range(24000,26050,50):
                for side in ("CE","PE"):
                    lines.append(f"NIFTY,{side},{k}{side},{expiry},{100*k}")
        expiry,pairs = contracts(lines,"NIFTY",now)
        self.assertEqual(len(pairs),41)
        window = Window("nse_fo","NIFTY")
        window.spot = 25000
        ws = AsyncMock()
        with patch("live_chain.master",return_value=(expiry,pairs)):
            await window.subscribe(None, ws, asyncio.Lock())
        self.assertEqual(len(ws.subscribe_scrips.call_args.args[0]),82)
        for side in ("CE","PE"):
            tick = SFeedScrip.model_construct(instrument_token="25000"+side,exchange_segment="nse_fo",
                last_trade_time=now,last_traded_price=100,open_interest=400)
            window.receive(tick,now)
        self.assertEqual(len(window.snapshot(now)["rows"]),1)
        self.assertEqual(window.snapshot(now+91)["rows"],[])
        self.assertEqual(window.snapshot(now)["rows"][0]["PE"]["oi"],400)

    async def test_master_failure(self):
        window = Window("bse_fo","SENSEX")
        with patch("live_chain.master",side_effect=ValueError):
            await window.subscribe(None, AsyncMock(), asyncio.Lock())
        self.assertIn("failed",window.state)
        self.assertFalse(window.tokens)

    async def test_broker_dates(self):
        from datetime import datetime, timezone
        now=datetime(2026,12,28,6,tzinfo=timezone.utc).timestamp()
        for name,stamp,date,spot,step in [('NIFTY',1483626600,'05-JAN-2027',25300,50),
                                           ('SENSEX',1798741799,'31-DEC-2026',82300,100)]:
            data=['pSymbolName,pOptionType,pSymbol,pExpiryDate,readableExpiryDate,dStrikePrice;']
            for i in range(-20,21):
                for side in ('CE','PE'):
                    k=spot+i*step
                    data.append(f'{name},{side},{k}{side},{stamp},{date},{k*100:.3e}')
            end,pairs=contracts(data,name,now)
            self.assertEqual(datetime.fromtimestamp(end,timezone.utc).strftime('%d-%b-%Y').upper(),date)
            self.assertEqual(len(pairs),41)
            self.assertIn(spot,pairs)

    async def test_live_session(self):
        w=Window("bse_fo","SENSEX")
        now=int(time.time())
        w.spot=82000
        w.stamp=now
        w.expiry=now+86400
        for strike in range(81800,82300,100):
            for side in ("CE","PE"):
                token=str(strike)+side
                w.tokens[token]=(strike,side)
                w.quotes[token]=dict(stamp=now,price=80,oi=450)
        w.sample(now)
        w.sample(now+60)
        self.assertEqual(len(w.history),2)
        w.sample(now+121)
        self.assertEqual(len(w.history),2)
        self.assertEqual(len(w.snapshot(now+121)["rows"]),0)

    async def test_snapshot_merge(self):
        window=Window('bse_fo','SENSEX')
        window.tokens={'1':(82300,'CE'),'2':(82300,'PE')}
        def quote(t,stamp):
            return {'exchange_token':t,'lstup_time':str(stamp),'open_int':'10000','ltp':'300.50'}
        self.assertEqual(window.merge_quotes([quote('1',1007),quote('2',1007)],1000),2)
        self.assertEqual(len(window.snapshot(1000)['rows']),1)
        self.assertEqual(window.merge_quotes([quote('1',1002),quote('2',1050),quote('3',1000)],1000),0)
        self.assertFalse(window.snapshot(1100)['rows'])
