import json
import re
from functools import lru_cache

from .config import ROOT

RARITY_VALUES = {"common": 100, "uncommon": 400, "rare": 4000, "very rare": 40000, "legendary": 200000}
SCROLL_COSTS = (15, 25, 100, 150, 1000, 1500, 10000, 12500, 15000, 50000)
CONSUMABLES = {
    "Bag of Beans", "Bead of Force", "Bead of Nourishment", "Bead of Refreshment", "Candle of Invocation",
    "Chime of Opening", "Deck of Illusions", "Dust of Disappearance", "Dust of Dryness",
    "Dust of Sneezing and Choking", "Efreeti Bottle", "Elemental Gem", "Helm of Brilliance",
    "Manual of Golems", "Necklace of Fireballs", "Ring of Three Wishes", "Rod of Absorption",
    "Scarab of Protection", "Sovereign Glue", "Talisman of Pure Good", "Talisman of Ultimate Evil",
    "Universal Solvent", "Walloping Ammunition",
}


@lru_cache(maxsize=1)
def equipment_rows() -> list[dict]:
    path = ROOT / "web/assets/srd/predmety.json"
    return [row for row in json.loads(path.read_text(encoding="utf-8"))
            if row.get("druh") == "běžný" and float(row.get("cena") or 0) > 0]


@lru_cache(maxsize=1)
def equipment_prices() -> dict:
    return {row["nazev"]: row["cena"] for row in equipment_rows()}


@lru_cache(maxsize=1)
def equipment_bases() -> dict[str, list[tuple[str, str]]]:
    bases: dict[str, list[tuple[str, str]]] = {"Armor": [], "Weapon": []}
    for row in equipment_rows():
        name, category = row["nazev"], row.get("kategorie")
        if category not in bases:
            continue
        bases[category].append((name, name))
        if category == "Armor" and name.endswith(" Armor"):
            bases[category].append((name.removesuffix(" Armor"), name))
    for options in bases.values():
        options.sort(key=lambda pair: len(pair[0]), reverse=True)
    return bases


def equipment_surcharge(name: str, category: str, variant: re.Match | None) -> float:
    if variant:
        name = variant[1]
    for label, base in equipment_bases().get(category, ()):
        if name == label or name.endswith((f" {label}", f" ({label})")) or name.startswith(f"{label} of "):
            return float(equipment_prices()[base])
    return 0


def item_price(name: str, data: dict) -> dict:
    if data.get("vlastni"):
        return data
    if data.get("cena") and str(data["cena"]) not in {"0", "0.0", "0.00"}:
        return data
    variant = re.fullmatch(r"(.+) \(\+([123])\)", name)
    rarity = str(data.get("vzacnost") or "").strip().casefold()
    if variant and data.get("kategorie") == "Armor" and variant[1] != "Shield":
        normalized = ("Rare", "Very Rare", "Legendary")[int(variant[2]) - 1]
        data = {**data, "vzacnost": normalized}
        rarity = normalized.casefold()
    if rarity == "artifact":
        return {**data, "cena": None, "cena_bezcenny": True}
    if rarity not in RARITY_VALUES:
        return {**data, "cena": equipment_prices().get(name)}
    level = re.fullmatch(r"Spell Scroll \((?:Level )?([1-9]|Cantrip)\)", name, re.IGNORECASE)
    if level or name == "Spell Scroll of Fireball":
        rank = 3 if not level else (0 if level[1].casefold() == "cantrip" else int(level[1]))
        return {**data, "cena": 2 * SCROLL_COSTS[rank], "cena_odhad": "scribe"}
    if name.startswith("Spell Scroll"):
        return {**data, "cena": None}
    consumable = (
        data.get("kategorie") in {"Potion", "Ammunition", "Scroll"}
        or name.startswith(("Ammunition ", "Feather Token (", "Oil of "))
        or name.endswith(" Ammunition")
        or name in CONSUMABLES
    )
    value = RARITY_VALUES[rarity]
    value = value // 2 if consumable else value
    value += equipment_surcharge(name, data.get("kategorie", ""), variant)
    if value.is_integer():
        value = int(value)
    return {**data, "cena": value, "cena_odhad": "rarity"}


def price_label(data: dict, lang: str = "cs") -> str:
    if data.get("cena_bezcenny"):
        return "Priceless" if lang == "en" else "Nevyčíslitelná"
    value = data.get("cena")
    if value is None or value == "":
        return "—"
    text = str(value)
    if re.fullmatch(r"[0-9]+(?:\.[0-9]+)?", text):
        text += " GP"
    if data.get("cena_odhad") == "rarity":
        text += " (rarity estimate)" if lang == "en" else " (odhad dle vzácnosti)"
    elif data.get("cena_odhad") == "scribe":
        text += " (based on scribing cost)" if lang == "en" else " (podle nákladů na přepis)"
    return text
