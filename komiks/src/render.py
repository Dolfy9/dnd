#!/usr/bin/env python3
"""Render a Zlomena pecet comic episode from scenar.json into high-res PNG pages and a print-ready PDF.

Usage:
  python3 komiks/src/render.py 01_boure_na_jezeru_amir [--lang cs|en] [--pages 1,2,5]
"""

import argparse
import html
import json
import shutil
import subprocess
import tempfile
from pathlib import Path
from PIL import Image

KOMIKS_DIR = Path(__file__).resolve().parent.parent
READER_CSS = KOMIKS_DIR / "reader" / "comic.css"
CHROME_BIN = shutil.which("google-chrome") or "/home/ubuntu/.local/bin/google-chrome"


def curved_tail_svg(b_type: str) -> str:
    palette = {
        "dhampir": ("#15080d", "#cc2434"),
        "kouzlo": ("#1b1336", "#a88bff"),
        "zpev": ("#cde0f0", "#233c5e"),
        "sepot": ("#ebf1f8", "#202d42"),
        "krik": ("#f7d98a", "#090a0e"),
    }
    fill, stroke = palette.get(b_type, ("#f5efe0", "#090a0e"))
    return (
        f'<svg viewBox="0 0 30 28" width="30" height="28">'
        f'<path d="M6,0 C7,11 4,19 1,26 C11,20 19,12 24,0 Z" '
        f'fill="{fill}" stroke="{stroke}" stroke-width="3.2" stroke-linejoin="round"/>'
        f'<line x1="7" y1="0" x2="23" y2="0" stroke="{fill}" stroke-width="6"/>'
        f'</svg>'
    )


def bubble_text(b: dict, lang: str) -> str:
    if lang == "en":
        return b.get("text_en") or b.get("text_cs") or b.get("text", "")
    return b.get("text_cs") or b.get("text") or b.get("text_en", "")


def render_bubble(b: dict, lang: str = "cs") -> str:
    b_type = b.get("typ", "rec")
    x = b.get("x", 5)
    y = b.get("y", 5)
    w = b.get("sirka", 40)
    ocas = b.get("ocas", "none")
    text = html.escape(bubble_text(b, lang))

    extra = ""
    if b_type == "myslenka":
        extra = '<div class="thought-dots"><span></span><span></span><span></span></div>'
    elif ocas and ocas != "none" and b_type in ("rec", "krik", "sepot", "zpev", "dhampir", "kouzlo"):
        extra = f'<div class="tail tail-{html.escape(ocas)}">{curved_tail_svg(b_type)}</div>'

    inner = f"<span>{text}</span>" if b_type == "vypravec" else text
    return (
        f'<div class="bubble bubble-{html.escape(b_type)}" '
        f'style="left:{x}%; top:{y}%; max-width:{w}%;">{inner}{extra}</div>'
    )


def render_panel(panel: dict, episode_dir: Path, idx: int, lang: str = "cs", web_base: str | None = None, extra_cls: str = "") -> str:
    img_path = (episode_dir / panel["obrazek"]).resolve()
    if web_base is not None:
        src = f"{web_base}/{panel['obrazek']}"
    else:
        if not img_path.exists():
            src = ""
        else:
            src = f"file://{img_path}"
    pos = panel.get("pozice")
    img_style = f' style="object-position:{html.escape(pos)};"' if pos else ""
    bubbles_html = "\n".join(render_bubble(b, lang) for b in panel.get("bubliny", []))
    img_tag = (
        f'<img src="{src}" alt="{html.escape(panel["id"])}"{img_style}/>'
        if src
        else f'<div style="width:100%;height:100%;display:grid;place-items:center;color:#d4a24c;font-size:28px;font-weight:700;padding:24px;text-align:center;">ČEKÁ NA VYGENEROVÁNÍ ({html.escape(panel["id"])})</div>'
    )
    slot_cls = f"panel-slot slot-{idx} {extra_cls}".strip()
    return f'<div class="{slot_cls}"><div class="panel" data-panel="{html.escape(panel["id"])}">{img_tag}{bubbles_html}</div></div>'


