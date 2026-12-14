"""setup_observability must really export.

It catches ImportError and carries on without telemetry, so an OpenTelemetry
release that moves a class turns metrics and logs off without failing anything
else. This runs the real setup against a local collector. It uses its own
process because the OpenTelemetry providers can only be set once per process.
"""

import os
import subprocess
import sys
from pathlib import Path

SRC = Path(__file__).resolve().parents[1] / "src"

SCRIPT = """
import logging, threading
from http.server import BaseHTTPRequestHandler, HTTPServer

received = {}

class Collector(BaseHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("content-length") or 0))
        received[self.path] = received.get(self.path, b"") + body
        self.send_response(200)
        self.end_headers()

    def log_message(self, *args):
        pass

server = HTTPServer(("127.0.0.1", 0), Collector)
threading.Thread(target=server.serve_forever, daemon=True).start()

import observability

observability._fetch_config = lambda: {
    "enabled": True,
    "otlp_endpoint": f"http://127.0.0.1:{server.server_port}",
    "deployment_name": "test",
    "auth_header": None,
}

from fastapi import FastAPI
from fastapi.testclient import TestClient

app = FastAPI()

@app.get("/ping")
def ping():
    return {"ok": True}

assert observability.setup_observability(app, "evalserver-test") is True
assert TestClient(app).get("/ping").status_code == 200
logging.getLogger("evalserver-test").error("marker-line")

from opentelemetry import metrics
from opentelemetry.logs import get_logger_provider

metrics.get_meter_provider().force_flush()
get_logger_provider().force_flush()

assert b"http.server.requests" in received["/v1/metrics"]
assert b"marker-line" in received["/v1/logs"]
print("exported")
"""


def test_setup_exports_metrics_and_logs():
    env = {k: v for k, v in os.environ.items() if not k.startswith("OTEL_")}
    env["PYTHONPATH"] = str(SRC)
    result = subprocess.run(
        [sys.executable, "-c", SCRIPT], env=env, capture_output=True, text=True, timeout=60
    )
    assert result.returncode == 0, result.stderr[-2000:]
    assert "exported" in result.stdout
