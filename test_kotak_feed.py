import asyncio
import json
import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from fastapi.testclient import TestClient
from dashboard import app, records
from kotak_feed import Feed, credentials

form = dict(key='dummy-key',mobile='9999999999',ucc='test',totp='000000',mpin='000000')


class Session(unittest.IsolatedAsyncioTestCase):
    def test_local_only(self):
        with TestClient(app) as web:
            self.assertEqual(web.post('/api/kotak/connect',json=form).status_code,403)
            response = web.post('/api/kotak/connect',json=dict(form,totp="bad"),
                headers={"Origin":"http://127.0.0.1:8000","Host":"127.0.0.1:8000","X-Gamma-Feed":"1"})
            self.assertEqual(response.status_code,400)
            self.assertNotIn(form["key"],response.text)

    @patch("kotak_feed.NeoAPI")
    async def test_rejected(self,api):
        service=Feed(Path("."))
        config=api.return_value.configuration
        config.view_token=None
        await service.run(credentials(form))
        api.return_value.totp_validate.assert_not_called()
        config.view_token="test"
        config.edit_sid=None
        await service.run(credentials(form))
        self.assertIn("MPIN",service.state)
        api.return_value.create_websocket.assert_not_called()

    @patch("kotak_feed.SFeedIndex",SimpleNamespace)
    @patch("kotak_feed.NeoAPI")
    async def test_session(self,api):
        with tempfile.TemporaryDirectory() as tmp:
            feed=Feed(Path(tmp))
            ready=asyncio.Event()
            class Socket:
                async def __aenter__(self):return self
                async def __aexit__(self,*args):pass
                async def subscribe_index(self,tokens):
                    self.tokens=tokens
                async def __aiter__(self):
                    for segment,name in [('nse_cm','Nifty 50'),('bse_cm','SENSEX')]:
                        tick=SimpleNamespace(name=name,exchange_segment=segment,last_trade_time=int(time.time()),last_traded_price=100)
                        yield tick
                        yield tick
                    ready.set()
                    await asyncio.Event().wait()
            socket=Socket()
            api.return_value.create_websocket.return_value=socket
            feed.task=asyncio.create_task(feed.run(credentials(form)))
            await asyncio.wait_for(ready.wait(),3)
            self.assertEqual(len(socket.tokens),2)
            await feed.stop()
            api.return_value.logout.assert_called_once()
            path,=Path(tmp).glob("*.jsonl")
            self.assertNotIn(form["key"],path.read_text())
            self.assertEqual(sum(map(len,records(path,path.stat().st_mtime_ns).values())),2)