def render_page_html(page: dict, scenar: dict, episode_dir: Path, lang: str = "cs", web_base: str | None = None) -> str:
    layout = page.get("layout", "angled_3row")
    is_cover = page.get("typ") == "obalka"
    panels = page.get("panely", [])

    fixed_counts = {
        "splash_angled_bottom": 2,
        "angled_3row": 3,
        "top_wide_bottom_2col_angled": 3,
        "top_2col_bottom_wide": 3,
        "top_wide_bottom_3panel": 4,
        "finale_4panel_angled": 4,
        "finale_4panel": 4,
    }
    if layout in fixed_counts and len(panels) != fixed_counts[layout]:
        layout = "auto_grid"

    if layout == "top_wide_bottom_3panel" and len(panels) == 4:
        p0 = render_panel(panels[0], episode_dir, 0, lang, web_base)
        p1 = render_panel(panels[1], episode_dir, 1, lang, web_base)
        p2 = render_panel(panels[2], episode_dir, 2, lang, web_base)
        p3 = render_panel(panels[3], episode_dir, 3, lang, web_base)
        grid_inner = (
            f'<div class="row-top">{p0}</div>'
            f'<div class="row-bot">{p1}<div class="col-right">{p2}{p3}</div></div>'
        )
    elif layout == "finale_4panel_angled" and len(panels) == 4:
        p0 = render_panel(panels[0], episode_dir, 0, lang, web_base)
        p1 = render_panel(panels[1], episode_dir, 1, lang, web_base, "slot-mid-0")
        p2 = render_panel(panels[2], episode_dir, 2, lang, web_base, "slot-mid-1")
        p3 = render_panel(panels[3], episode_dir, 3, lang, web_base)
        grid_inner = (
            f'<div class="row-top">{p0}</div>'
            f'<div class="row-mid">{p1}{p2}</div>'
            f'<div class="row-bot">{p3}</div>'
        )
    elif layout == "finale_4panel" and len(panels) == 4:
        p0 = render_panel(panels[0], episode_dir, 0, lang, web_base)
        p1 = render_panel(panels[1], episode_dir, 1, lang, web_base)
        p2 = render_panel(panels[2], episode_dir, 2, lang, web_base)
        p3 = render_panel(panels[3], episode_dir, 3, lang, web_base)
        grid_inner = (
            f'<div class="row-top">{p0}</div>'
            f'<div class="row-mid">{p1}{p2}</div>'
            f'<div class="row-bot">{p3}</div>'
        )
    else:
        grid_inner = "\n".join(render_panel(p, episode_dir, i, lang, web_base) for i, p in enumerate(panels))

    cover_overlay = ""
    footer_html = ""
    if is_cover:
        meta = page.get("obalka_meta", {})
        serie = meta.get("serie_en" if lang == "en" else "serie", scenar["serie"]).upper()
        sub = meta.get("podtitul_en" if lang == "en" else "podtitul", scenar["nazev_dilu"]).upper()
        foot = meta.get("paticka_en" if lang == "en" else "paticka", "")
        issue_label = "ISSUE" if lang == "en" else "SEŠIT"
        cover_overlay = f"""
        <div class="cover-overlay">
          <div class="cover-top">
            <div class="cover-issue-box">
              <div class="cover-issue-brand">MONTELIEN</div>
              <div class="cover-issue-num">{html.escape(meta.get('cislo', '#1'))}</div>
              <div class="cover-issue-sub">{issue_label}</div>
            </div>
            <div class="cover-masthead">
              <div class="cover-series">{html.escape(serie)}</div>
            </div>
          </div>
          <div class="cover-bottom">
            <div class="cover-episode-title">{html.escape(sub)}</div>
            <div class="cover-footer">{html.escape(foot)}</div>
          </div>
        </div>
        """
    else:
        serie_lbl = scenar.get("serie_en" if lang == "en" else "serie", scenar["serie"])
        ep_lbl = scenar.get("nazev_dilu_en" if lang == "en" else "nazev_dilu", scenar["nazev_dilu"])
        footer_html = f"""
        <div class="page-footer">
          <span>{html.escape(serie_lbl)} #{scenar['cislo_dilu']} — {html.escape(ep_lbl)}</span>
          <span class="page-num-badge">{page['cislo']:02d} / {len(scenar['stranky']):02d}</span>
        </div>
        """

    css_text = READER_CSS.read_text(encoding="utf-8")
    page_cls = "comic-page page-cover" if is_cover else "comic-page"

    return f"""<!DOCTYPE html>
<html lang="{lang}">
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
  background: #08090d;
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
    images = [Image.open(p).convert("RGB") for p in png_paths]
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
    parser = argparse.ArgumentParser()
    parser.add_argument("episode", nargs="?", default="01_boure_na_jezeru_amir")
    parser.add_argument("--lang", choices=["cs", "en"], default="cs")
    parser.add_argument("--pages", default="", help="Comma-separated page numbers to render (default: all)")
    args = parser.parse_args()

    episode_dir = KOMIKS_DIR / "dily" / args.episode
    scenar = json.loads((episode_dir / "scenar.json").read_text(encoding="utf-8"))

    sub = "stranky" if args.lang == "cs" else "stranky_en"
    stranky_dir = episode_dir / sub
    stranky_dir.mkdir(parents=True, exist_ok=True)
    export_dir = episode_dir / "export"
    export_dir.mkdir(parents=True, exist_ok=True)

    only_pages = {int(x) for x in args.pages.split(",") if x.strip()} if args.pages else None
    rendered_pngs = []
    with tempfile.TemporaryDirectory(prefix="komiks_render_") as tmpdir:
        tmp = Path(tmpdir)
        for page in scenar["stranky"]:
            num = page["cislo"]
            out_png = stranky_dir / f"strana_{num:02d}.png"
            if only_pages is None or num in only_pages:
                html_file = tmp / f"strana_{num:02d}.html"
                html_file.write_text(render_page_html(page, scenar, episode_dir, lang=args.lang), encoding="utf-8")
                screenshot_html(html_file, out_png)
                print(f"Rendered {out_png.name} ({out_png.stat().st_size // 1024} KB)")
            if out_png.exists():
                rendered_pngs.append(out_png)

    total_pages = len(scenar["stranky"])
    if len(rendered_pngs) < total_pages:
        print(
            f"Skipping full-issue PDF export: only {len(rendered_pngs)}/{total_pages} pages exist in {stranky_dir.name}."
        )
        return

    suffix = "" if args.lang == "cs" else "_EN"
    pdf_name = f"Zlomena_pecet_{scenar['cislo_dilu']:02d}_Boure_na_jezeru_Amir{suffix}.pdf"
    out_pdf = export_dir / pdf_name
    build_pdf(rendered_pngs, out_pdf)
    print(f"Built PDF: {out_pdf} ({out_pdf.stat().st_size // (1024 * 1024):.1f} MB)")


if __name__ == "__main__":
    main()
