# Mapy

![Mapa Montelienu](Montelien_mapa.jpg)

Barevná mapa je **přímo tvoje kresba**: fotka je vyrovnaná, bez stínů, moře a pevnina jsou obarvené a ruční nápisy zemí nahrazené sázeným písmem. Žádné tvary se nepřekreslují. Podrobný rozbor všeho, co na kresbě je: [Analýza mapy](Analyza_mapy.md).

| Soubor | Popis |
|---|---|
| [Montelien_mapa.jpg](Montelien_mapa.jpg) | Barevná mapa s popisky (3072×2160). |
| [Montelien_mapa_vyrovnana.jpg](Montelien_mapa_vyrovnana.jpg) | Vyrovnaná černobílá kresba (2048×1440) – souřadnice v `mista.json` odpovídají tomuto obrázku. |
| [Montelien_mapa_foto.jpg](Montelien_mapa_foto.jpg) | Původní fotka mapy (DM). |
| [Montelien_satelit.webp](Montelien_satelit.webp), [Montelien_oblaka.webp](Montelien_oblaka.webp) | Satelitní podklad a vypínatelná oblačnost. Podklad vychází z vektorové pevniny a biomů v `svet.json`; značky, hranice, cesty a řeky se kreslí zvlášť. |
| [mista.json](mista.json) | Místa na mapě (souřadnice, popisky, odkazy) – pro barevnou i interaktivní mapu. |
| [Analyza_mapy.md](Analyza_mapy.md) | Rozbor kresby po dílech: popisky, sídla, symboly. |
| [Geografie.md](Geografie.md) | Měřítko, cestování, jisté vs. odhad. |

## Úpravy
- Místo / popisek: uprav `mista.json` a spusť `python3 tools/mapa.py` (`--debug` vykreslí body a rámečky nápisů).
- Po změně obrysu pevniny nebo biomů přegeneruj satelitní podklad příkazem `python3 tools/svet_satelit.py` (Pillow, NumPy, SciPy). Generátor neupravuje žádné souřadnice ani lore.
- V aplikaci otevři **Editor → Audit**. Kontrola porovnává povrch a dostupné politické polygony s polohou bodu, neověřuje je jako kánon. Návrh lze vyzkoušet v místním konceptu; do společné mapy se změna zapíše až přes **Uložit**.
- [Záznam schválených přesunů](presuny_atlasu.json) uchovává původní a nové souřadnice míst i ilustrací. V **Editor → Audit → Schválené přesuny** lze jednotlivé přesuny vrátit do konceptu.
- Menkant zůstává na původním bodě na největším z Jižních ostrovů. Návrhový polygon území tento ostrov nepokrývá, proto Audit u Menkantu používá obrys ostrova.
- Je-li bod přesunut jinam než ruční nápis na kresbě, `popisek.stred_masky` určuje původní střed masky; nový text se nadále sází u bodu.
- Na mapě DM jsou sídla jen jako kroužky bez jmen; v `mista.json` jsou jako „Sídlo (bez jména)“. Až určíš, který kroužek je které město, přejmenuju je.
