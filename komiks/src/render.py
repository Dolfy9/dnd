#!/usr/bin/env python3
"""Render a Zlomena pecet comic episode from scenar.json into high-res PNG pages and a print-ready PDF."""

import html
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from PIL import Image

KOMIKS_DIR = Path(__file__).resolve().parent.parent
READER_CSS = KOMIKS_DIR / "reader" / "comic.css"
CHROME_BIN = shutil.which("google-chrome") or "/home/ubuntu/.local/bin/google-chrome"


def tail_svg(b_type: str) -> str:
    if b_type == "dhampir":
        fill, stroke = "#140a0f", "#c92634"
    elif b_type == "kouzlo":
        fill, stroke = "#1b1533", "#a88bff"
    elif b_type == "zpev":
        fill, stroke = "#cfe0ef", "#2b4466"
    elif b_type == "sepot":
        fill, stroke = "#e8eff6", "#243044"
    else:
        fill, stroke = "#f8f5ec", "#0a0b0f"
    return (
        f'<svg viewBox="0 0 24 22" width="24" height="22">'
        f'<path d="M4,0 L2,20 L20,0 Z" fill="{fill}" stroke="{stroke}" stroke-width="3.2" stroke-linejoin="round"/>'
        f'<line x1="5" y1="0" x2="19" y2="0" stroke="{fill}" stroke-width="5"/>'
        f'</svg>'
    )


def render_bubble(b: dict) -> str:
    b_type = b.get("typ", "rec")
    x = b.get("x", 5)
    y = b.get("y", 5)
    w = b.get("sirka", 45)
    ocas = b.get("ocas", "none")
    text = html.escape(b.get("text", ""))

    extra = ""
    if b_type == "myslenka":
        extra = '<div class="thought-dots"><span></span><span></span></div>'
    elif ocas and ocas != "none" and b_type in ("rec", "sepot", "zpev", "dhampir", "kouzlo"):
        extra = f'<div class="tail tail-{html.escape(ocas)}">{tail_svg(b_type)}</div>'

    return (
        f'<div class="bubble bubble-{html.escape(b_type)}" '
        f'style="left:{x}%; top:{y}%; width:{w}%;">{text}{extra}</div>'
    )


def render_panel(panel: dict, episode_dir: Path) -> str:
    img_path = (episode_dir / panel["obrazek"]).resolve()
    if not img_path.exists():
        raise FileNotFoundError(f"Missing panel artwork: {img_path}")
    pos = panel.get("pozice")
    img_style = f' style="object-position:{html.escape(pos)};"' if pos else ""
    bubbles_html = "\n".join(render_bubble(b) for b in panel.get("bubliny", []))
    return f'<div class="panel" data-panel="{html.escape(panel["id"])}"><img src="file://{img_path}" alt="{html.escape(panel["id"])}"{img_style}/>{bubbles_html}</div>'


