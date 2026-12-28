import hashlib
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import httpx
from fastapi import FastAPI
from fastapi.testclient import TestClient
import updater

payload = b"installer-test"
asset = dict(name=updater.NAME, state="uploaded", size=len(payload), id=1,
             url=updater.API+"/releases/assets/1", digest="sha256:"+hashlib.sha256(payload).hexdigest())
info = dict(draft=False, prerelease=False, tag_name="v1.3.0", assets=[asset])


class TestUpdates(unittest.TestCase):
    def test_versions(self):
        for tag in ["v1.0.0", "v1.1.0"]:
            self.assertIsNone(updater.release(dict(info, tag_name=tag)))
        self.assertEqual(updater.release(dict(info, tag_name="v1.10.0"))["tag"], "v1.10.0")
        for bad in [dict(info, draft=True), dict(info, prerelease=True), dict(info, assets=[]),
                    dict(info, assets=[dict(asset, digest=None)]), dict(info, assets=[dict(asset,url="https://example.org")])]:
            with self.assertRaises(ValueError):
                updater.release(bad)

    @patch("updater.headers", return_value={"Authorization":"Bearer test"})
    def test_redirect(self, auth):
        def handler(request):
            if request.url.host == "api.github.com":
                return httpx.Response(302, headers={"Location":"https://release-assets.githubusercontent.com/file"})
            self.assertNotIn("authorization", request.headers)
            return httpx.Response(200, content=payload)
        with httpx.Client(transport=httpx.MockTransport(handler)) as client, tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp)/"test"
            updater.download(client, asset, target)
            self.assertEqual(target.read_bytes(),payload)
            for i, bad in enumerate([dict(asset,size=1),dict(asset,size=100),dict(asset,digest="sha256:"+"0"*64)]):
                with self.assertRaises(ValueError):
                    updater.download(client,bad,Path(tmp)/str(i))

    def test_browser_guard(self):
        app=FastAPI()
        with patch("updater.threading.Thread.start"):
            updater.register(app)
        with TestClient(app,base_url="http://127.0.0.1:8000") as client:
            self.assertEqual(client.post("/api/updates/install").status_code,403)
            headers={"Origin":"http://127.0.0.1:8000","X-Gamma-Update":"1"}
            self.assertEqual(client.post("/api/updates/install",headers=headers).status_code,409)



    @patch("updater.headers", return_value={})
    @patch("updater.subprocess.Popen")
    @patch("updater.subprocess.run")
    def test_install_requires_same_verified_release(self, verify, launch, auth):
        def handler(request):
            if request.url.path.endswith("latest"):
                return httpx.Response(200,json=info)
            return httpx.Response(200,content=payload)
        service = updater.Updates()
        client = httpx.Client(transport=httpx.MockTransport(handler))
        second = httpx.Client(transport=httpx.MockTransport(handler))
        with tempfile.TemporaryDirectory() as tmp, patch("updater.httpx.Client",return_value=client), patch("updater.tempfile.mkdtemp",return_value=tmp):
            service.run()
            self.assertEqual(service.status,"Available")
            launch.assert_not_called()

            with patch("updater.httpx.Client",return_value=second):
                service.run(True)
            self.assertEqual(service.status,"Restarting")
            verify.assert_called_once()
            launch.assert_called_once()
            self.assertEqual(launch.call_args.args[0][1],"--update")

