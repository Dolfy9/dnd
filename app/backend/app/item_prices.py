import json
import re
from functools import lru_cache

from .config import ROOT

RARITY_VALUES = {"common": 100, "uncommon": 400, "rare": 4000, "very rare": 40000, "legendary": 200000}
SCROLL_COSTS = (15, 25, 100, 150, 1000, 1500, 10000, 12500, 15000, 50000)
CONSUMABLES = {
    "Bag of Beans", "Bead of Force", "Bead of Nourishment", "Bead of Refreshment", "Candle of Invocation",
    "Deck of Illusions", "Dust of Disappearance", "Dust of Dryness", "Dust of Sneezing and Choking",
    "Elemental Gem", "Manual of Golems", "Sovereign Glue", "Universal Solvent", "Walloping Ammunition",
}


@lru_cache(maxsize=1)
def equipment_prices() -> dict:
    path = ROOT / "web/assets/srd/predmety.json"
    rows = json.loads(path.read_text(encoding="utf-8"))
    return {row["nazev"]: row["cena"] for row in rows if row.get("druh") == "běžný"
            and float(row.get("cena") or 0) > 0}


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
        or name in CONSUMABLES
    )
    value = RARITY_VALUES[rarity]
    value = value // 2 if consumable else value
    if variant and data.get("kategorie") in {"Armor", "Weapon"}:
        value += float(equipment_prices().get(variant[1], 0))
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
