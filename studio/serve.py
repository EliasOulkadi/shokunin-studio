"""Run with python3 studio/serve.py. No package installation required."""
import argparse
import errno
import http.client
import json
import secrets
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from bridge import Bridge, Failure
from vault import archive
from cloud import Cloud

ROOT = Path(__file__).resolve().parent
ROUTES = {"profile": "profile", "chat": "ask", "alerts": "notify", "telegram": "poll", "reply": "reply"}
LIMIT = 512 * 1024


class Studio(BaseHTTPRequestHandler):
    server_version = "Studio"
    sys_version = ""

    def setup(self):
        super().setup()
        self.connection.settimeout(15)

    def log_message(self, *args):
        pass

    def send_body(self, status, data, mime="application/json"):
        if mime == "application/json":
            data = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "frame-ancestors 'none'; base-uri 'none'; object-src 'none'")
        self.end_headers()
        self.wfile.write(data)

    def trusted(self):
        return (self.headers.get("Host") == self.server.host
                and self.headers.get("Sec-Fetch-Site", "none") in ("same-origin", "none"))

    def do_GET(self):
        if not self.trusted():
            return self.send_body(403, {"error": "Open Studio at its printed address."})
        if self.path in ("/", "/index.html"):
            return self.send_body(200, self.server.app, "text/html")
        if self.path == "/api/v1/status":
            return self.send_body(200, {"app": "shokunin-studio"})
        if self.path == "/api/v1/config" and self.headers.get("X-Studio") == "local":
            return self.send_body(200, {**self.server.bridge.config(), "token": self.server.token})
        self.send_body(404, {"error": "Unknown resource."})

    def do_POST(self):
        origin = "http://" + self.server.host
        if not (self.trusted() and self.headers.get("Origin") == origin
                and self.headers.get("X-Studio") == self.server.token):
            return self.send_body(403, {"error": "Reload Studio to reconnect."})
        endpoint = self.path.removeprefix("/api/v1/")
        if not self.path.startswith("/api/v1/") or (endpoint not in ROUTES and endpoint not in ("vault", "cloud")):
            return self.send_body(404, {"error": "Unknown resource."})
        if self.headers.get_content_type() != "application/json" or "Transfer-Encoding" in self.headers:
            return self.send_body(415, {"error": "JSON required."})
        if not self.server.slots.acquire(False):
            return self.send_body(429, {"error": "Server busy. Try again shortly."})
        try:
            size = int(self.headers.get("Content-Length", 0))
            limit = {"vault": 33 * 1024 * 1024, "cloud": 6 * 1024 * 1024}.get(endpoint, LIMIT)
            if size < 1 or size > limit:
                return self.send_body(413, {"error": "Invalid request size."})
            body = json.loads(self.rfile.read(size))
            if not isinstance(body, dict):
                raise ValueError()
            if endpoint == "vault":
                result = archive(body)
            elif endpoint == "cloud":
                result = self.server.cloud.handle(body)
            else:
                result = getattr(self.server.bridge, ROUTES[endpoint])(body)
            self.send_body(200, result)
        except (ValueError, RecursionError, TypeError, KeyError):
            self.send_body(400, {"error": "Check the request and integration settings."})
        except Failure as exc:
            self.send_body(502, {"error": str(exc)})
        except Exception:
            self.send_body(500, {"error": "Could not complete the request."})
        finally:
            self.server.slots.release()


def configure(server, bridge, app=None):
    server.host = "127.0.0.1:" + str(server.server_port)
    server.token = secrets.token_urlsafe(32)
    server.bridge = bridge
    server.cloud = Cloud()
    server.slots = threading.BoundedSemaphore(8)
    server.app = app if app is not None else (ROOT / "Shokunin-Studio.html").read_bytes()


def main():
    args = argparse.ArgumentParser(description="Shokunin Studio")
    args.add_argument("--port", type=int, default=8765)
    args.add_argument("--no-browser", action="store_true")
    options = args.parse_args()
    if not 1 <= options.port <= 65535:
        args.error("Choose a port between 1 and 65535.")
    try:
        run(options.port, options.no_browser)
    except OSError as error:
        args.exit(1, f"Could not open 127.0.0.1:{options.port} ({error}). "
                  "Try another port or open Shokunin-Studio.html for offline review.\n")


def already_running(port):
    """Check only the local Studio status endpoint. Never follow redirects or request credentials."""
    client = http.client.HTTPConnection("127.0.0.1", port, timeout=1)
    try:
        client.request("GET", "/api/v1/status")
        response = client.getresponse()
        return response.status == 200 and json.loads(response.read(256)) == {"app": "shokunin-studio"}
    except (OSError, ValueError, http.client.HTTPException):
        return False
    finally:
        client.close()


def run(port, no_browser=False, app=None):
    try:
        local_server = ThreadingHTTPServer(("127.0.0.1", port), Studio)
    except OSError as error:
        if error.errno != errno.EADDRINUSE:
            raise
        if not already_running(port):
            raise OSError(f"Puerto {port} ocupado por otra aplicación. Elige otro con --port.") from error
        url = f"http://127.0.0.1:{port}/"
        print(f"Shokunin Studio · {url} · Ya está en marcha.", flush=True)
        if not no_browser:
            webbrowser.open(url)
        return
    with local_server as server:
        configure(server, Bridge(), app)
        url = "http://" + server.host + "/"
        print(f"Shokunin Studio · {url} · Ctrl+C to stop", flush=True)
        if not no_browser:
            threading.Timer(0.35, webbrowser.open, args=(url,)).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()

