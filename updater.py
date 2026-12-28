import hashlib
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
from pathlib import Path

import httpx
from fastapi import HTTPException, Request

VERSION = "1.2.0"
REPO = "bluerising1/gamma-lab"
API = "https://api.github.com/repos/" + REPO
NAME = "GammaLabSetup.exe"
LIMIT = 160 * 1024 * 1024


def release(info):
    tag = info["tag_name"]
    if info["draft"] or info["prerelease"] or not re.fullmatch(r"v[0-9]+\.[0-9]+\.[0-9]+", tag):
        raise ValueError("Invalid stable release")
    if tuple(map(int, tag[1:].split("."))) <= tuple(map(int, VERSION.split("."))):
        return None
    asset, = [a for a in info["assets"] if a["name"] == NAME]
    if (asset["state"] != "uploaded" or not 0 < asset["size"] <= LIMIT
            or not re.fullmatch(r"sha256:[a-f0-9]{64}", asset["digest"] or "")
            or asset["url"] != API + "/releases/assets/" + str(int(asset["id"]))):
        raise ValueError("Invalid release asset")
    return dict(tag=tag, url=asset["url"], size=asset["size"], digest=asset["digest"])


def headers():
    token = os.getenv("GAMMA_LAB_GITHUB_TOKEN")
    if not token:
        gh = shutil.which("gh.exe", path=os.environ.get("PATH", ""))
        if not gh or not Path(gh).is_absolute():
            raise PermissionError()
        result = subprocess.run([gh, "auth", "token", "--hostname", "github.com"],
                                capture_output=True, timeout=10, creationflags=subprocess.CREATE_NO_WINDOW)
        token = result.stdout.decode().strip()
    if not token:
        raise PermissionError()
    return {"Authorization": "Bearer " + token, "Accept": "application/vnd.github+json"}


def download(client, asset, path):
    auth = headers()
    auth["Accept"] = "application/octet-stream"
    with client.stream("GET", asset["url"], headers=auth) as response:
        if response.status_code == 302:
            location = httpx.URL(response.headers["location"])
            if location.scheme != "https" or location.host != "release-assets.githubusercontent.com":
                raise ValueError("Unexpected asset host")
            # Never forward private repository authentication to the CDN.
            with client.stream("GET", location) as redirected:
                write_verified(redirected, asset, path)
        else:
            write_verified(response, asset, path)


def write_verified(response, asset, path):
    response.raise_for_status()
    digest = hashlib.sha256()
    count = 0
    with path.open("xb") as out:
        for chunk in response.iter_bytes(65536):
            count += len(chunk)
            if count > asset["size"]:
                raise ValueError("Oversized download")
            digest.update(chunk)
            out.write(chunk)
    if count != asset["size"] or "sha256:" + digest.hexdigest() != asset["digest"]:
        raise ValueError("Checksum mismatch")


class Updates:
    def __init__(self):
        self.lock = threading.Lock()
        self.asset = None
        self.status = "Checking"

    def run(self, install=False):
        if not self.lock.acquire(False):
            return
        folder = None
        try:
            if self.status == "Restarting":
                return
            self.status = "Checking"
            with httpx.Client(timeout=30, trust_env=False) as client:
                response = client.get(API + "/releases/latest", headers=headers())
                response.raise_for_status()
                latest = release(response.json())
                if not latest:
                    self.status = "Up to date"
                    return
                if not install or self.asset != latest:
                    self.asset = latest
                    self.status = "Available"
                    return
                self.status = "Downloading"
                folder = Path(tempfile.mkdtemp(prefix="GammaLab-"))
                exe = folder / NAME
                download(client, latest, exe)
                subprocess.run([str(exe), "--verify"], check=True, timeout=90)
                self.status = "Restarting"
                subprocess.Popen([str(exe), "--update", str(os.getpid())], cwd=folder)
                folder = None
        except PermissionError:
            self.status = "Sign in to GitHub"
        except httpx.HTTPStatusError as error:
            self.status = "Check GitHub access" if error.response.status_code in (401,403,404) else "GitHub unavailable"
        except httpx.RequestError:
            self.status = "Offline"
        except Exception:
            self.status = "Update failed"
        finally:
            if folder:
                shutil.rmtree(folder, ignore_errors=True)
            self.lock.release()


def register(app):
    updates = Updates()

    def schedule():
        while True:
            updates.run()
            time.sleep(21600)

    @app.get("/api/updates")
    def status():
        return dict(version=VERSION, status=updates.status, tag=(updates.asset or {}).get("tag"))

    @app.post("/api/updates/{action}")
    def action_handler(action: str, request: Request):
        if (request.headers.get("origin") != "http://127.0.0.1:8000"
                or request.headers.get("host") != "127.0.0.1:8000"
                or request.headers.get("x-gamma-update") != "1"):
            raise HTTPException(403)
        if action not in ("check", "install") or (action == "install" and updates.status != "Available"):
            raise HTTPException(409)
        threading.Thread(target=updates.run, args=(action == "install",), daemon=True).start()
        return status()

    threading.Thread(target=schedule, daemon=True).start()
