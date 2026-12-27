# Gamma Lab

## Local dashboard

From PowerShell in gamma-lab, use Node 22.20+ and Python 3.12 with uv.

~~~powershell
uv venv --python 3.12
uv pip sync requirements.txt
npm.cmd ci
npm.cmd run check
node --experimental-strip-types options.test.mjs
npm.cmd run build
.\dashboard.cmd
~~~

Open http://127.0.0.1:8000 and choose Simulation. The browser generates both indices locally without credentials. Scroll the heatmap timeline to hold an earlier window, or use Jump to latest. Reloading clears simulated history.

## Kotak probe
From PowerShell in gamma-lab with Python 3.12 and uv installed, skip the first two commands if using the prepared environment.

~~~powershell
uv venv --python 3.12
uv pip sync requirements.txt
Copy-Item .env.example .env -NoClobber
notepad .env
.venv\Scripts\python.exe -m unittest test_probe
$env:PROBE_ONCE = '1'
.venv\Scripts\python.exe probe.py
~~~

Enter consumer key, registered mobile including +91 and UCC locally. Use an interactive terminal during market hours for MPIN and fresh TOTP. Run from this directory. Remove-Item Env:PROBE_ONCE enables continuous collection until Ctrl+C. Inspect archive for matched symbol, positive price and advancing last_trade_time. Confirm timestamp units and actual time lag against exchange clock before accepting the feed. Same-second updates are conservatively flagged by this initial probe. A master URL alone proves no market activity. Full master parsing, derivatives and automated recovery are pending. See ARCHITECTURE.md for deployment gates. No unattended deployment yet.
