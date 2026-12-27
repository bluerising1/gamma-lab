import unittest
from types import SimpleNamespace

from unittest.mock import Mock, patch
from probe import accept, authenticate, check_pairs


class Master(unittest.TestCase):
    def test_matches_only_same_expiry_and_strike(self):
        rows = ["pSymbolName,pOptionType,pSymbol,pExpiryDate,dStrikePrice;",
                "NIFTY,CE,1,123,100", "NIFTY,PE,2,124,100", "NIFTY,PE,3,123,200"]
        with self.assertRaises(SystemExit):
            check_pairs(rows, "NIFTY")
        self.assertEqual(check_pairs(rows + ["NIFTY,PE,4,123,100"], "NIFTY"), 1)


class Login(unittest.TestCase):
    @patch("probe.getpass", return_value="000000")
    def test_rejection_stops_validation(self, prompt):
        client = Mock()
        client.configuration = SimpleNamespace(view_token=None, sid=None)
        client.totp_login.return_value = {"error": [{"code": "400"}]}
        with self.assertRaises(SystemExit):
            authenticate(client, "9000000000", "test")
        self.assertEqual(client.totp_login.call_args.kwargs["mobile_number"], "+919000000000")
        client.totp_validate.assert_not_called()
        prompt.assert_called_once()

    @patch("probe.getpass", return_value="000000")
    def test_requires_validated_session(self, prompt):
        client = Mock()
        client.configuration = SimpleNamespace(view_token="view", sid="sid", edit_token=None, edit_sid=None)
        with self.assertRaises(SystemExit):
            authenticate(client, "+919000000000", "test")


class Feed(unittest.IsolatedAsyncioTestCase):
    async def test_both_indices_must_advance(self):
        from unittest.mock import MagicMock, AsyncMock
        from io import StringIO
        from probe import collect

        client = MagicMock()
        ws = client.create_websocket.return_value.__aenter__.return_value
        ws.subscribe_index = AsyncMock()
        targets = {"nse_cm": "Nifty 50", "bse_cm": "SENSEX"}
        events = []
        for segment, stamp in [("nse_cm", 999), ("nse_cm", 1000), ("bse_cm", 999),
                               ("bse_cm", 999), ("bse_cm", 1000)]:
            event = Mock(exchange_segment=segment, last_trade_time=stamp, last_traded_price=100)
            event.name = targets[segment]
            event.model_dump.return_value = {}
            events.append(event)
        ws.__aiter__.return_value = events
        output = StringIO()
        with patch("probe.SFeedIndex", Mock), patch("probe.time.time", return_value=1000), patch("builtins.print"):
            await collect(client, targets, output, 2)
        self.assertEqual(len(output.getvalue().splitlines()), 5)


class Quality(unittest.TestCase):
    def test_feed_gate(self):
        for stamp, price, name, expected in [
            (999, 100, "Nifty 50", True),
            (998, 100, "Nifty 50", False),
            (997, 100, "Nifty 50", False),
            (999, 0, "Nifty 50", False),
            (999, 100, "other", False),
            (999, 100, "Nifty 50", False),
        ]:
            tick = SimpleNamespace(name=name, last_trade_time=stamp, last_traded_price=price)
            now = 1100 if expected is False and stamp == 999 and price and name == "Nifty 50" else 1000
            self.assertEqual(accept(tick, "Nifty 50", now, 998), expected)
