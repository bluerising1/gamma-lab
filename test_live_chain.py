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
