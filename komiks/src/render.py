#!/usr/bin/env python3
"""Render a Zlomena pecet comic episode from scenar.json into high-res PNG pages and a print-ready PDF.

Usage:
  python3 komiks/src/render.py 01_boure_na_jezeru_amir [--lang cs|en] [--pages 1,2,5]
"""

import argparse
import html
import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from PIL import Image

KOMIKS_DIR = Path(__file__).resolve().parent.parent
READER_CSS = KOMIKS_DIR / "reader" / "comic.css"
def find_chrome() -> str:
    candidates = [
        shutil.which("google-chrome"),
        shutil.which("chromium"),
        shutil.which("chrome"),
        "/home/ubuntu/.local/bin/google-chrome",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    ]
    for c in candidates:
        if c and Path(c).exists():
            return str(c)
    raise RuntimeError("Chrome/Edge binary not found for headless rendering")


def unified_balloon_svg(b_type: str, ocas: str) -> str:
    """Return a single seamless hand-inked SVG balloon + integrated tail (zero CSS-pill seams)."""
    styles = {
        "rec": ("#fbf8ef", "#08090d", "3.2", ""),
        "krik": ("#ffdf85", "#08090d", "3.6", ""),
        "sepot": ("#edf3fa", "#1c2b40", "2.6", 'stroke-dasharray="7 5"'),
        "myslenka": ("#f4f7fc", "#0b0e18", "3.0", ""),
        "zpev": ("#d8e8f7", "#1e3a5f", "2.8", ""),
        "dhampir": ("#15060b", "#d12032", "3.4", ""),
        "kouzlo": ("#1c1238", "#a88bff", "3.2", ""),
    }
    fill, stroke, sw, dash = styles.get(b_type, ("#fbf8ef", "#08090d", "3.2", ""))

    # Outer unified SVG body in 200x100 viewBox (preserveAspectRatio="none" scales cleanly to any text size)
    if b_type in ("krik", "dhampir"):
        # Jagged comic starburst polygon
        body = (
            "M18,16 L46,6 L74,14 L104,4 L132,14 L162,6 L184,18 "
            "L196,42 L188,62 L196,84 L168,92 L138,86 L104,96 L70,86 L34,94 L8,82 L14,56 L4,34 Z"
        )
    elif b_type == "myslenka":
        # Scalloped cloud contour
        body = (
            "M28,24 C22,8 52,2 72,12 C88,2 122,2 138,14 C162,4 190,18 184,40 "
            "C198,54 190,82 168,86 C152,98 122,96 104,88 C84,98 52,96 36,84 "
            "C12,86 2,64 14,48 C4,34 12,18 28,24 Z"
        )
    elif b_type == "zpev":
        # Flowing organic wave balloon
        body = (
            "M20,18 C65,4 135,28 182,14 C196,34 196,68 180,86 "
            "C135,98 65,76 18,88 C4,68 4,34 20,18 Z"
        )
    else:
        # Organic hand-inked comic speech balloon (subtle natural asymmetry, NOT a rigid oval)
        body = (
            "M24,12 C68,3 136,4 176,13 C194,22 197,46 194,68 "
            "C190,86 172,94 142,95 C96,97 52,96 24,90 "
            "C6,84 3,62 5,40 C7,22 12,15 24,12 Z"
        )

    tail_el = ""
    if b_type == "myslenka":
        tail_el = (
            f'<circle cx="42" cy="108" r="7" fill="{fill}" stroke="{stroke}" stroke-width="2.6"/>'
            f'<circle cx="30" cy="120" r="4.5" fill="{fill}" stroke="{stroke}" stroke-width="2.4"/>'
            f'<circle cx="22" cy="129" r="3" fill="{fill}" stroke="{stroke}" stroke-width="2"/>'
        )
    elif ocas and ocas != "none":
        tails = {
            "bl": "M36,88 C36,104 28,116 16,126 C38,118 52,106 60,90",
            "br": "M164,88 C164,104 172,116 184,126 C162,118 148,106 140,90",
            "tl": "M36,12 C36,-4 28,-16 16,-26 C38,-18 52,-6 60,10",
            "tr": "M164,12 C164,-4 172,-16 184,-26 C162,-18 148,-6 140,10",
            "b":  "M88,92 C92,106 96,118 100,126 C106,114 112,104 116,92",
            "t":  "M88,8 C92,-6 96,-18 100,-26 C106,-14 112,-4 116,8",
        }
        if ocas in tails:
            # Draw tail stroked + filled, then cover the join seamlessly with the body fill on top
            tail_el = (
                f'<path d="{tails[ocas]}" fill="{fill}" stroke="{stroke}" '
                f'stroke-width="{sw}" stroke-linejoin="round" stroke-linecap="round"/>'
            )

    # Layering trick: tail outline first -> body outline -> body fill (erases inner seam completely!)
    return (
        f'<svg class="bubble-svg-bg" viewBox="0 0 200 100" preserveAspectRatio="none">'
        f'{tail_el}'
        f'<path d="{body}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}" {dash} stroke-linejoin="round"/>'
        f'<path d="{body}" fill="{fill}" stroke="none"/>'
        f'</svg>'
    )


