import ctypes
import os
import sys
import threading
import time
import webbrowser
from pathlib import Path
import httpx
import uvicorn

url = "http://127.0.0.1:8000/"
kernel = ctypes.WinDLL("kernel32", use_last_error=True)
kernel.CreateEventW.restype = ctypes.c_void_p
kernel.CreateEventW.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_wchar_p]


def ready():
    try:
        return "Gamma Lab" in httpx.get(url, trust_env=False, timeout=1).text
    except httpx.HTTPError:
        return False


def main():
    event = kernel.CreateEventW(None, True, False, "Local\\GammaLabStop8000")
    running = ctypes.get_last_error() == 183
    if not event:
        raise ctypes.WinError()
    handle = ctypes.c_void_p(event)
    if "--stop" in sys.argv:
        kernel.SetEvent(handle)
        return
    if "--check" in sys.argv:
        import socket
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
    elif running or ready():
        webbrowser.open(url)
        return
    else:
        port = 8000
    folder = Path(os.environ["LOCALAPPDATA"]) / "Gamma Lab"
    folder.mkdir(exist_ok=True)
    os.environ["GAMMA_LAB_DATA"] = str(folder)
    from dashboard import app
    if "--check" not in sys.argv:
        from updater import register
        register(app)
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port,
        log_config=None, access_log=False, loop="asyncio", http="h11", ws="none"))

    def monitor():
        while not server.started:
            time.sleep(.1)
        if "--check" in sys.argv:
            try:
                with httpx.Client(base_url=f"http://127.0.0.1:{port}", trust_env=False) as client:
                    for route in ["/", "/assets/app.js", "/assets/app.css", "/api/status"]:
                        response = client.get(route).raise_for_status()
                        if route == "/api/status" and response.json()["kotak"] != "Disconnected":
                            raise RuntimeError("Unexpected feed state")
                Path("check.txt").write_text("OK")
            except Exception:
                import traceback
                Path("check.txt").write_text(traceback.format_exc())
            finally:
                server.should_exit = True
            return
        webbrowser.open(url)
        kernel.WaitForSingleObject(handle, 0xffffffff)
        server.should_exit = True

    threading.Thread(target=monitor, daemon=True).start()
    server.run()


if __name__ == "__main__":
    try:
        main()
    except (SystemExit, Exception) as error:
        if "--check" in sys.argv:
            import traceback
            Path("check.txt").write_text(traceback.format_exc())
            sys.exit(1)
        ctypes.windll.user32.MessageBoxW(None, "Check port 8000. " + str(error), "Gamma Lab", 16)