def render_page_html(page: dict, scenar: dict, episode_dir: Path) -> str:
    layout = page.get("layout", "3row_cinematic")
    is_cover = page.get("typ") == "obalka"
    panels = page.get("panely", [])
    rendered_panels = [render_panel(p, episode_dir) for p in panels]

    if layout == "2x2_asymmetric" and len(rendered_panels) == 4:
        grid_inner = (
            f'<div class="row-top">{rendered_panels[0]}{rendered_panels[1]}</div>'
            f'<div class="row-bot">{rendered_panels[2]}{rendered_panels[3]}</div>'
        )
    elif layout == "finale_4panel" and len(rendered_panels) == 4:
        grid_inner = (
            f'<div class="row-top">{rendered_panels[0]}</div>'
            f'<div class="row-mid">{rendered_panels[1]}{rendered_panels[2]}</div>'
            f'<div class="row-bot">{rendered_panels[3]}</div>'
        )
    else:
        grid_inner = "\n".join(rendered_panels)

    cover_overlay = ""
    footer_html = ""
    if is_cover:
        meta = page.get("obalka_meta", {})
        cover_overlay = f"""
        <div class="cover-overlay">
          <div class="cover-top">
            <div class="cover-issue-box">
              <div class="cover-issue-brand">MONTELIEN</div>
              <div class="cover-issue-num">{html.escape(meta.get('cislo', '#1'))}</div>
              <div class="cover-issue-sub">SEŠIT</div>
            </div>
            <div class="cover-masthead">
              <div class="cover-series">{html.escape(meta.get('serie', scenar['serie']).upper())}</div>
            </div>
          </div>
          <div class="cover-bottom">
            <div class="cover-episode-title">{html.escape(meta.get('podtitul', scenar['nazev_dilu']).upper())}</div>
            <div class="cover-footer">{html.escape(meta.get('paticka', ''))}</div>
          </div>
        </div>
        """
    else:
        footer_html = f"""
        <div class="page-footer">
          <span>{html.escape(scenar['serie'])} #{scenar['cislo_dilu']} — {html.escape(scenar['nazev_dilu'])}</span>
          <span class="page-num-badge">{page['cislo']:02d} / {len(scenar['stranky']):02d}</span>
        </div>
        """

    css_text = READER_CSS.read_text(encoding="utf-8")
    page_cls = "comic-page page-cover" if is_cover else "comic-page"

    return f"""<!DOCTYPE html>
<html lang="cs">
<head>
<meta charset="utf-8"/>
<title>{html.escape(scenar['serie'])} #{scenar['cislo_dilu']} - Strana {page['cislo']}</title>
<style>
{css_text}
html, body {{
  width: 1600px;
  height: 2400px;
  margin: 0;
  padding: 0;
  overflow: hidden;
  background: #090a0e;
}}
</style>
</head>
<body>
  <div class="{page_cls}">
    <div class="page-grid layout-{html.escape(layout)}">
      {grid_inner}
    </div>
    {cover_overlay}
    {footer_html}
  </div>
</body>
</html>
"""


def screenshot_html(html_path: Path, out_png: Path) -> None:
    cmd = [
        CHROME_BIN,
        "--headless=new",
        "--no-sandbox",
        "--disable-gpu",
        "--hide-scrollbars",
        "--force-device-scale-factor=1",
        "--window-size=1600,2400",
        "--virtual-time-budget=4000",
        f"--screenshot={out_png}",
        f"file://{html_path}",
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0 or not out_png.exists():
        raise RuntimeError(f"Chrome failed on {html_path}: {res.stderr}")


def build_pdf(png_paths: list[Path], out_pdf: Path) -> None:
    images = []
    for p in png_paths:
        im = Image.open(p).convert("RGB")
        images.append(im)
    if not images:
        raise ValueError("No pages to build PDF")
    out_pdf.parent.mkdir(parents=True, exist_ok=True)
    images[0].save(
        out_pdf,
        "PDF",
        resolution=200.0,
        save_all=True,
        append_images=images[1:],
    )


def main() -> None:
    ep_id = sys.argv[1] if len(sys.argv) > 1 else "01_boure_na_jezeru_amir"
    episode_dir = KOMIKS_DIR / "dily" / ep_id
    scenar_path = episode_dir / "scenar.json"
    scenar = json.loads(scenar_path.read_text(encoding="utf-8"))

    stranky_dir = episode_dir / "stranky"
    stranky_dir.mkdir(parents=True, exist_ok=True)
    export_dir = episode_dir / "export"
    export_dir.mkdir(parents=True, exist_ok=True)

    rendered_pngs = []
    with tempfile.TemporaryDirectory(prefix="komiks_render_") as tmpdir:
        tmp = Path(tmpdir)
        for page in scenar["stranky"]:
            num = page["cislo"]
            html_file = tmp / f"strana_{num:02d}.html"
            out_png = stranky_dir / f"strana_{num:02d}.png"
            html_file.write_text(render_page_html(page, scenar, episode_dir), encoding="utf-8")
            screenshot_html(html_file, out_png)
            rendered_pngs.append(out_png)
            print(f"Rendered {out_png.name} ({out_png.stat().st_size // 1024} KB)")

    pdf_name = f"Zlomena_pecet_{scenar['cislo_dilu']:02d}_Boure_na_jezeru_Amir.pdf"
    out_pdf = export_dir / pdf_name
    build_pdf(rendered_pngs, out_pdf)
    print(f"Built PDF: {out_pdf} ({out_pdf.stat().st_size // (1024 * 1024):.1f} MB)")


if __name__ == "__main__":
    main()
