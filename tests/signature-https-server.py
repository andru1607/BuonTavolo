"""Local HTTPS-only browser test server. No external traffic or writes."""
import http.server
import json
import ssl
import sys
from pathlib import Path
from urllib.parse import urlsplit
config = json.loads(Path("vercel.json").read_text())
landing_headers = next(rule["headers"] for rule in config["headers"] if rule["source"] == "/scopri.html")
class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        if urlsplit(self.path).path == "/scopri.html":
            for entry in landing_headers:
                self.send_header(entry["key"], entry["value"])
        super().end_headers()
server = http.server.ThreadingHTTPServer(("127.0.0.1", 8768), Handler)
context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
context.load_cert_chain(sys.argv[1], sys.argv[2])
server.socket = context.wrap_socket(server.socket, server_side=True)
server.serve_forever()