def bubble_text(b: dict, lang: str) -> str:
    if lang == "en":
        return b.get("text_en") or b.get("text_cs") or b.get("text", "")
    return b.get("text_cs") or b.get("text") or b.get("text_en", "")


def render_bubble(b: dict, lang: str = "cs", b_idx: int = 0) -> str:
    b_type = b.get("typ", "rec")
    x = b.get("x", 5)
    y = b.get("y", 5)
    w = b.get("sirka", 40)
    ocas = b.get("ocas", "none")
    text = html.escape(bubble_text(b, lang))

    if b_type in ("vypravec", "titulek", "sfx"):
        inner = f"<span>{text}</span>" if b_type == "vypravec" else text
        return (
            f'<div class="bubble bubble-{html.escape(b_type)}" data-bidx="{b_idx}" '
            f'style="left:{x}%; top:{y}%; max-width:{w}%;">{inner}</div>'
        )

    svg = unified_balloon_svg(b_type, ocas)
    return (
        f'<div class="bubble bubble-{html.escape(b_type)}" data-bidx="{b_idx}" '
        f'style="left:{x}%; top:{y}%; max-width:{w}%;">'
        f'<div class="bubble-svg-wrap">{svg}<span class="bubble-text">{text}</span></div>'
        f'</div>'
    )


