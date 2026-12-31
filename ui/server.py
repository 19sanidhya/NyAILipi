"""Loopback-only workspace. No case files or execution logs are saved."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
import json
import mimetypes
from pathlib import Path
import subprocess
import sys
import threading

ROOT = Path(__file__).resolve().parent
HOST = "127.0.0.1:8772"
FILES = {"/" + name: ROOT / name for name in (
    "index.html", "styles.css", "app.js", "workspace.js", "editor.js", "assets/nyailipi-logo.png")}
FILES.update({"/": ROOT / "index.html", "/preact.js": ROOT / "node_modules/preact/dist/preact.mjs",
              "/htm.js": ROOT / "node_modules/htm/dist/htm.module.js",
              "/diff.js": ROOT / "node_modules/diff/dist/diff.min.js"})
jobs = {}
lock = threading.Lock()


def export(blocks):
    from docx import Document
    from docx.enum.text import WD_ALIGN_PARAGRAPH as Align
    doc = Document()
    for block in blocks:
        p = doc.add_paragraph()
        p.alignment = {"center": Align.CENTER, "right": Align.RIGHT,
                       "justify": Align.JUSTIFY}.get(block["align"], Align.LEFT)
        for part in block["runs"]:
            run = p.add_run(part["text"])
            run.bold = run.font.cs_bold = part["bold"]
            run.italic = run.font.cs_italic = part["italic"]
            run.underline = part["underline"]
    out = BytesIO()
    doc.save(out)
    return out.getvalue()


def stop(token):
    with lock:
        proc = jobs.get(token)
        if proc and proc.poll() is None:
            try:
                proc.kill()
            except ProcessLookupError:
                pass


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def respond(self, data, mime="application/json", status=200):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Security-Policy", "default-src 'self'; connect-src 'self' blob: data:; img-src 'self' blob: data:; frame-ancestors 'none'; object-src 'none'")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path = FILES.get(self.path)
        if self.headers.get("Host") != HOST or not path:
            return self.send_error(404)
        self.respond(path.read_bytes(), mimetypes.guess_type(path.name)[0] or "text/javascript")

    def do_POST(self):
        if (self.headers.get("Host") != HOST or self.headers.get("Origin") != "http://" + HOST
                or self.headers.get("X-Workspace") != "1"):
            return self.send_error(403)
        size = int(self.headers.get("Content-Length", 0))
        if not 0 <= size <= 40 * 1024**2:
            return self.send_error(413)
        token = self.headers.get("X-Job")
        if self.path == "/stop":
            stop(token)
            return self.respond(b'{}')
        try:
            if self.path == "/docx":
                return self.respond(export(json.loads(self.rfile.read(size))),
                                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
            if self.path not in ("/run", "/pdf", "/ocr") or not token:
                return self.send_error(404)
            command = [sys.executable, ROOT / "worker.py", self.path]
            key = b""
            if self.path in ("/ocr", "/run"):
                auth = self.headers.get("Authorization", "")
                if not auth.startswith("Bearer ") or not auth[7:].strip() or not auth.isascii() or not auth.isprintable():
                    return self.send_error(401)
                key = auth[7:].encode() + b"\n"
            with lock:
                if token in jobs:
                    return self.send_error(409)
                proc = subprocess.Popen(command,
                                        stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                        cwd=ROOT.parent, start_new_session=True)
                jobs[token] = proc
            try:
                body = self.rfile.read(size)
                if len(body) != size:
                    return
                if key:
                    proc.stdin.write(key)
                proc.stdin.write(body)
                proc.stdin.close()
                self.send_response(200)
                self.send_header("Content-Type", "application/x-ndjson")
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                for line in proc.stdout:
                    self.wfile.write(line)
            finally:
                stop(token)
                proc.wait()
                proc.stdout.close()
                with lock:
                    jobs.pop(token, None)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except (ValueError, KeyError, TypeError):
            self.send_error(400)


if __name__ == "__main__":
    print("http://" + HOST, flush=True)
    ThreadingHTTPServer(("127.0.0.1", 8772), Handler).serve_forever()
