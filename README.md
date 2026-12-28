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

## Analytics workspace

Choose Simulation → Analytics. The left column opens groups. Pick an index, a simulated expiry and a change window. Click a strike for its history. A minute in a table, a point on a time trace or a heatmap column pauses the shared replay clock. Latest resumes. A new simulation starts with 151 minutes of generated data and ends at minute 375.

Saved simulations keep a seed and the latest generated minute in this browser, up to 30 runs. These reconstruct the same prices with the current model. They are not historical Kotak sessions. Switching to Recordings lists actual accepted index ticks grouped by IST day. Only recorded minutes appear. Index recordings have no option analytics.

The workspace uses synthetic data for both indices and five fictional stocks. Use the method notes under each pane. Reading price and OI together is a heuristic. Signed exposures, aggressor direction and hedge scenarios do not identify traders. The time model, volume multiples and pressure shares are illustrative.

Ask Claude is optional. Configure ANTHROPIC_API_KEY and ANTHROPIC_MODEL in the local .env, then restart dashboard.cmd. Only Send to Claude posts the reviewed prompt to the Anthropic Messages API. This uses your API account and can incur charges. Copy prompt works independently.

Run npm.cmd test and .venv\Scripts\python.exe -m unittest discover for the simulation and backend tests.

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

## Windows updates (v1.1.0 onward)

Install GammaLabSetup.exe once per PC. For private updates, install GitHub CLI and run `gh auth login --hostname github.com` as the Windows user with repo access. Restart Gamma Lab after signing in. Alternatively put GAMMA_LAB_GITHUB_TOKEN in %LOCALAPPDATA%\Gamma Lab\.env using a fine-grained token restricted to bluerising1/gamma-lab with Contents read-only. Keep it local. The app checks latest stable releases at startup and every six hours. Click Install & restart to download and verify the asset size and GitHub SHA-256, then restart. The installer is unsigned. Backups of previous application binaries stay alongside the installation under LocalAppData\Programs. Recordings and configuration live separately.

To build on Windows x64 with Python 3.12, install requirements in .venv, run npm ci and install PyInstaller 6.22.3 into build/tools via uv pip install --target build/tools pyinstaller==6.22.3. Increment VERSION in updater.py and run package-windows.ps1. Publish GammaLabSetup.exe on a stable vMAJOR.MINOR.PATCH release matching VERSION.

## Windows Kotak sign-in (v1.2.0)

Install GammaLabSetup.exe and open the dashboard from the Gamma Lab shortcut on the same PC. Use Kotak login, enter the Kotak Neo Trade API consumer key, registered mobile, client code (UCC), current six-digit TOTP and MPIN, then click Connect Kotak Neo. No Python, terminal, .env or GitHub CLI is required for the installed feed. GitHub access is separate for downloading private releases.

Use the local dashboard at http://127.0.0.1:8000. The form clears on submit. The server uses credentials for the active session and records accepted index prices and timestamps under %LOCALAPPDATA%\Gamma Lab\archive. Use Disconnect in the session dialog before closing the browser. Closing a tab leaves the local server running. Check each index's latest tick time separately. Authentication and subscription alone do not establish price freshness. Live option analytics remain unavailable.