def render_panel(panel: dict, episode_dir: Path, idx: int, lang: str = "cs", web_base: str | None = None, extra_cls: str = "") -> str:
    img_path = (episode_dir / panel["obrazek"]).resolve()
    if web_base is not None:
        src = f"{web_base}/{panel['obrazek']}"
    else:
        src = img_path.as_uri() if img_path.exists() else ""

    # Per-panel focal point & zoom (defaults to top-weighted 50% 24% so heads are NEVER chopped off!)
    if "focal_x" in panel or "focal_y" in panel:
        obj_pos = f'{panel.get("focal_x", 50)}% {panel.get("focal_y", 24)}%'
    elif panel.get("pozice"):
        obj_pos = html.escape(panel["pozice"])
    else:
        obj_pos = "50% 24%"
    zm = panel.get("zoom", 1.0)
    transform_css = f" transform:scale({zm}); transform-origin:{obj_pos};" if zm and float(zm) != 1.0 else ""
    img_style = f' style="object-position:{obj_pos};{transform_css}"'

    bubbles_html = "\n".join(render_bubble(b, lang, i) for i, b in enumerate(panel.get("bubliny", [])))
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
        "battle_finale_3row": 3,
        "top_wide_bottom_2col_angled": 3,
        "top_2col_bottom_wide": 3,
        "top_wide_bottom_3panel": 4,
        "finale_4panel_angled": 4,
        "finale_4panel": 4,
        "dialogue_5panel": 5,
        "battle_boss_5panel": 5,
    }
    if layout in fixed_counts and len(panels) != fixed_counts[layout]:
        layout = "auto_grid"

    if layout == "top_wide_bottom_3panel" and len(panels) == 4:
        p0, p1, p2, p3 = [render_panel(panels[i], episode_dir, i, lang, web_base) for i in range(4)]
        grid_inner = f'<div class="row-top">{p0}</div><div class="row-bot">{p1}<div class="col-right">{p2}{p3}</div></div>'
    elif layout == "dialogue_5panel" and len(panels) == 5:
        p0, p1, p2, p3, p4 = [render_panel(panels[i], episode_dir, i, lang, web_base) for i in range(5)]
        grid_inner = f'<div class="row-top">{p0}</div><div class="row-mid">{p1}{p2}{p3}</div><div class="row-bot">{p4}</div>'
    elif layout == "finale_4panel_angled" and len(panels) == 4:
        p0 = render_panel(panels[0], episode_dir, 0, lang, web_base)
        p1 = render_panel(panels[1], episode_dir, 1, lang, web_base, "slot-mid-0")
        p2 = render_panel(panels[2], episode_dir, 2, lang, web_base, "slot-mid-1")
        p3 = render_panel(panels[3], episode_dir, 3, lang, web_base)
        grid_inner = f'<div class="row-top">{p0}</div><div class="row-mid">{p1}{p2}</div><div class="row-bot">{p3}</div>'
    elif layout == "finale_4panel" and len(panels) == 4:
        p0, p1, p2, p3 = [render_panel(panels[i], episode_dir, i, lang, web_base) for i in range(4)]
        grid_inner = f'<div class="row-top">{p0}</div><div class="row-mid">{p1}{p2}</div><div class="row-bot">{p3}</div>'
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
        kicker = "DARK CHRONICLES OF MONTELIEN" if lang == "en" else "TEMNÉ KRONIKY MONTELIENU"
        stamp = "MONTELIEN<br/>DARK EDITION<br/>01 / 2026"
        cover_overlay = f"""
        <div class="cover-overlay">
          <div class="cover-top">
            <div class="cover-issue-box">
              <div class="cover-issue-brand">MONTELIEN</div>
              <div class="cover-issue-num">{html.escape(meta.get('cislo', f"#{scenar['cislo_dilu']}"))}</div>
              <div class="cover-issue-sub">{issue_label}</div>
            </div>
            <div class="cover-masthead">
              <div class="cover-kicker">{kicker}</div>
              <div class="cover-series">{html.escape(serie)}</div>
            </div>
          </div>
          <div class="cover-bottom-row">
            <div class="cover-stamp">{stamp}</div>
            <div class="cover-bottom">
              <div class="cover-episode-title">{html.escape(sub)}</div>
              <div class="cover-footer">{html.escape(foot)}</div>
            </div>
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
  background: #050609;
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
        find_chrome(),
        "--headless=new",
        "--no-sandbox",
        "--disable-gpu",
        "--hide-scrollbars",
        "--force-device-scale-factor=1",
        "--window-size=1600,2400",
        "--virtual-time-budget=4000",
        f"--screenshot={out_png}",
        html_path.resolve().as_uri(),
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


def render_episode(episode: str = "01_boure_na_jezeru_amir", lang: str = "cs", only_pages: set[int] | None = None) -> dict:
    episode_dir = KOMIKS_DIR / "dily" / episode
    scenar = json.loads((episode_dir / "scenar.json").read_text(encoding="utf-8"))

    sub = "stranky" if lang == "cs" else "stranky_en"
    stranky_dir = episode_dir / sub
    stranky_dir.mkdir(parents=True, exist_ok=True)
    export_dir = episode_dir / "export"
    export_dir.mkdir(parents=True, exist_ok=True)

    rendered_pngs = []
    rendered_nums = []
    with tempfile.TemporaryDirectory(prefix="komiks_render_") as tmpdir:
        tmp = Path(tmpdir)
        for page in scenar["stranky"]:
            num = page["cislo"]
            out_png = stranky_dir / f"strana_{num:02d}.png"
            if only_pages is None or num in only_pages:
                html_file = tmp / f"strana_{num:02d}.html"
                html_file.write_text(render_page_html(page, scenar, episode_dir, lang=lang), encoding="utf-8")
                screenshot_html(html_file, out_png)
                rendered_nums.append(num)
                print(f"Rendered {out_png.name} ({out_png.stat().st_size // 1024} KB)", flush=True)
            if out_png.exists():
                rendered_pngs.append(out_png)

    total_pages = len(scenar["stranky"])
    pdf_built = False
    if len(rendered_pngs) < total_pages:
        print(
            f"Skipping full-issue PDF export: only {len(rendered_pngs)}/{total_pages} pages exist in {stranky_dir.name}.",
            flush=True,
        )
    else:
        suffix = "" if lang == "cs" else "_EN"
        raw_slug = scenar.get("pdf_slug") or ("Boure_na_jezeru_Amir" if scenar["cislo_dilu"] == 1 else episode)
        slug = re.sub(r"[^A-Za-z0-9_-]+", "_", str(raw_slug)).strip("_") or f"dil_{scenar['cislo_dilu']:02d}"
        pdf_name = f"Zlomena_pecet_{scenar['cislo_dilu']:02d}_{slug}{suffix}.pdf"
        out_pdf = export_dir / pdf_name
        build_pdf(rendered_pngs, out_pdf)
        pdf_built = True
        print(f"Built PDF: {out_pdf} ({out_pdf.stat().st_size // (1024 * 1024):.1f} MB)", flush=True)

    return {"rendered": rendered_nums, "pdf_built": pdf_built}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("episode", nargs="?", default="01_boure_na_jezeru_amir")
    parser.add_argument("--lang", choices=["cs", "en"], default="cs")
    parser.add_argument("--pages", default="", help="Comma-separated page numbers to render (default: all)")
    args = parser.parse_args()
    only_pages = {int(x) for x in args.pages.split(",") if x.strip()} if args.pages else None
    render_episode(args.episode, lang=args.lang, only_pages=only_pages)


if __name__ == "__main__":
    main()
