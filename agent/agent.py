import base64, hmac, io, json, os, secrets, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).parent
PORT = 8765
token_file = HERE / "token.txt"
if not token_file.exists():
    token_file.write_text(secrets.token_urlsafe(24))
TOKEN = token_file.read_text().strip()
site = HERE / "site.txt"
ORIGINS = {"http://localhost:3000"}
if site.exists():
    ORIGINS |= {l.strip().rstrip("/") for l in site.read_text().splitlines() if l.strip()}

# Only these can be opened. Add your own shortcuts here.
APPS = {"chrome": "chrome", "vs code": "code", "file explorer": "explorer", "calculator": "calc",
        "spotify": "spotify:", "notepad": "notepad", "downloads": str(Path.home() / "Downloads")}
state = {"active": False, "seq": 0, "clap": "off"}

def listen_for_claps():
    try:
        import sounddevice as sd
        from clap import Claps
        detector = Claps(float(os.getenv("CLAP_SENSITIVITY", "0.25")))
        with sd.InputStream(samplerate=16000, channels=1, blocksize=320, dtype="float32") as mic:
            state["clap"] = "on"
            while True:
                result = detector.feed(mic.read(320)[0][:, 0])  # nothing is stored
                if result == "double" and not state["active"]:
                    state.update(active=True, seq=state["seq"] + 1)
                elif result == "single" and state["active"]:
                    state.update(active=False, seq=state["seq"] + 1)
    except Exception as e:
        state["clap"] = f"unavailable: {e}"

class Handler(BaseHTTPRequestHandler):
    def reply(self, code, data=None):
        self.send_response(code)
        origin = self.headers.get("Origin")
        if origin in ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Headers", "content-type, x-hydra-token")
            self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        if data is not None:
            self.wfile.write(json.dumps(data).encode())

    def allowed(self):
        return (self.headers.get("Host") == f"127.0.0.1:{PORT}"
                and self.headers.get("Origin") in ORIGINS
                and hmac.compare_digest(self.headers.get("X-Hydra-Token", "").encode(), TOKEN.encode()))

    def do_OPTIONS(self):
        self.reply(204 if self.headers.get("Origin") in ORIGINS else 403)

    def do_GET(self):
        if not self.allowed():
            return self.reply(403)
        self.reply(200, state)

    def do_POST(self):
        if not self.allowed():
            return self.reply(403)
        try:
            body = json.loads(self.rfile.read(min(int(self.headers.get("Content-Length", 0)), 4096)) or "{}")
            if self.path == "/open" and body.get("app") in APPS:
                os.startfile(APPS[body["app"]])
                return self.reply(200, {"message": f"Opening {body['app']}."})
            if self.path == "/screen":
                from PIL import ImageGrab
                shot = ImageGrab.grab().convert("RGB")
                shot.thumbnail((1600, 1600))
                out = io.BytesIO()
                shot.save(out, "JPEG", quality=75)
                return self.reply(200, {"image": base64.b64encode(out.getvalue()).decode()})
            self.reply(404, {"message": "That action isn't allowed."})
        except Exception as e:
            self.reply(500, {"message": f"That failed: {e}"})

    def log_message(self, *args):
        pass

if __name__ == "__main__":
    threading.Thread(target=listen_for_claps, daemon=True).start()
    print(f"Hydra agent is running. Close this window to stop it.\nPairing code: {TOKEN}\nAllowed sites: {', '.join(ORIGINS)}")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
