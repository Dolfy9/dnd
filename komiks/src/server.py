#!/usr/bin/env python3
"""Local HTTP server for Zlomena pecet Comic Reader + Interactive Script & Storyboard Editor."""

import json
import sys
import threading
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

KOMIKS_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
import render  # noqa: E402

RENDER_LOCK = threading.Lock()


class KomiksHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(KOMIKS_DIR), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _send_json(self, payload: dict, status: int = 200) -> None:
        raw = json.dumps(payload, ensure_ascii=False, indent=2).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def _read_body(self) -> bytes:
        length = int(self.headers.get("Content-Length", "0"))
        return self.rfile.read(length) if length > 0 else b""

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/scenar":
            ep = parse_qs(parsed.query).get("ep", ["01_boure_na_jezeru_amir"])[0]
            if "/" in ep or ".." in ep:
                return self._send_json({"error": "invalid episode"}, 400)
            p = KOMIKS_DIR / "dily" / ep / "scenar.json"
            if not p.exists():
                return self._send_json({"error": "not found"}, 404)
            return self._send_json(json.loads(p.read_text(encoding="utf-8")))
        return super().do_GET()

    def do_POST(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/scenar":
            ep = parse_qs(parsed.query).get("ep", ["01_boure_na_jezeru_amir"])[0]
            if "/" in ep or ".." in ep:
                return self._send_json({"error": "invalid episode"}, 400)
            try:
                data = json.loads(self._read_body().decode("utf-8"))
                if "stranky" not in data or not isinstance(data["stranky"], list):
                    return self._send_json({"error": "missing stranky"}, 400)
                p = KOMIKS_DIR / "dily" / ep / "scenar.json"
                p.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
                regen = sum(
                    1
                    for s in data["stranky"]
                    for pan in s.get("panely", [])
                    if pan.get("stav") == "pregenerovat"
                )
                return self._send_json({"ok": True, "pregenerovat": regen})
            except Exception as exc:
                return self._send_json({"error": str(exc)}, 400)

        if parsed.path == "/api/preview-page":
            try:
                body = json.loads(self._read_body().decode("utf-8"))
                ep = body.get("ep", "01_boure_na_jezeru_amir")
                lang = body.get("lang", "cs")
                page = body["page"]
                scenar = body["scenar"]
                ep_dir = KOMIKS_DIR / "dily" / ep
                html_doc = render.render_page_html(
                    page,
                    scenar,
                    ep_dir,
                    lang=lang,
                    web_base=f"/dily/{ep}",
                )
                raw = html_doc.encode("utf-8")
                self.send_response(HTTPStatus.OK)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(raw)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(raw)
                return
            except Exception as exc:
                return self._send_json({"error": str(exc)}, 400)

        if parsed.path == "/api/render":
            try:
                body = json.loads(self._read_body().decode("utf-8") or "{}")
                ep = body.get("ep", "01_boure_na_jezeru_amir")
                if "/" in ep or ".." in ep:
                    return self._send_json({"error": "invalid episode"}, 400)
                pages = body.get("pages")
                only = {int(x) for x in pages} if pages else None
                with RENDER_LOCK:
                    res_cs = render.render_episode(ep, lang="cs", only_pages=only)
                    res_en = render.render_episode(ep, lang="en", only_pages=only)
                return self._send_json({"ok": True, "cs": res_cs, "en": res_en})
            except Exception as exc:
                return self._send_json({"error": str(exc)}, 500)

        self.send_error(HTTPStatus.NOT_FOUND)


def main() -> None:
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8766
    host = sys.argv[2] if len(sys.argv) > 2 else "127.0.0.1"
    srv = ThreadingHTTPServer((host, port), KomiksHandler)
    print(f"Komiks server running on http://{host}:{port} (editor: /editor/, reader: /reader/)", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
