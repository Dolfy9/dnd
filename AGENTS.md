# Pokyny pro práci na projektu Montelien (pro Devina / AI asistenty)

Tento repozitář je **lore wiki a příprava D&D 5e kampaní** ve světě Montelien. Nejde o software.

## Jazyk a styl
- Veškerý obsah piš **česky** (s diakritikou). D&D mechaniky (kouzla, subclassy, schopnosti) nech v **angličtině** pod názvy z pravidel 2024 (funkční názvy a typy – kouzla, schopnosti, typy zranění, typy tvorů, stavy, akce – se nepřekládají). Popisné texty pravidel jsou česky (překlady v `web/assets/preklad/`).
- Názvy souborů: bez diakritiky, slova oddělená `_`, prefix podle typu (`Postava_`, `Mesto_`, `Quest_`, `Hadanka_`, `Sezeni_` ...).
- Tón: temné fantasy, politické intriky, ztracené vědění, náboženský útlak (Orden) vs. stará víra ve Stavitele.

## Pravidla hry: D&D 5e – verze 2024
- Základ: **Player's Handbook 2024, Dungeon Master's Guide 2024, Monster Manual 2025**. Terminologie 2024: *Species* (ne Race), *Background* dává ability score increases + Origin feat, subclass všude od 3. úrovně, Exhaustion −2 za úroveň, Weapon Mastery.
- Kouzla a schopnosti uváděj pod názvy z 2024 (např. Befuddlement, Shining Smite, Divine Smite je kouzlo).
- **Žádný legacy obsah.** Species, subclassy, featy, kouzla a předměty jen z knih pro pravidla 2024+ (PHB 2024, DMG 2024, MM 2025, Heroes of Faerûn, Ravenloft: The Horrors Within…). Starší (2014) obsah se nepoužívá ani jako alternativa.
- U každé postavy veď řádek **Převod na 2024**, kde je vidět, co se změnilo.
- Bohové a mýtické bytosti: avatar max. CR 30 (MM 2025).
- Pravidla ověřuj např. na http://dnd2024.wikidot.com nebo D&D Beyond (Free Rules 2024).

## Kánon – pravidla
1. **Kánon určuje uživatel (DM).** Nic, co je napsané, nepřepisuj ani "neopravuj" bez souhlasu – kromě zjevných překlepů.
2. Rozpory a nejasnosti nezapisuj potichu – přidej je do `Otevrene_otazky.md` a zeptej se.
3. Nový obsah, který vymyslíš ty (návrhy), označ v souboru řádkem `> **Stav:** návrh` dokud ho uživatel neschválí; schválený obsah má `> **Stav:** kánon` (u původních souborů z archivu se stav neuvádí = kánon).
4. Tajné informace pro DM (které hráči nesmí vidět) dávej do sekce `## Pro DM (tajné)`. Texty pro hráče (handouty) patří do `06_Knihy_a_Dokumenty/`.
5. Při přidání nové entity ji **prolinkuj** relativními Markdown odkazy (země ↔ město ↔ vládce ↔ frakce) a aktualizuj index spuštěním `python3 tools/kontrola.py --index`.
6. Používej šablony ze `_Sablony/`.

## Časová osa (zkráceně)
- **Éra Stavitelů** (-400 000 až -600 let) → končí **Temným dnem** (Ertusův pád / Zkáza Werenoru).
- **Éra vlády lidí** (-600 až -2 roky) → koruna Bririe, občanské války.
- **Éra Ordenského řádu věcí** (poslední 2 roky) → začala **Urkalským sněmem**.
- Rok 0 = začátek kampaně (přítomnost).

## Mapa a web
- Souřadnice míst: `11_Mapy/mista.json` → popisky `python3 tools/mapa.py` (Pillow). Nové místo s polohou přidej i sem.
- Web: `web/serve.sh` spustí `web/server.py` (MkDocs Material + API pro úpravy). Na webu jde upravit, přidat a smazat každou stránku, postavy (formulář) i místa na mapě – zapisuje se přímo do souborů repa. Navigace se generuje z nadpisů `# `. Sekce `## Pro DM` web skryje v režimu hráče.
- Postavy: data jsou v YAML hlavičce `postava:` (viz `_Sablony/Sablona_Postava.md`); AC, HP, záchrany, dovednosti, PB, spell DC a sloty dopočítává `web/assets/postava.js` podle pravidel 2024 (`web/assets/pravidla2024.json`). Používej jen species, subclassy, featy a kouzla z pravidel 2024 (PHB 2024, Heroes of Faerûn, Ravenloft: The Horrors Within).

## Struktura
Viz `README.md`. Kontrola odkazů: `python3 tools/kontrola.py` (bez závislostí, Python 3).
- Pravidla SRD 5.2.1 (CC-BY 4.0) jsou v `web/assets/srd/` (bestiář, předměty, featy, glosář) + kouzla v `web/assets/kouzla2024.json`. Odkaz na netvora/předmět/heslo v textu: `[Ghoul](#srd-bestiar-Ghoul)`, `[Longsword](#srd-predmety-Longsword)`, `[Prone](#srd-glosar-Prone)` – na webu otevře statblok/popis. Data obnovíš skripty mimo repo (Open5e API srd-2024, foundryvtt/dnd5e packs, PDF SRD).

## Lokální spuštění (Windows)
- `start.bat` v kořeni repa spustí wiki (http://localhost:8000) i aplikaci (http://localhost:8001) a otevře aplikaci v prohlížeči.
- Aplikace: FastAPI v `app/backend` (venv `app/backend/.venv`), data (SQLite DB, `.secret`, admin heslo) v `app/data/` – necommitovat. Servírovaný frontend je sestavený a commitnutý v `app/backend/app/static/`.
- Pracuje se v jediném checkoutu `C:\Users\dolfy\dnd` na větvi `dev`. Nezakládat další worktree – úpravy v nich se neslučují zpět automaticky.
- Testy: backend `app/backend/.venv/Scripts/python.exe -m pytest -q` (z `app/backend`), frontend `npm test` a `npm run lint` (z `app/frontend`). Testy `territoryBorders`/`topology` čtou skutečný `11_Mapy/svet.json`.
