# Montelien – D&D 5e (2024) kampaň a univerzum

![Mapa Montelienu](11_Mapy/Montelien_mapa.jpg)

Svět, který stvořil uprchlý Ferienec **Ertus Potřísněný** a jeho děti – **Turandar (Stavitelé)**. Po **Temném dni** leží slavná říše v troskách, lidé vládnou rozdrobeným zemím a poslední dva roky nad nimi tiše vládne **Ordenský řád** Otce Samuela. V podzemí měst se ozývá **Odboj Svobodných**.

- Začni u: [Historie Montelienu](01_Svet/Historie_Montelienu.md)
- Rozpory a otázky k rozhodnutí: [Otevrene_otazky.md](Otevrene_otazky.md)
- Pravidla psaní a kánonu: [AGENTS.md](AGENTS.md)
- Šablony: [_Sablony/](_Sablony/)
- Mapa: [11_Mapy/](11_Mapy/Geografie.md)
- Web (wiki s vyhledáváním, interaktivní mapou, character sheety a úpravami všeho přímo v prohlížeči): `pip install -r web/requirements.txt && web/serve.sh` → http://localhost:8000
- Pravidla: **D&D 5e 2024** (PHB 2024, DMG 2024, MM 2025)

## Lokální vývoj aplikace React / FastAPI

Aktuální aplikace je v `app/frontend` a `app/backend` (nikoli starý wiki-server).
Backend vyžaduje **Python 3.13+** kvůli práci s přesným formátováním souborů
(`Path.read_text(newline=...)`); frontend Node.js 20+.
Z kořene repozitáře, ve dvou terminálech:

```sh
python3.13 -m venv .venv
source .venv/bin/activate
pip install -e './app/backend[dev]'
cd app/backend
MONT_ADMIN_PASSWORD=montelien-local uvicorn app.main:app --host 127.0.0.1 --port 8001
```

```sh
cd app/frontend
npm ci
npm run dev -- --host 127.0.0.1 --port 5173
```

Otevři http://localhost:5173/ (API na http://localhost:8001/).
Při prvním spuštění se vytvoří účet `admin` s uvedeným lokálním heslem;
existující účet se nepřepisuje. Bez proměnné se vygenerované přihlašovací
údaje vypíší při startu a uloží do `app/data/admin_password.txt`.
Uvedené heslo je pouze pro lokální vývoj. Před zpřístupněním služby mimo
vlastní počítač nastav vlastní silné heslo; uvedené příkazy naslouchají jen lokálně.
Pro veřejný Vite preview nastav případně
`__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS=.preview.devinapps.com`.
Watcher sleduje zápisy a přejmenování obsahu, nikoli samotné čtení.

### Náhled obnovy obrysů států

Když hranice v atlasu nesedí na zvýraznění, lze z aktuálních hranic a pobřeží
připravit nové obrysy. Příkazy spusť z kořene repozitáře:

```sh
python -m pip install "shapely>=2,<3"
python tools/obnovit_obrysy.py 11_Mapy/svet.json 11_Mapy/mista.json
python tools/obnovit_obrysy.py 11_Mapy/svet.json 11_Mapy/mista.json --vystup svet_nahled.json
```

První běh vypíše jen výsledky. Druhý vytvoří novou kopii a odmítne přepsat
existující soubor. Porovnej ji v oddělené kopii atlasu, kde ji můžeš použít
jako `11_Mapy/svet.json`. Až po kontrole si původní mapu zazálohuj a nahraď ji
náhledem. Nástroj mění jen obrysy území, nikoli čáry hranic ani popisky.

Popisky určují vlastníky uzavřených ploch. Když hranice nenavazují nebo v jedné
ploše leží více popisků, nástroj nevymýšlí novou hranici: nejednoznačné obrysy
ponechá. Takové hranice nejprve dopoj v editoru a spusť náhled znovu.
Statistika měří vzdálenost od pojmenovaných čar hranic k obrysu; pomlčka
znamená, že území nemá pojmenovanou hranici.

### Místní doplněk: Tasha's Cauldron of Everything (Legacy)

Máš-li vlastní 194stránkové PDF s textovou vrstvou, spusť z `app/backend`
příkaz se stejným `MONT_DATA`, které používá backend:

```sh
python -m pip install pypdf
python -m app.ingest.tcoe_pdf "/cesta/k/Tashas_Cauldron_of_Everything.pdf"
```

Výpis z knihy i PDF zůstávají v datovém adresáři aplikace; nepatří do Gitu.
V katalozích a Příručce zapni **Zobrazit Legacy**. Příručka pak přidá kapitolu
Tasha's Cauldron of Everything. Automatický výpis může mít chyby v rozložení
sloupců a tabulek; odkaz v detailu otevře původní stranu PDF po přihlášení.
Import nemění výchozí možnosti při tvorbě postavy.

## Struktura

