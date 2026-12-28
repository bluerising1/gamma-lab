from datetime import date
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
import dashboard


class Replay(unittest.TestCase):
    def test_separate_ist_dates_and_exclude_rejected(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(dashboard, "data_dir", Path(tmp)):
            folder = Path(tmp) / "archive"
            folder.mkdir()
            lines = ["bad"]
            for t, value in [(0, 123), (60, 130), (55, 124), (86400, 222), (3600, -1)]:
                lines.append(json.dumps(dict(accepted=True, segment="nse_cm",
                    message=dict(last_trade_time=t, last_traded_price=value))))
            lines.append(lines[1].replace("true", "false"))
            (folder / "1001.jsonl").write_text("\n".join(lines))
            result = dashboard.archive(date(1970,1,1))
            self.assertEqual(len(result["dates"]), 2)
            self.assertEqual(result["indices"]["NIFTY"]["bars"][0]["close"],124)
            self.assertEqual(result["indices"]["NIFTY"]["last"],60)
            self.assertEqual(result["indices"]["SENSEX"]["bars"],[])

    def test_claude_opt_in(self):
        with TestClient(dashboard.app) as client, patch.dict("os.environ", {"ANTHROPIC_API_KEY": ""}):
            self.assertEqual(client.post("/api/ask", json={"prompt":"demo"}).status_code,403)
            self.assertEqual(client.post("/api/ask",headers={"origin":"http://127.0.0.1:8000"},
                                         json={"prompt":"demo"}).status_code,503)

