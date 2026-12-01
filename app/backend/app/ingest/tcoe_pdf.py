"""Místní import textové vrstvy PDF Tasha's Cauldron of Everything."""
import argparse
import json
import os
import re
import shutil
from collections import Counter
from pathlib import Path
from unicodedata import normalize

SOURCE = "Tasha's Cauldron of Everything"
BOOK = "tcoe"
INDEX = Path(__file__).with_name("tcoe.tsv")
SECTIONS = {
    "puvod": ("Původ postavy", "Character Origins", "all"),
    "povolani": ("Artificer", "Artificer", "class"),
    "podtridy": ("Podtřídy", "Subclasses", "subclass"),
    "volby": ("Volitelné schopnosti povolání", "Optional Class Features", "glossary"),
    "featy": ("Featy", "Feats", "feat"),
    "patroni": ("Patroni družiny", "Group Patrons", "glossary"),
    "kouzla": ("Kouzla", "Spells", "spell"),
    "magie": ("Magická pravidla", "Magical Rules", "glossary"),
    "predmety": ("Magické předměty", "Magic Items", "item"),
    "vypravec": ("Nástroje vypravěče", "Dungeon Master's Tools", "glossary"),
    "pomocnici": ("Pomocníci", "Sidekicks", "glossary"),
    "prostredi": ("Nebezpečí prostředí", "Environmental Hazards", "glossary"),
    "hadanky": ("Hádanky", "Puzzles", "glossary"),
}