| Složka | Obsah |
|---|---|
| `01_Svet/` | Historie, kosmologie, panteon; `Mista/` = divoké regiony a mýtická místa |
| `02_Zeme/` | Státy a regiony |
| `03_Mesta/` | Města a pevnosti |
| `04_Postavy/` | Stavitelé a bohové, vládci, NPC kampaně |
| `05_Frakce/` | Ordenský řád, Odboj Svobodných, cechy, kulty |
| `06_Knihy_a_Dokumenty/` | Herní texty / handouty pro hráče |
| `07_Kampane/` | Kampaně (oblouky příběhu) |
| `08_Questy/` | Questy a dobrodružství |
| `09_Hadanky/` | Hádanky, šifry, pasti |
| `10_Sezeni/` | Záznamy z odehraných sezení |
| `11_Mapy/` | Mapy |

Po přidání souborů spusť `python3 tools/kontrola.py --index` – přegeneruje obsah níže a zkontroluje odkazy.
Repo je kompatibilní i s [Obsidianem](https://obsidian.md) (stačí otevřít složku jako vault).

## Obsah

<!-- INDEX -->

### [01_Svet](01_Svet/)
- **Mista**
  - [Divoký Sever](01_Svet/Mista/Divoky_Sever.md)
  - [Fornheim – Zamrzlá tvrz](01_Svet/Mista/Fornheim.md)
  - [Hinai Mihi – Prales neviditelných](01_Svet/Mista/Hinai_Mihi.md)
  - [Jezero Amir a Kop Aram](01_Svet/Mista/Jezero_Amir_a_Kop_Aram.md)
  - [Moře a ostrovy Montelienu](01_Svet/Mista/More_a_ostrovy.md)
  - [Sirin – Ztracené město elfů](01_Svet/Mista/Sirin.md)
  - [Tali](01_Svet/Mista/Tali.md)
  - [Trosky Dräaru](01_Svet/Mista/Trosky_Draaru.md)
  - [Urkal a Urkalský palác](01_Svet/Mista/Urkal.md)
  - [Východní hvozd – Tirentova říše](01_Svet/Mista/Vychodni_hvozd.md)
  - [Západní hvozd a Ertinova hora](01_Svet/Mista/Zapadni_hvozd_a_Ertinova_hora.md)
- [Kompletní Historie a Základ Světa Montelienu](01_Svet/Historie_Montelienu.md)
- [Kosmologie – Ferien a svět Montelien](01_Svet/Kosmologie_Ferien.md)
- [Panteon – Turandar (Stavitelé)](01_Svet/Panteon.md)

### [02_Zeme](02_Zeme/)
- [Banerbo](02_Zeme/Banerbo.md)
- [Nezávislá Država Knärghae Zia](02_Zeme/Drzava_Knarghae_Zia.md)
- [Elfský Stát Nölien](02_Zeme/Elfsky_Stat_Nolien.md)
- [Imatoma](02_Zeme/Imatoma.md)
- [Khaeraz](02_Zeme/Khaeraz.md)
- [Klanové Země Mönohen](02_Zeme/Klanove_Zeme_Monohen.md)
- [Království Briria](02_Zeme/Kralovstvi_Briria.md)
- [Království Imonir](02_Zeme/Kralovstvi_Imonir.md)
- [Knížectví Khärghae Zia](02_Zeme/Kralovstvi_Kharghae_Zia.md)
- [Království Laertmund](02_Zeme/Kralovstvi_Laertmund.md)
- [Provincie Nöet](02_Zeme/Provincie_Noet.md)
- [Svobodné Jižní Ostrovy](02_Zeme/Svobodne_Jizni_Ostrovy.md)
- [Svobodné Město Miria](02_Zeme/Svobodne_Mesto_Miria.md)
- [Svobodné Město Werenor](02_Zeme/Svobodne_Mesto_Werenor.md)
- [Teokracie Orden](02_Zeme/Teokracie_Orden.md)
- [Země Zairam](02_Zeme/Zeme_Zairam.md)

### [03_Mesta](03_Mesta/)
- [Město Dar Kemmar](03_Mesta/Mesto_Dar_Kemmar.md)
- [Město Imonir](03_Mesta/Mesto_Imonir.md)
- [Město Kaer](03_Mesta/Mesto_Kaer.md)
- [Město Kop Aram](03_Mesta/Mesto_Kop_Aram.md)
- [Město Menkant](03_Mesta/Mesto_Menkant.md)
- [Město Mictima](03_Mesta/Mesto_Mictima.md)
- [Město Miria](03_Mesta/Mesto_Miria.md)
- [Město Octowerin](03_Mesta/Mesto_Octowerin.md)
- [Město Owappa](03_Mesta/Mesto_Owappa.md)
- [Město Pertam](03_Mesta/Mesto_Pertam.md)
- [Město Tel Palentin](03_Mesta/Mesto_Tel_Palentin.md)
- [Město Werenor](03_Mesta/Mesto_Werenor.md)
- [Město Wortmir](03_Mesta/Mesto_Wortmir.md)
- [Město Yotter](03_Mesta/Mesto_Yotter.md)
- [Město Orden (Pevnost)](03_Mesta/Pevnost_Orden.md)

### [04_Postavy](04_Postavy/)
- **NPC**
  - [Grumbar Okkdun](04_Postavy/NPC/Pirati_z_Amiru/Postava_Grumbar_Okkdun.md)
  - [Lunno Fennwick](04_Postavy/NPC/Pirati_z_Amiru/Postava_Lunno_Fennwick.md)
  - [Myrtaia Velossa](04_Postavy/NPC/Pirati_z_Amiru/Postava_Myrtaia_Velossa.md)
  - [Odrion Tessamar](04_Postavy/NPC/Pirati_z_Amiru/Postava_Odrion_Tessamar.md)
  - [Velmora Ishtane](04_Postavy/NPC/Pirati_z_Amiru/Postava_Velmora_Ishtane.md)
  - [Ilien Vaerisse](04_Postavy/NPC/Pirati_z_Opile_fretky/Postava_Ilien_Vaerisse.md)
  - [Kurrath Ozgunzi](04_Postavy/NPC/Pirati_z_Opile_fretky/Postava_Kurrath_Ozgunzi.md)
  - [Mattrun Kolgha](04_Postavy/NPC/Pirati_z_Opile_fretky/Postava_Mattrun_Kolgha.md)
  - [Pallis Zirrwick](04_Postavy/NPC/Pirati_z_Opile_fretky/Postava_Pallis_Zirrwick.md)
  - [Varthel Krosk](04_Postavy/NPC/Pirati_z_Opile_fretky/Postava_Varthel_Krosk.md)
  - [Kharr](04_Postavy/NPC/Pirati_ze_Zairamu/Postava_Kharr.md)
  - [Ne-Maru Solkai](04_Postavy/NPC/Pirati_ze_Zairamu/Postava_Ne_Maru_Solkai.md)
  - [Orgvak Thruzh](04_Postavy/NPC/Pirati_ze_Zairamu/Postava_Orgvak_Thruzh.md)
  - [Pibbo Quillanby](04_Postavy/NPC/Pirati_ze_Zairamu/Postava_Pibbo_Quillanby.md)
  - [Zaffrai Ambrakhet](04_Postavy/NPC/Pirati_ze_Zairamu/Postava_Zaffrai_Ambrakhet.md)
  - ["Slepý" Corvin (Vůdce Odboje)](04_Postavy/NPC/Postava_Corvin.md)
  - [Dluben](04_Postavy/NPC/Postava_Dluben.md)
  - [Kazi Nocostřel (Průvodce)](04_Postavy/NPC/Postava_Kazi.md)
  - [Inkvizitor Vaelen (NPC Antagonista)](04_Postavy/NPC/Postava_Vaelen.md)
  - [Ysmera Vanthal (Šedá kronikářka)](04_Postavy/NPC/Postava_Ysmera_Vanthal.md)
  - [Ederhan Vossk](04_Postavy/NPC/Straz_Wortmiru/Postava_Ederhan_Vossk.md)
  - [Morn](04_Postavy/NPC/Straz_Wortmiru/Postava_Morn.md)
  - [Vorek Hald](04_Postavy/NPC/Straz_Wortmiru/Postava_Vorek_Hald.md)
  - [Agnar Wogot](04_Postavy/NPC/Wortmir/Postava_Agnar_Wogot.md)
  - [Aumric Dhole](04_Postavy/NPC/Wortmir/Postava_Aumric_Dhole.md)
  - [Auvel](04_Postavy/NPC/Wortmir/Postava_Auvel.md)
  - [Baldrok Ghorrund](04_Postavy/NPC/Wortmir/Postava_Baldrok_Ghorrund.md)
  - [Brakka Ruun](04_Postavy/NPC/Wortmir/Postava_Brakka_Ruun.md)
  - [Brannok Thuragh](04_Postavy/NPC/Wortmir/Postava_Brannok_Thuragh.md)
  - [Bryk Stalgar](04_Postavy/NPC/Wortmir/Postava_Bryk_Stalgar.md)
  - [Corvas Melleth](04_Postavy/NPC/Wortmir/Postava_Corvas_Melleth.md)
  - [Ditrian Vael](04_Postavy/NPC/Wortmir/Postava_Ditrian_Vael.md)
  - [Durvek Ghorrund](04_Postavy/NPC/Wortmir/Postava_Durvek_Ghorrund.md)
  - [Ennora Thask](04_Postavy/NPC/Wortmir/Postava_Ennora_Thask.md)
  - [Eskar Bharrin](04_Postavy/NPC/Wortmir/Postava_Eskarn_Bharrin.md)
  - [Fiach Ballan](04_Postavy/NPC/Wortmir/Postava_Fiach_Ballan.md)
  - [Ghrent](04_Postavy/NPC/Wortmir/Postava_Ghrent.md)
  - [Gorrum Orrmak](04_Postavy/NPC/Wortmir/Postava_Gorrum_Orrmak.md)
  - [Grenn Ghorrund](04_Postavy/NPC/Wortmir/Postava_Grenn_Ghorrund.md)
  - [Grubnik](04_Postavy/NPC/Wortmir/Postava_Grubnik.md)
  - [Gurdak Vollund](04_Postavy/NPC/Wortmir/Postava_Gurdak_Vollund.md)
  - [Haldrak Wennk](04_Postavy/NPC/Wortmir/Postava_Haldrak_Wennk.md)
  - [Hegrim Oszt](04_Postavy/NPC/Wortmir/Postava_Hegrim_Oszt.md)
  - [Hraska Ghorrund](04_Postavy/NPC/Wortmir/Postava_Hraska_Ghorrund.md)
  - [Hrogan Ysgarth](04_Postavy/NPC/Wortmir/Postava_Hrogan_Ysgarth.md)
  - [Iobhar](04_Postavy/NPC/Wortmir/Postava_Iobhar.md)
  - [Jorvak Kettrun](04_Postavy/NPC/Wortmir/Postava_Jorvak_Kettrun.md)
  - [Kaellith Vorr](04_Postavy/NPC/Wortmir/Postava_Kaellith_Vorr.md)
  - [Kavak Thunnari](04_Postavy/NPC/Wortmir/Postava_Kavak_Thunnari.md)
  - [Ketta Brunnvar](04_Postavy/NPC/Wortmir/Postava_Ketta_Brunnvar.md)
  - [Kordrash Vehkar](04_Postavy/NPC/Wortmir/Postava_Kordrash_Vehkar.md)
  - [Lenvar Ilmarin](04_Postavy/NPC/Wortmir/Postava_Lenvar_Ilmarin.md)
  - [Lirra Benn](04_Postavy/NPC/Wortmir/Postava_Lirra_Benn.md)
  - [Lisvar Mjörgen](04_Postavy/NPC/Wortmir/Postava_Lisvar_Mjorgen.md)
  - [Meruth Al Benar](04_Postavy/NPC/Wortmir/Postava_Meruth_Al_Benar.md)
  - [Morgath Kelvarr](04_Postavy/NPC/Wortmir/Postava_Morgath_Kelvarr.md)
  - [Myrrin Tobel](04_Postavy/NPC/Wortmir/Postava_Myrrin_Tobel.md)
  - [Nibbek Quorrin](04_Postavy/NPC/Wortmir/Postava_Nibbek_Quorrin.md)
  - [Nyavel](04_Postavy/NPC/Wortmir/Postava_Nyavel.md)
  - [Odvar Tennick](04_Postavy/NPC/Wortmir/Postava_Odvar_Tennick.md)
  - [Ollo Pembrick](04_Postavy/NPC/Wortmir/Postava_Ollo_Pembrick.md)
  - [Orrilin Tock](04_Postavy/NPC/Wortmir/Postava_Orrilin_Tock.md)
  - [Orvane Tesk](04_Postavy/NPC/Wortmir/Postava_Orvane_Tesk.md)
  - [Ostrik Ghorrund](04_Postavy/NPC/Wortmir/Postava_Ostrik_Ghorrund.md)
  - [Rikko Vashel](04_Postavy/NPC/Wortmir/Postava_Rikko_Vashel.md)
  - [Ruskar Brannuth](04_Postavy/NPC/Wortmir/Postava_Ruskar_Brannuth.md)
  - [Saelwen Iriscael](04_Postavy/NPC/Wortmir/Postava_Saelwen_Iriscael.md)
  - [Sarvenne Ulgard](04_Postavy/NPC/Wortmir/Postava_Sarvenne_Ulgard.md)
  - [Sev](04_Postavy/NPC/Wortmir/Postava_Sev.md)
  - [Severan Malth](04_Postavy/NPC/Wortmir/Postava_Severan_Malth.md)
  - [Sola Eredin](04_Postavy/NPC/Wortmir/Postava_Sola_Eredin.md)
  - [Tamsel Kier](04_Postavy/NPC/Wortmir/Postava_Tamsel_Kier.md)
  - [Thaelin Avaressë](04_Postavy/NPC/Wortmir/Postava_Thaelin_Avaresse.md)
  - [Tharashtai](04_Postavy/NPC/Wortmir/Postava_Tharashtai.md)
  - [Tizzi Nobbelwyn](04_Postavy/NPC/Wortmir/Postava_Tizzi_Nobbelwyn.md)
  - [Torva Kier](04_Postavy/NPC/Wortmir/Postava_Torva_Kier.md)
  - [Ughrak Senn](04_Postavy/NPC/Wortmir/Postava_Ughrak_Senn.md)
  - [Ulh-Varra](04_Postavy/NPC/Wortmir/Postava_Ulh_Varra.md)
  - [Urvik Stalgar](04_Postavy/NPC/Wortmir/Postava_Urvik_Stalgar.md)
  - [Ve-Shakir Ommet](04_Postavy/NPC/Wortmir/Postava_Ve_Shakir_Ommet.md)
  - [Vessarine Kroll](04_Postavy/NPC/Wortmir/Postava_Vessarine_Kroll.md)
  - [Wenno Kelvarr](04_Postavy/NPC/Wortmir/Postava_Wenno_Kelvarr.md)
  - [Wulvar Dhenn](04_Postavy/NPC/Wortmir/Postava_Wulvar_Dhenn.md)
  - [Ysheth](04_Postavy/NPC/Wortmir/Postava_Ysheth.md)
  - [Zemra Ashketh](04_Postavy/NPC/Wortmir/Postava_Zemra_Ashketh.md)
- **Stavitele a Bohove**
  - [Antemius – Pán Snů a Strachu](04_Postavy/Stavitele_a_Bohove/Postava_Antemius.md)
  - [Corthrin](04_Postavy/Stavitele_a_Bohove/Postava_Corthrin.md)
  - [Eligon](04_Postavy/Stavitele_a_Bohove/Postava_Eligon.md)
  - [Ertin](04_Postavy/Stavitele_a_Bohove/Postava_Ertin.md)
  - [Ertus Potřísněný](04_Postavy/Stavitele_a_Bohove/Postava_Ertus.md)
  - [Irtis "Ohnivá"](04_Postavy/Stavitele_a_Bohove/Postava_Irtis.md)
  - [Tirent "Moudrý"](04_Postavy/Stavitele_a_Bohove/Postava_Tirent.md)
  - [Zaira – Patronka Života](04_Postavy/Stavitele_a_Bohove/Postava_Zaira.md)
- **Vladci**
  - [Arcimág Breffan](04_Postavy/Vladci/Postava_Breffan.md)
  - [Král Forpa VII.](04_Postavy/Vladci/Postava_Forpa_VII.md)
  - [Král Iridin III.](04_Postavy/Vladci/Postava_Iridin_III.md)
  - [Král Istuvion](04_Postavy/Vladci/Postava_Istuvion.md)
  - [Kněžka Mi-Komde](04_Postavy/Vladci/Postava_Mi_Komde.md)
  - [Náčelník Oltar](04_Postavy/Vladci/Postava_Oltar.md)
  - [Otec Samuel (Hlava Ordenu)](04_Postavy/Vladci/Postava_Otec_Samuel.md)
  - [Primas Pertham](04_Postavy/Vladci/Postava_Pertham.md)
  - [Král Quento](04_Postavy/Vladci/Postava_Quento.md)
  - [Aettar Szkunzi](04_Postavy/Vladci/Postava_Szkunzi.md)
  - [Konzul Timopeus](04_Postavy/Vladci/Postava_Timopeus.md)
  - [Král Veanor I.](04_Postavy/Vladci/Postava_Veanor_I.md)
  - [Vévoda Wort XXIV.](04_Postavy/Vladci/Postava_Wort_XXIV.md)
  - [Královna Yuthika](04_Postavy/Vladci/Postava_Yuthika.md)
- [Csyan Marcian](04_Postavy/Postava_Csyan_Marcian.md)
- [Que Dluben](04_Postavy/Postava_Que_Dluben.md)
- [Quenthel Canraeh [Kvintel Kanrech]](04_Postavy/Postava_Quenthel_Canraeh_Kvintel_Kanrech.md)

### [05_Frakce](05_Frakce/)
- [Důlní parta Hlubin](05_Frakce/Dulni_Parta_Hlubin.md)
- [Karavany a průsmyky](05_Frakce/Karavany_a_Prusmyky.md)
- [Klan Ghorrund — kovářský klan](05_Frakce/Klan_Ghorrund.md)
- [Odboj Svobodných](05_Frakce/Odboj_Svobodnych.md)
- [Ordenská správa Wortmiru](05_Frakce/Ordenska_Sprava_Wortmiru.md)
- [Ordenský řád](05_Frakce/Ordensky_Rad.md)
- [Pašeráci z Hlubin](05_Frakce/Paseraci_z_Hlubin.md)
- [Piráti z Amiru](05_Frakce/Pirati_z_Amiru.md)
- [Piráti z Opilé fretky](05_Frakce/Pirati_z_Opile_fretky.md)
- [Piráti ze Zairamu](05_Frakce/Pirati_ze_Zairamu.md)
- [Popelná ulička](05_Frakce/Popelna_Ulicka.md)
- [Runová dílna a učenci](05_Frakce/Runova_Dilna_a_Ucenci.md)
- [Štamgasti Kladiva a výhně](05_Frakce/Stamgasti_Kladiva_a_Vyhne.md)
- [Stráž Wortmiru](05_Frakce/Straz_Wortmiru.md)
- [Tajná obec Irtis](05_Frakce/Tajna_Obec_Irtis.md)
- [Trh u Horní brány](05_Frakce/Trh_Horni_Brany.md)

### [06_Knihy_a_Dokumenty](06_Knihy_a_Dokumenty/)
- [Odpárané oči Urkalu](06_Knihy_a_Dokumenty/Kniha_01_Odparane_Oci_Urkalu.md)
- [Kodex Řádu a Pořádku (Kniha I.)](06_Knihy_a_Dokumenty/Kniha_02_Kodex_Radu_a_Poradku.md)
- [Průvodce Divokými Kraji](06_Knihy_a_Dokumenty/Kniha_03_Zapisnik_Stareho_Cestovatele.md)
- [Píseň o Prvním ostrově](06_Knihy_a_Dokumenty/Kniha_04_Pisen_o_Prvnim_ostrove.md)
- [O pěti dětech Ertusových](06_Knihy_a_Dokumenty/Kniha_05_O_peti_detech.md)
- [Kronika Temného dne (Zkáza Werenoru)](06_Knihy_a_Dokumenty/Kniha_06_Kronika_Temneho_dne.md)
- [Šest set let koruny](06_Knihy_a_Dokumenty/Kniha_07_Sest_set_let_koruny.md)
- [Rejstřík správy Ordenu (Tajné)](06_Knihy_a_Dokumenty/Kniha_08_Rejstrik_spravy_Ordenu.md)
- [Dvě sestry Zhie](06_Knihy_a_Dokumenty/Kniha_09_Dve_sestry_Zhie.md)
- [Deník z Dräaru](06_Knihy_a_Dokumenty/Kniha_10_Denik_z_Draaru.md)
- [Sny ze severu](06_Knihy_a_Dokumenty/Kniha_11_Sny_ze_severu.md)
- [Poslední listy z Hinai Mihi](06_Knihy_a_Dokumenty/Kniha_12_Posledni_listy_z_Hinai_Mihi.md)
- [O Ferienu a jeho knězích](06_Knihy_a_Dokumenty/Kniha_13_O_Ferienu_a_jeho_knezich.md)
- [Elfské letopisy Nölienu](06_Knihy_a_Dokumenty/Kniha_14_Elfske_letopisy.md)
- [Zaiřin herbář](06_Knihy_a_Dokumenty/Kniha_15_Zairin_herbar.md)
- [Kodex Řádu a Pořádku (Kniha II.) – Dodatek o správě zemí](06_Knihy_a_Dokumenty/Kniha_16_Kodex_Radu_a_Poradku_II.md)
- [Lodní deník z Menkantu](06_Knihy_a_Dokumenty/Kniha_17_Lodni_denik_z_Menkantu.md)
- [Regule šedých kutn](06_Knihy_a_Dokumenty/Kniha_18_Regule_sedych_kuten.md)
- [Zeměpis známých zemí](06_Knihy_a_Dokumenty/Kniha_19_Zemepis_znamych_zemi.md)
- [Dopis šedé kronikářky](06_Knihy_a_Dokumenty/Kniha_20_Dopis_sede_kronikarky.md)

### [07_Kampane](07_Kampane/)
- [Zlomená pečeť](07_Kampane/Zlomena_pecet.md)

### [08_Questy](08_Questy/)
- [Welcome to Khärghe](08_Questy/Quest_Welcome_to_Kharghe.md)

### [09_Hadanky](09_Hadanky/)
- [Pět prstů](09_Hadanky/Hadanka_Pet_prstu.md)

### [10_Sezeni](10_Sezeni/)
- [Session zero](10_Sezeni/Sezeni_Session_zero.md)

### [11_Mapy](11_Mapy/)
- [Analýza mapy po dílech](11_Mapy/Analyza_mapy.md)
- [Geografie Montelienu (podle mapy DM)](11_Mapy/Geografie.md)

### [12_Obchody](12_Obchody/)
- [Arkánum Al Benar](12_Obchody/Obchod_Arkanum_Al_Benar.md)
- [Bharrinův sklad](12_Obchody/Obchod_Bharrinuv_sklad.md)
- [Brannokova výheň](12_Obchody/Obchod_Brannokova_vyhen.md)
- [Kladivo a výheň](12_Obchody/Obchod_Kladivo_a_vyhen.md)
- [Léčivna a alchymie v Hlubinách](12_Obchody/Obchod_Lecivna_Hlubiny.md)
- [Orrmakova zbrojnice](12_Obchody/Obchod_Orrmakova_zbrojnice.md)
- [Runová dílna](12_Obchody/Obchod_Runova_dilna.md)

### [13_Druhy](13_Druhy/)
- [Aarakocra](13_Druhy/Druh_Aarakocra.md)
- [Aasimar](13_Druhy/Druh_Aasimar.md)
- [Druh_Accursed](13_Druhy/Druh_Accursed.md)
- [Air Genasi](13_Druhy/Druh_Air_Genasi.md)
- [Druh_Arisen](13_Druhy/Druh_Arisen.md)
- [Druh_Ashborn](13_Druhy/Druh_Ashborn.md)
- [Astral Elf](13_Druhy/Druh_Astral_Elf.md)
- [Autognome](13_Druhy/Druh_Autognome.md)
- [Druh_Azureborn](13_Druhy/Druh_Azureborn.md)
- [Bariaur](13_Druhy/Druh_Bariaur.md)
- [Druh_Bogborn](13_Druhy/Druh_Bogborn.md)
- [Boggart](13_Druhy/Druh_Boggart.md)
- [Bugbear](13_Druhy/Druh_Bugbear.md)
- [Centaur](13_Druhy/Druh_Centaur.md)
- [Druh_Cervan](13_Druhy/Druh_Cervan.md)
- [Changeling](13_Druhy/Druh_Changeling.md)
- [Druh_Corvum](13_Druhy/Druh_Corvum.md)
- [Druh_Curseborn](13_Druhy/Druh_Curseborn.md)
- [Druh_Dara](13_Druhy/Druh_Dara.md)
- [Deep Gnome](13_Druhy/Druh_Deep_Gnome.md)
- [Druh_Deepborn](13_Druhy/Druh_Deepborn.md)
- [Druh_Dhakaani_Ghaal_dar](13_Druhy/Druh_Dhakaani_Ghaal_dar.md)
- [Druh_Dhakaani_Golin_dar](13_Druhy/Druh_Dhakaani_Golin_dar.md)
- [Druh_Dhakaani_Guul_dar](13_Druhy/Druh_Dhakaani_Guul_dar.md)
- [Dhampir](13_Druhy/Druh_Dhampir.md)
- [Druh_Disembodied](13_Druhy/Druh_Disembodied.md)
- [Druh_Downcast](13_Druhy/Druh_Downcast.md)
- [Druh_Dracthyr](13_Druhy/Druh_Dracthyr.md)
- [Druh_Draenei](13_Druhy/Druh_Draenei.md)
- [Dragonborn](13_Druhy/Druh_Dragonborn.md)
- [Druh_Dreamer](13_Druhy/Druh_Dreamer.md)
- [Duergar](13_Druhy/Druh_Duergar.md)
- [Duskling](13_Druhy/Druh_Duskling.md)
- [Dwarf](13_Druhy/Druh_Dwarf.md)
- [Earth Genasi](13_Druhy/Druh_Earth_Genasi.md)
- [Druh_Earthen](13_Druhy/Druh_Earthen.md)
- [Eladrin](13_Druhy/Druh_Eladrin.md)
- [Elf](13_Druhy/Druh_Elf.md)
- [Faerie](13_Druhy/Druh_Faerie.md)
- [Fairy](13_Druhy/Druh_Fairy.md)
- [Firbolg](13_Druhy/Druh_Firbolg.md)
- [Fire Genasi](13_Druhy/Druh_Fire_Genasi.md)
- [Flamekin](13_Druhy/Druh_Flamekin.md)
- [Druh_Floral_Dragonborn](13_Druhy/Druh_Floral_Dragonborn.md)
- [Druh_Forsaken](13_Druhy/Druh_Forsaken.md)
- [Druh_Gallus](13_Druhy/Druh_Gallus.md)
- [Druh_Gargoyle](13_Druhy/Druh_Gargoyle.md)
- [Druh_Geppettin](13_Druhy/Druh_Geppettin.md)
- [Giff](13_Druhy/Druh_Giff.md)
- [Githyanki](13_Druhy/Druh_Githyanki.md)
- [Githzerai](13_Druhy/Druh_Githzerai.md)
- [Druh_Gnarlborn](13_Druhy/Druh_Gnarlborn.md)
- [Druh_Gnoll](13_Druhy/Druh_Gnoll.md)
- [Gnome](13_Druhy/Druh_Gnome.md)
- [Goblin](13_Druhy/Druh_Goblin.md)
- [Goliath](13_Druhy/Druh_Goliath.md)
- [Druh_Graveborn](13_Druhy/Druh_Graveborn.md)
- [Druh_Grudgel](13_Druhy/Druh_Grudgel.md)
- [Grung](13_Druhy/Druh_Grung.md)
- [Hadozee](13_Druhy/Druh_Hadozee.md)
- [Half-Elf](13_Druhy/Druh_Half_Elf.md)
- [Half-Orc](13_Druhy/Druh_Half_Orc.md)
- [Halfling](13_Druhy/Druh_Halfling.md)
- [Druh_Haranir](13_Druhy/Druh_Haranir.md)
- [Harengon](13_Druhy/Druh_Harengon.md)
- [Druh_Harpy](13_Druhy/Druh_Harpy.md)
- [Druh_Harvestborn](13_Druhy/Druh_Harvestborn.md)
- [Druh_Hedge](13_Druhy/Druh_Hedge.md)
- [Hexblood](13_Druhy/Druh_Hexblood.md)
- [Hobgoblin](13_Druhy/Druh_Hobgoblin.md)
- [Human](13_Druhy/Druh_Human.md)
- [Druh_Jerbeen](13_Druhy/Druh_Jerbeen.md)
- [Druh_Jhorgun_taal](13_Druhy/Druh_Jhorgun_taal.md)
- [Druh_Kalamer_Landwalker](13_Druhy/Druh_Kalamer_Landwalker.md)
- [Kalashtar](13_Druhy/Druh_Kalashtar.md)
- [Kender](13_Druhy/Druh_Kender.md)
- [Kenku](13_Druhy/Druh_Kenku.md)
- [Khoravar](13_Druhy/Druh_Khoravar.md)
- [Kithkin](13_Druhy/Druh_Kithkin.md)
- [Kobold](13_Druhy/Druh_Kobold.md)
- [Druh_Laneshi](13_Druhy/Druh_Laneshi.md)
- [Leonin](13_Druhy/Druh_Leonin.md)
- [Lizardfolk](13_Druhy/Druh_Lizardfolk.md)
- [Locathah](13_Druhy/Druh_Locathah.md)
- [Lorwyn Changeling](13_Druhy/Druh_Lorwyn_Changeling.md)
- [Lorwyn-Shadowmoor Elf](13_Druhy/Druh_Lorwyn_Shadowmoor_Elf.md)
- [Loxodon](13_Druhy/Druh_Loxodon.md)
- [Druh_Luma](13_Druhy/Druh_Luma.md)
- [Lupin](13_Druhy/Druh_Lupin.md)
- [Druh_Mandrake](13_Druhy/Druh_Mandrake.md)
- [Druh_Mapach](13_Druhy/Druh_Mapach.md)
- [Druh_Mechagnome](13_Druhy/Druh_Mechagnome.md)
- [Druh_Medusa](13_Druhy/Druh_Medusa.md)
- [Minotaur](13_Druhy/Druh_Minotaur.md)
- [Druh_Nakudama](13_Druhy/Druh_Nakudama.md)
- [Druh_Ogresh](13_Druhy/Druh_Ogresh.md)
- [Orc](13_Druhy/Druh_Orc.md)
- [Owlin](13_Druhy/Druh_Owlin.md)
- [Druh_Pandaren](13_Druhy/Druh_Pandaren.md)
- [Druh_Plagueborn](13_Druhy/Druh_Plagueborn.md)
- [Plasmoid](13_Druhy/Druh_Plasmoid.md)
- [Druh_Raptor](13_Druhy/Druh_Raptor.md)
- [Reborn](13_Druhy/Druh_Reborn.md)
- [Druh_Relicborn](13_Druhy/Druh_Relicborn.md)
- [Rimekin](13_Druhy/Druh_Rimekin.md)
- [Druh_Ruinbound](13_Druhy/Druh_Ruinbound.md)
- [Druh_Sahuagin](13_Druhy/Druh_Sahuagin.md)
- [Satyr](13_Druhy/Druh_Satyr.md)
- [Sea Elf](13_Druhy/Druh_Sea_Elf.md)
- [Shadar-kai](13_Druhy/Druh_Shadar_kai.md)
- [Shifter](13_Druhy/Druh_Shifter.md)
- [Druh_Silkborn](13_Druhy/Druh_Silkborn.md)
- [Simic Hybrid](13_Druhy/Druh_Simic_Hybrid.md)
- [Druh_Stoneborn](13_Druhy/Druh_Stoneborn.md)
- [Druh_Strig](13_Druhy/Druh_Strig.md)
- [Tabaxi](13_Druhy/Druh_Tabaxi.md)
- [Druh_Tauren](13_Druhy/Druh_Tauren.md)
- [Druh_Threadborn](13_Druhy/Druh_Threadborn.md)
- [Thri-kreen](13_Druhy/Druh_Thri_kreen.md)
- [Tiefling](13_Druhy/Druh_Tiefling.md)
- [Tortle](13_Druhy/Druh_Tortle.md)
- [Triton](13_Druhy/Druh_Triton.md)
- [Druh_Troll](13_Druhy/Druh_Troll.md)
- [Vedalken](13_Druhy/Druh_Vedalken.md)
- [Verdan](13_Druhy/Druh_Verdan.md)
- [Druh_Vulpera](13_Druhy/Druh_Vulpera.md)
- [Druh_Vulpin](13_Druhy/Druh_Vulpin.md)
- [Warforged](13_Druhy/Druh_Warforged.md)
- [Water Genasi](13_Druhy/Druh_Water_Genasi.md)
- [Druh_Wechselkind](13_Druhy/Druh_Wechselkind.md)
- [Druh_Worg](13_Druhy/Druh_Worg.md)
- [Druh_Worgen](13_Druhy/Druh_Worgen.md)
- [Druh_Wulven](13_Druhy/Druh_Wulven.md)
- [Yuan-ti](13_Druhy/Druh_Yuan_ti.md)

### [14_Povolani](14_Povolani/)
- [Artificer](14_Povolani/Povolani_Artificer.md)
- [Barbarian](14_Povolani/Povolani_Barbarian.md)
- [Bard](14_Povolani/Povolani_Bard.md)
- [Cleric](14_Povolani/Povolani_Cleric.md)
- [Druid](14_Povolani/Povolani_Druid.md)
- [Fighter](14_Povolani/Povolani_Fighter.md)
- [Monk](14_Povolani/Povolani_Monk.md)
- [Monster Hunter](14_Povolani/Povolani_Monster_Hunter.md)
- [Paladin](14_Povolani/Povolani_Paladin.md)
- [Ranger](14_Povolani/Povolani_Ranger.md)
- [Rogue](14_Povolani/Povolani_Rogue.md)
- [Sorcerer](14_Povolani/Povolani_Sorcerer.md)
- [Warlock](14_Povolani/Povolani_Warlock.md)
- [Wizard](14_Povolani/Povolani_Wizard.md)

### [15_Podtridy](15_Podtridy/)
_(zatím prázdné)_

### [16_Featy](16_Featy/)
_(zatím prázdné)_

### [17_Kouzla](17_Kouzla/)
_(zatím prázdné)_

### [18_Predmety](18_Predmety/)
_(zatím prázdné)_

### [19_Pozadi](19_Pozadi/)
_(zatím prázdné)_
<!-- /INDEX -->
