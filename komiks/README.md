# Zlomená pečeť — Komiksový subprojekt (`komiks/`)

Samostatný, znovupoužitelný komiksový subprojekt v rámci repozitáře `dnd` (svět Montelien). Veškerá stylizace, proporce postav, typografie, bubliny a rozvržení stránek jsou řízené datově, aby všechny budoucí díly držely 100% jednotný temný komiksový styl (Dark Marvel).

## Struktura

- `stylova_bible.json` — definice vizuálního stylu, barevné palety, formátu stránek (`1600×2400`, poměr 2:3) a pravidel konzistence.
- `postavy.json` — kanonický registr postav (vzhled, výškové proporce, odkazy na referenční listy).
- `reference/` — kanonické referenční listy postav a prostředí (předávají se jako vizuální reference při generování každého panelu).
- `dily/` — jednotlivé díly série:
  - `index.json` — seznam vydaných dílů pro webovou čtečku.
  - `01_boure_na_jezeru_amir/` — 1. díl (*Bouře na jezeru Amir*, 18 stran):
    - `scenar.json` — kompletní scénář, rozvržení panelů, české bubliny, vypravěčské rámečky a SFX.
    - `panely/` — vygenerované ilustrace jednotlivých panelů.
    - `stranky/` — vyrenderované finální stránky ve vysokém rozlišení (PNG).
    - `export/` — kompletní tiskové PDF celého dílu.
- `src/render.py` — generátor finálních stránek (HTML → PNG přes headless Chrome + spojení do PDF).
- `reader/` — interaktivní webová čtečka komiksu (jednostránkový i dvoustránkový režim, lupa, klávesové šipky, galerie postav).

## Jak přidat další díl

1. Vytvoř složku `komiks/dily/02_nazev_dilu/{panely,stranky,export}`.
2. Napiš `scenar.json` podle formátu 1. dílu (využij stejné `reference/` listy z `postavy.json`, případně přidej nové postavy).
3. Vygeneruj panely do `panely/` s připojenými referenčními listy z `komiks/reference/`.
4. Přidej díl do `komiks/dily/index.json` a spusť:

```bash
python3 komiks/src/render.py 01_boure_na_jezeru_amir
```

## Spuštění webové čtečky a editoru scénáře

```bash
python3 komiks/src/server.py
# Čtečka (CZ/EN): http://127.0.0.1:8766/reader/
# Editor scénáře: http://127.0.0.1:8766/editor/
```