def _fold(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", normalize("NFKC", s).casefold())


def _unwrap(s: str) -> str:
    s = re.sub(r"\u00ad\s*\n\s*", "", s)
    return "\n".join(line.strip().replace("\u00ad", "") for line in s.strip().splitlines())


_HEADINGS = {
    "tools of the trade": "Tools of the Trade", "voice of authority": "Voice of Authority",
    "vigilant blessing": "Vigilant Blessing", "twilight sanctuary": "Twilight Sanctuary",
    "twilight shroud": "Twilight Shroud", "twinkling constellations": "Twinkling Constellations",
    "summon wildfire spirit": "Summon Wildfire Spirit", "telekinetic adept": "Telekinetic Adept",
    "bulwark of force": "Bulwark of Force", "visage of the astral self": "Visage of the Astral Self",
    "mortal bulwark": "Mortal Bulwark", "fey wanderer magic": "Fey Wanderer Magic",
    "beguiling twist": "Beguiling Twist", "misty wanderer": "Misty Wanderer",
    "writhing tide": "Writhing Tide", "whispers of the dead": "Whispers of the Dead",
    "wails from the grave": "Wails from the Grave", "tokens of the departed": "Tokens of the Departed",
    "ghost walk": "Ghost Walk", "ps10n1c spells": "Psionic Spells",
    "telepathic speech": "Telepathic Speech", "warping implosion": "Warping Implosion",
    "tentacle of the deeps": "Tentacle of the Deeps", "training in war and song": "Training in War and Song",
    "blade song": "Bladesong", "wizardly quill": "Wizardly Quill", "silver tongue": "Silver Tongue",
    "tool proficiency": "Tool Proficiency",
    "channel divinity twilight sanctuary": "Channel Divinity: Twilight Sanctuary",
}


def _trait_title(s: str) -> str:
    s = s.strip(" ·.")
    corrected = next((v for k, v in _HEADINGS.items() if _fold(s) == _fold(k)), None)
    if corrected:
        return corrected
    return re.sub(r"(?<= )\b(Of|The|With|And|In)\b|(?<=')S\b", lambda m: m[0].lower(), s.title())


def _traits(body: str) -> dict:
    lines = body.splitlines()
    starts = [(i - 1, int(m[1])) for i, line in enumerate(lines) if i > 0
              and (m := re.match(r"(\d+)(?:st|nd|rd|th)-leve\.?l?\b.*\bfe\s*ature\b",
                                 " ".join(lines[i:i+2]), re.I))]
    traits = {}
    for (i, level), (end, _) in zip(starts, [*starts[1:], (len(lines), 0)]):
        if lines[i] and len(lines[i]) < 90 and not re.search(r"[a-z]{2}", lines[i]):
            traits[_trait_title(lines[i])] = {"uroven": level, "text": " ".join(lines[i+2:end])}
    return traits


_SPELL_LEVEL = re.compile(r"(?:(\d)(?:st|nd|rd|th)-level\s+(\w+)|(\w+)\s+cantrip)", re.I)


def _metadata(kind: str, body: str) -> dict:
    if kind == "spell":
        line = body.split("\n", 1)[0].strip("_/ ")
        match = _SPELL_LEVEL.search(line)
        return {"typ": line, "uroven": int(match[1] or 0), "skola": (match[2] or match[3]).title()} if match else {}
    if kind == "item":
        lines = body.splitlines()[:12]
        starts = next((i for i, line in enumerate(lines) if _fold(line).startswith(
            ("wondrousitem", "weapon", "armor", "rod", "staff", "ring", "potion", "scroll", "wand"))), 0)
        intro = " ".join(lines[starts:starts+3])
        compact = _fold(intro)
        kinds = ("Wondrous item", "Weapon", "Armor", "Rod", "Staff", "Ring", "Potion", "Scroll", "Wand")
        category = next((x for x in kinds if compact.startswith(_fold(x))), "")
        rarity = re.search(r"(uncommon|veryrare|common|rare|legendary|artifact|rarityvaries)", compact)
        label = {"veryrare": "Very Rare", "rarityvaries": "Varies"}
        return {"kategorie": category, "vzacnost": label.get(rarity[1], rarity[1].title()) if rarity else "Varies",
                "attunement": "requiresattunement" in compact}
    return {}


def entries(pages: list[str]) -> list[dict]:
    rows = []
    cursor = (0, 0)
    for line in INDEX.read_text(encoding="utf-8").splitlines():
        if not line or line.startswith("#"):
            continue
        kind, group, page, title, source_heading = line.split("|")
        index = int(page) - 1
        heading = _fold(source_heading or title)
        lines = pages[index].splitlines()
        pos = next((i for i, content in enumerate(lines)
                    if (index, i) >= cursor and _fold(content) == heading
                    and (kind != "spell" or i + 1 < len(lines) and _SPELL_LEVEL.search(lines[i + 1]))), None)
        if pos is None:
            raise ValueError(f"PDF: nenalezen nadpis {title!r} (str. PDF {page})")
        rows.append((kind, group, title, index, pos))
        cursor = index, pos + 1

    out = []
    for (kind, group, title, index, pos), (_, _, _, end_index, end_pos) in zip(
        rows, [*rows[1:], ("", "", "", len(pages) - 1, 0)],
    ):
        last = max(i for i in range(index, end_index + 1)
                   if i == index or (pages[i].splitlines()[:end_pos] if i == end_index else pages[i].strip()))
        lines = pages[index].splitlines()[pos+1:end_pos if index == end_index else None]
        if end_index > index:
            for i in range(index + 1, end_index + 1):
                lines.extend(pages[i].splitlines()[:end_pos if i == end_index else None])
        body = _unwrap("\n".join(lines))
        data = {"zdroj": SOURCE, "legacy": True, "kniha": BOOK, "rok": 2020, "strana": index,
                "pdf_strany": [index + 1, last + 1], "text": body, "oddil": group,
                **_metadata(kind, body)}
        if kind == "subclass":
            data.update(trida=group, oddil="podtridy", rysy=_traits(body))
        out.append({"kind": kind, "key": f"{BOOK}:{title}", "name": title, "data": data})
    return out


def main() -> None:
    from pypdf import PdfReader

    from ..config import DATA_DIR
    from .. import db
    from . import rules

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf", type=Path)
    args = parser.parse_args()
    reader = PdfReader(args.pdf)
    if len(reader.pages) != 194:
        parser.error("Tento import očekává vydání PDF s 194 stranami a textovou vrstvou.")
    try:
        records = entries([page.extract_text() for page in reader.pages])
    except (ValueError, IndexError) as exc:
        parser.error(f"{exc}. Tento import očekává vydání PDF s 194 stranami a textovou vrstvou.")
    target = DATA_DIR / "tcoe.json"
    temporary = target.with_suffix(".tmp")
    with open(temporary, "w", opener=lambda path, flags: os.open(path, flags, 0o600), encoding="utf-8") as out:
        json.dump(records, out, ensure_ascii=False)
    archive = DATA_DIR / "tcoe.pdf"
    if args.pdf.resolve() != archive.resolve():
        with open(DATA_DIR / "tcoe.pdf.tmp", "wb", opener=lambda path, flags: os.open(path, flags, 0o600)) as private:
            with args.pdf.open("rb") as source:
                shutil.copyfileobj(source, private)
        (DATA_DIR / "tcoe.pdf.tmp").replace(archive)
    temporary.replace(target)
    db.init_schema()
    rules.load()
    print(dict(sorted(Counter(r["kind"] for r in records).items())))


if __name__ == "__main__":
    main()
