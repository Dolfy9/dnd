import pytest
from fastapi.testclient import TestClient

from app import book_index, catalog_images, db, prirucka
from app.main import app

c = TestClient(app)


def test_slash_in_spell_key_opens_catalog_and_linked_handbook_details():
    key = "Enlarge%2FReduce"
    for endpoint in (f"/api/rules/spell/{key}?html=true", f"/api/prirucka/polozka/spell/{key}"):
        response = c.get(endpoint)
        assert response.status_code == 200
        assert response.json()["name"] == "Enlarge/Reduce"
        assert response.json()["html"]
    assert f"#i-{key}" in c.get("/api/prirucka/kouzla/seznamy").json()["html"]
    assert c.get("/api/rules/srd/bestiar/Wolf").json()["kind"] == "monster"


@pytest.mark.parametrize("query", ["Deck of Many Things", " many things ", "Mysterious Deck", "balíček"])
def test_catalog_finds_srd_deck_under_both_names(query):
    response = c.get("/api/rules/list/item", params={"q": query, "katalog": True})
    assert response.status_code == 200
    deck = next(row for row in response.json()["items"] if row["name"] == "Mysterious Deck")
    assert deck["alias"] == "Deck of Many Things"
    detail = c.get("/api/rules/item/Mysterious%20Deck?html=true")
    assert detail.status_code == 200
    assert "twenty-two" in detail.json()["html"]


@pytest.mark.parametrize("query", ["deck of many things", "balíček"])
def test_handbook_search_links_to_srd_deck_in_magic_item_catalog(query):
    results = c.get("/api/prirucka/hledat", params={"q": query}).json()["items"]
    assert any(row["nazev"] == "Deck of Many Things" and row["url"] == "/katalog/predmety#Mysterious%20Deck"
               for row in results)


@pytest.mark.parametrize("key, heading, ac", [
    ("Mysterious Deck", "Avatar of Death", "20"),
    ("Figurine of Wondrous Power (Ebony Fly)", "<strong>Giant Fly</strong>", "11"),
])
def test_item_detail_renders_quoted_stat_blocks(key, heading, ac):
    for endpoint in (f"/api/rules/item/{key}?html=true", f"/api/prirucka/polozka/item/{key}"):
        response = c.get(endpoint)
        assert response.status_code == 200
        html = response.json()["html"]
        stat_block = html.split("<blockquote>", 1)[1].split("</blockquote>", 1)[0]
        assert f"<h4>{heading}</h4>" in stat_block
        assert f"<strong>AC</strong> {ac}" in stat_block
        assert "<table>" in stat_block and "<th>Save</th>" in stat_block
        assert "<td>Str</td>" in stat_block
        assert "&gt;" not in stat_block


def test_wand_of_wonder_roll_table_renders_after_caption():
    html = c.get("/api/rules/item/Wand%20of%20Wonder?html=true").json()["html"]
    assert "Table: Wand of Wonder Effects</p>" in html
    assert "<th>1d100</th>" in html and "<th>Effect</th>" in html
    assert "<td>01–20</td>" in html


def test_deck_card_roll_table_uses_its_header_and_rows():
    html = c.get("/api/rules/item/Mysterious%20Deck?html=true").json()["html"]
    cards = html.split("<blockquote>", 1)[0]
    assert "<th>1d100 (22-Card Deck)</th>" in cards
    assert "<td>Balance</td>" in cards


@pytest.mark.parametrize("kind,name,url_part,metadata", [
    ("monster", "Aarakocra Aeromancer", "/monsters/", {"typ": "Elemental", "cr": "4", "strana": 10}),
    ("item", "Alchemy Jug", "/magic-items/", {"vzacnost": "Uncommon", "attunement": False, "strana": 227}),
])
def test_book_index_cards_are_catalog_only(kind, name, url_part, metadata):
    response = c.get(f"/api/rules/list/{kind}", params={"q": name, "katalog": True, "zdroj": "oficialni"})
    row, = response.json()["items"]
    facts = row["data"]
    assert row["name"] == name
    assert facts["index_knihy"]
    assert facts["url"].startswith(f"https://www.dndbeyond.com{url_part}")
    assert {field: facts[field] for field in metadata} == metadata
    assert not facts.keys() & {"text", "akce", "rysy"}
    assert c.get(f"/api/rules/list/{kind}", params={"q": name}).json()["total"] == 0
    assert c.get(f"/api/rules/list/{kind}", params={"q": name, "katalog": True, "zdroj": "vlastni"}).json()["total"] == 0
    assert c.get(f"/api/rules/{kind}/{name}").status_code == 404


@pytest.mark.parametrize("name,book,page", [
    ("Deck of Many More Things", "The Book of Many Things", 51),
    ("Deck of Wonder", "The Book of Many Things", 55),
    ("Deck of Several Things", "Lost Laboratory of Kwalish", 53),
])
def test_supplemental_deck_cards_require_legacy_catalog(name, book, page):
    params = {"q": name, "katalog": True, "zdroj": "oficialni"}
    assert c.get("/api/rules/list/item", params=params).json()["total"] == 0
    row, = c.get("/api/rules/list/item", params={**params, "legacy": True}).json()["items"]
    assert row["name"] == name
    assert row["nahledy"] == ["/repo/web/assets/index2024/karty.svg"]
    facts = row["data"]
    assert facts["legacy"] and facts["index_knihy"] and facts["shrnuti"]
    assert (facts["zdroj"], facts["strana"]) == (book, page)
    assert facts["cena"] > 0 and facts["cena_odhad"] == "rarity"
    assert c.get("/api/rules/list/item", params={"q": name, "legacy": True}).json()["total"] == 0


@pytest.mark.parametrize("name,book,page,legacy", [
    ("Crystal Blade", "Fizban's Treasury of Dragons", 22, True),
    ("Portal Compass", "Sigil and the Outlands", 13, True),
    ("Manifold Tool", "Eberron: Forge of the Artificer", 112, False),
    ("Talarith", "Boo's Astral Menagerie", 47, True),
    ("Windskiff", "Forgotten Realms: Heroes of Faerûn", 134, False),
    ("Gyrocopter Wonder", "Forgotten Realms: Adventures in Faerûn", 245, False),
    ("Ythryn Mythallar", "Icewind Dale: Rime of the Frostmaiden", 316, True),
    ("Piwafwi of Fire Resistance", "Out of the Abyss", 222, True),
    ("Professor Orb", "Waterdeep: Dungeon of the Mad Mage", 131, True),
])
def test_expanded_item_index_uses_book_metadata_and_era(name, book, page, legacy):
    params = {"q": name, "katalog": True, "zdroj": "oficialni"}
    assert c.get("/api/rules/list/item", params=params).json()["total"] == (0 if legacy else 1)
    row, = c.get("/api/rules/list/item", params={**params, "legacy": True}).json()["items"]
    facts = row["data"]
    assert (facts["zdroj"], facts["strana"], facts["legacy"]) == (book, page, legacy)
    assert facts["shrnuti"] and facts["url"].startswith("https://www.dndbeyond.com/magic-items/")
    assert facts["cena"] > 0 and row["nahledy"] == ["/repo/web/assets/index2024/relikvie.svg"]
    assert c.get("/api/rules/list/item", params={"q": name, "legacy": True}).json()["total"] == 0


def test_class_index_agrees_across_catalog_handbook_and_details():
    catalog = c.get("/api/rules/list/class?katalog=true").json()["items"]
    handbook = c.get("/api/prirucka/povolani/prehled").json()["polozky"]
    catalog_index = {row["name"]: row for row in catalog if row["data"].get("index_knihy")}
    handbook_index = {row["name"]: row for row in handbook if row["meta"].get("index_knihy")}
    assert len(catalog_index) == 34 and catalog_index.keys() == handbook_index.keys()
    assert {row["data"]["kategorie"] for row in catalog} == {"Oficiální", "Partnerské", "Třetí strany", "Playtest"}
    assert next(row for row in catalog if row["name"] == "Monster Hunter")["data"]["kategorie"] == "Partnerské"
    assert all(row["data"]["kategorie"] == handbook_index[name]["meta"]["kategorie"]
               for name, row in catalog_index.items())
    assert all(not {"text", "rysy", "tabulka"} & row["data"].keys() for row in catalog_index.values())
    assert all("schopnosti_index" not in row["data"] for row in catalog_index.values())
    assert c.get("/api/rules/list/class", params={"q": "psion", "katalog": True}).json()["total"] == 1
    assert c.get("/api/rules/list/class", params={"q": "psion"}).json()["total"] == 0
    for name, label, die in [("Psion", "Playtest (UA)", "d6"), ("Dancer", "Plný text v knize", "d8")]:
        row = catalog_index[name]
        url = row["url"]
        assert handbook_index[name]["url"] == url
        section = c.get(url.replace("/prirucka/", "/api/prirucka/")).json()
        detail = c.get(f"/api/rules/class/{name}?html=true").json()
        assert section["html"] == detail["html"]
        assert label in detail["html"] and die in detail["html"] and row["data"]["url"] in detail["html"]
        assert "akce" not in section and "polozky" not in section
    chapter = next(k for k in c.get("/api/prirucka").json()["kapitoly"] if k["id"] == "povolani")
    assert {s["nazev"] for s in chapter["sekce"] if s.get("index_knihy")} == catalog_index.keys()
    assert prirucka.kalkulacka({"tridy": [{"trida": "Psion", "uroven": 1}]})["chyby"]


def test_index_class_details_distinguish_documented_features_from_unknowns():
    dancer = c.get("/api/rules/class/Dancer?html=true").json()["html"]
    assert dancer.split('<h3 id="podtridy">', 1)[0].count("<tr>") == 21
    assert "Dancer mění choreografii v taktiku." in dancer
    assert "<td>1</td><td>Finesse Fighting, Unarmored Defense, Weapon Mastery<ul>" in dancer
    assert "<td>20</td><td>Grand Finale<ul>" in dancer
    assert "Záchranné hody" in dancer and "Dexterity and Charisma" in dancer
    assert "Courtesan" in dancer and "magehandpress.com" in dancer
    doctor = c.get("/api/prirucka/povolani/doctor").json()["html"]
    assert "Doctor je ranhojič bez nutnosti božského povolání." in doctor
    assert "<td>20</td><td>neověřeno</td>" in doctor and "Surgeon" in doctor
    assert "Podrobná mechanika není ověřená." in doctor
    overview = c.get("/api/rules/list/class", params={"q": "Craftsman", "katalog": True}).json()["items"]
    handbook = c.get("/api/prirucka/povolani/prehled").json()["polozky"]
    for data in (overview[0]["data"], next(row["meta"] for row in handbook if row["name"] == "Craftsman")):
        assert data["hit_die"] == 10
        assert data["core"]["Primary Ability"] == "Strength or Dexterity"
        assert data["core"]["Saving Throw Proficiencies"] == "Constitution and Intelligence"


def test_index_class_mechanics_have_levels_and_subclass_sources_in_both_details():
    catalog = c.get("/api/rules/class/Alchemist?html=true").json()["html"]
    handbook = c.get("/api/prirucka/povolani/alchemist").json()["html"]
    assert catalog == handbook
    assert "<strong>Reagent Synthesis</strong>" in catalog and "Short Rest" in catalog
    assert "<summary>Apothecary</summary>" in catalog
    assert "<td>10</td><td><strong>Alchemical Resurrection</strong>" in catalog
    assert "24 hodin" in catalog
    assert "<summary>Mad Bomber</summary>" in catalog
    assert "<td>10</td><td><strong>Blast Shield</strong>" in catalog
    assert "https://magehandpress.com/2025/02/mad-bomber-5e2024/" in catalog
    assert "nejsou schválená vydavatelstvím Mage Hand Press" in catalog
    assert "<summary>Mutagenist</summary>" in catalog
    assert "<td>6</td><td><strong>Shared Mutagen</strong>" in catalog
    assert "Potion of Speed (9)" in catalog
    assert "Bramble Bomb" in catalog and "Alchemy of Restoration" in catalog
    assert "které sám uvaříš, mají dvě dávky" in catalog
    assert "Na cantripy se tento limit nevztahuje." in catalog
    assert "Explosive Missile — po Attack action s Bomb" in catalog
    assert "téhož výbuchu na 15ft Cone" in catalog


def test_index_class_preview_facts_do_not_imply_feature_levels():
    catalog = c.get("/api/rules/class/Feywalker?html=true").json()["html"]
    assert catalog == c.get("/api/prirucka/povolani/feywalker").json()["html"]
    assert "Mechaniky bez ověřené úrovně" in catalog
    assert "Feystep" in catalog
    assert "class-drilldown-feywalker/" in catalog
    assert "Podmínka pro Multiclassing" in catalog
    assert "Wisdom nebo Charisma alespoň 13." in catalog
    assert "tabulka Multiclassing a použití v 5.5e (str. 5)" in catalog
    assert "úplná tabulka postupu" in catalog
    assert catalog.count("<td>neověřeno</td>") == 20
    assert "<summary>Entropy</summary>" in catalog


def test_cartomancer_5_5e_source_distinguishes_eldritch_deck_from_legacy():
    catalog = c.get("/api/rules/class/Cartomancer?html=true").json()["html"]
    assert catalog == c.get("/api/prirucka/povolani/cartomancer").json()["html"]
    assert "<summary>Eldritch</summary>" in catalog
    assert "v tomto vydání je novinkou oproti verzi 5e 2014" in catalog
    assert "Oznámení vydání 5.5e a změn proti starší edici" in catalog


def test_magus_lists_all_release_subclasses_and_confirmed_feature_levels():
    catalog = c.get("/api/rules/class/Magus?html=true").json()["html"]
    assert catalog == c.get("/api/prirucka/povolani/magus").json()["html"]
    assert catalog.count("<summary>") == 6
    assert "<strong>Mystic Mark</strong>" in catalog
    assert "<td>14</td><td><strong>Seal Fate</strong>" in catalog
    assert "Constitution a Intelligence" in catalog
    assert "<td>14</td><td><strong>Arcane Vortex</strong>" in catalog
    assert "<td>7</td><td><strong>Guardian’s Wings</strong>" in catalog
    assert "<td>7</td><td><strong>Nature’s Mask</strong>" in catalog
    assert "<td>neověřeno</td>" not in catalog


def test_scourge_publisher_preview_covers_progression_and_dread_order():
    catalog = c.get("/api/rules/class/Scourge?html=true").json()["html"]
    assert catalog == c.get("/api/prirucka/povolani/scourge").json()["html"]
    assert "d10" in catalog
    assert "8 + Proficiency Bonus + STR modifier" in catalog
    assert "předchozí zásah není podmínkou" in catalog
    assert "<td>neověřeno</td>" not in catalog
    assert "<summary>Mark of the Dread Order</summary>" in catalog
    assert "<td>18</td><td><strong>Dreadlord</strong>" in catalog
    assert catalog.count("Podrobná mechanika není ověřená.") == 4
    assert "strany 2–4 a 7 v galerii" in catalog


def test_gemini_publisher_preview_covers_progression_and_all_balances():
    catalog = c.get("/api/rules/class/Gemini?html=true").json()["html"]
    assert catalog == c.get("/api/prirucka/povolani/gemini").json()["html"]
    assert "<td>18</td><td>Incredible Multiplication, Magical Mimicry" in catalog
    assert "Můžeš jich mít devět" in catalog
    assert "<td>neověřeno</td>" not in catalog
    for name, feature in (("Atavist", "Mortal Strike"), ("Equalist", "Truly Exceptional"),
                          ("Nychthemeron", "Midnight and Sunrise"), ("Reluctant Hero", "Jittery")):
        assert f"<summary>{name}</summary>" in catalog
        assert f"<td>20</td><td><strong>{feature}</strong>" in catalog


def test_kindred_has_complete_progression_and_feed_scaling():
    catalog = c.get("/api/rules/class/Kindred?html=true").json()["html"]
    assert catalog == c.get("/api/prirucka/povolani/kindred").json()["html"]
    assert "<td>2</td><td>Kindred Feat" in catalog
    assert "<td>18</td><td>Subclass Feature" in catalog
    assert "<td>19</td><td>Epic Boon" in catalog
    assert "3d6, 4d6, 5d6 a 6d6" in catalog
    assert "<td>neověřeno</td>" not in catalog


@pytest.mark.parametrize(("name", "base", "subclass", "level", "feature", "source"), [
    ("Hedgewitch", "Uncanny Vitality", "Caustic Cauldron", 14, "Double, Double, Toil and Trouble", "HEDGEWITCH-5.5e-class.pdf"),
    ("Kindred", "Improved Feed", "Ventrue", 9, "Domineering Control", "ventrue-kindred-subclass-dnd-2024/"),
    ("Sigilsmith", "Sigil Doubling", "Trapsmith", 6, "Shifting Sigils", "Sigilsmith-DnD-class-by-Autumn-Bauman.pdf"),
    ("Legendary Samurai", "Iaijutsu Mastery", "Master Striker", 15, "Bare Knuckle", "master-striker-samurai-5-5-subclass/"),
    ("Legendary Yakuza", "Uncanny Flanker", "Ocean Wokou", 13, "Underwater Master", "ocean-wokou-legendary-yakuza-gang/"),
])
def test_enriched_class_mechanics_render_in_catalog_and_handbook(name, base, subclass, level, feature, source):
    catalog = c.get(f"/api/rules/class/{name}?html=true").json()["html"]
    assert catalog == c.get(f"/api/prirucka/povolani/{name.lower().replace(' ', '-')}").json()["html"]
    assert f"<strong>{base}</strong>" in catalog
    assert f"<summary>{subclass}</summary>" in catalog
    assert f"<td>{level}</td><td><strong>{feature}</strong>" in catalog
    assert source in catalog
    row = next(row for row in book_index.entries("class") if row["nazev"] == name)
    assert set(row["schopnosti_index"]["podtridy"]) == set(row["podtridy_index"])


def test_mage_hand_press_class_mechanics_cover_named_base_features():
    publisher_classes = [row for row in book_index.entries("class") if row["vydavatel"] == "Mage Hand Press"]
    assert len(publisher_classes) == 12
    for row in publisher_classes:
        mechanics = row["schopnosti_index"]["zaklad"]
        for level, names in row["stupne"].items():
            expected = {name for name in names.split(", ") if name.casefold() not in {"—", "subclass feature"}}
            assert set(mechanics.get(level, {})) == expected, (row["nazev"], level)


def test_mage_hand_press_listed_subclasses_have_mechanics_and_publisher_sources():
    publisher_classes = [row for row in book_index.entries("class") if row["vydavatel"] == "Mage Hand Press"]
    for row in publisher_classes:
        subclasses = row["schopnosti_index"]["podtridy"]
        assert set(subclasses) == set(row["podtridy_index"]), row["nazev"]
        for subclass in subclasses.values():
            assert subclass["url"].startswith("https://magehandpress.com/")
            assert all(level >= 3 and name and text for level, name, text in subclass["schopnosti"])

    catalog = c.get("/api/rules/class/Warden?html=true").json()["html"]
    assert catalog == c.get("/api/prirucka/povolani/warden").json()["html"]
    assert "<summary>Grey Watchman</summary>" in catalog
    assert "<td>17</td><td><strong>Unbreakable Sentinel</strong>" in catalog


def test_vagabond_detail_includes_maneuvers_at_each_choice_tier():
    catalog = c.get("/api/rules/class/Vagabond?html=true").json()["html"]
    assert catalog == c.get("/api/prirucka/povolani/vagabond").json()["html"]
    for maneuver in ("Battle Edge", "Wounding Strike", "Whirlwind"):
        assert f"{maneuver}:" in catalog


def test_psion_mechanics_use_the_first_public_playtest_in_both_details():
    catalog = c.get("/api/rules/class/Psion?html=true").json()["html"]
    assert catalog == c.get("/api/prirucka/povolani/psion").json()["html"]
    assert "Playtest (UA)" in catalog and "UA2025-ThePsion.pdf" in catalog
    assert "12d12" in catalog and "Swift Precognition" in catalog
    for name, capstone in (("Metamorph", "Life-Bending Weapons"), ("Psi Warper", "Mass Teleportation"),
                           ("Psykinetic", "Heightened Telekinesis"), ("Telepath", "Scramble Minds")):
        assert f"<summary>{name}</summary>" in catalog
        assert f"<td>14</td><td><strong>{capstone}</strong>" in catalog


def test_pugilist_mechanics_include_options_and_all_six_subclasses():
    catalog = c.get("/api/rules/class/Pugilist?html=true").json()["html"]
    assert catalog == c.get("/api/prirucka/povolani/pugilist").json()["html"]
    assert "One-Two Punch" in catalog and "Dig Deeper" in catalog
    assert "<td>17</td><td><strong>Clean Finish</strong>" in catalog
    assert "Bloodied a už Incapacitated z předchozího Clean Finish" in catalog
    assert "v Light armor či bez zbroje a bez Shield" in catalog
    assert "základní AC 12 + CON modifier" in catalog
    assert "Pocket Sand je samostatná Bonus Action bez předchozího zásahu" in catalog
    assert "DC záchranných hodů je 8 + CON modifier + Proficiency Bonus" in catalog
    assert "Když zranění způsobí psovi Bloodied nebo ho zraní, když už je Bloodied, můžeš použít Reaction." in catalog
    assert "<summary>Street Saint</summary>" in catalog
    assert "<summary>Sweet Science</summary>" in catalog
    assert "<td>17</td><td><strong>Hallowed Hands</strong>" in catalog
    assert "<td>17</td><td><strong>Knock Out</strong>" in catalog
    assert "Fighting Spirit" in catalog and "Peak Physical Condition" in catalog


def test_monster_hunter_is_a_partner_class_without_seeded_category():
    stored = db.connect().execute(
        "SELECT data FROM rules WHERE kind=? AND key=?", ("class", "Monster Hunter"),
    ).fetchone()
    assert "kategorie" not in db.jload(stored["data"])
    row, = c.get("/api/rules/list/class", params={"q": "Monster Hunter", "katalog": True}).json()["items"]
    assert row["data"]["kategorie"] == "Partnerské"
    handbook = c.get("/api/prirucka/povolani/prehled").json()["polozky"]
    assert next(row for row in handbook if row["key"] == "Monster Hunter")["meta"]["kategorie"] == "Partnerské"


def test_custom_class_is_not_categorized_as_official():
    name, key = "Custom Class Test", "povolani:custom-class-test"
    con = db.connect()
    with con:
        con.execute("INSERT INTO rules(kind,key,name,data) VALUES(?,?,?,?)",
                    ("class", key, name, db.jdump({"vlastni": True})))
    try:
        row, = c.get("/api/rules/list/class", params={"q": name, "katalog": True}).json()["items"]
        assert row["data"]["kategorie"] == "Vlastní"
        assert c.get("/api/rules/list/class", params={
            "q": name, "katalog": True, "zdroj": "oficialni",
        }).json()["total"] == 0
        handbook = c.get("/api/prirucka/povolani/prehled").json()["polozky"]
        assert next(row for row in handbook if row["key"] == key)["meta"]["kategorie"] == "Vlastní"
    finally:
        with con:
            con.execute("DELETE FROM rules WHERE kind=? AND key=?", ("class", key))


def test_book_index_keeps_monster_variants_without_duplicating_item_families():
    variants = c.get("/api/rules/list/monster", params={"q": "Yuan-ti Malison", "katalog": True}).json()["items"]
    assert {r["name"] for r in variants} == {f"Yuan-ti Malison (Type {n})" for n in (1, 2, 3)}
    armor = c.get("/api/rules/list/item", params={"q": "Adamantine Armor", "katalog": True}).json()["items"]
    assert armor and all(not r["data"].get("index_knihy") for r in armor)


def test_book_beast_appears_in_bestiary_and_handbook_with_book_detail():
    name = "Giant Squid"
    catalog, = c.get("/api/rules/list/monster", params={"q": name, "katalog": True}).json()["items"]
    beasts = c.get("/api/prirucka/tvorove/zvirata").json()["polozky"]
    squid, = [row for row in beasts if row["name"] == name]
    assert squid["nahledy"] == catalog["nahledy"] == ["/repo/web/assets/srd/obrazky/bestiar/Netvor_Giant_Squid.webp"]
    assert squid["meta"]["index_knihy"] and squid["meta"]["cr"] == "6"
    assert not {"hp", "ac", "akce"} & squid["meta"].keys()
    assert all(row["name"] != "Aarakocra Aeromancer" for row in beasts)
    search = c.get("/api/prirucka/hledat", params={"q": name}).json()["items"]
    assert search[0]["url"] == "/prirucka/tvorove/zvirata#i-Giant%20Squid"
    detail = c.get("/api/prirucka/polozka/monster/Giant%20Squid").json()["html"]
    assert "Plný text v knize" in detail and "str. 360" in detail
    assert catalog["data"]["url"] in detail


def test_book_index_item_looks_up_its_own_art(tmp_path, monkeypatch):
    monkeypatch.setattr(catalog_images, "ROOT", tmp_path)
    asset = "web/assets/srd/obrazky/predmety/Predmet_Alchemy_Jug.webp"
    path = tmp_path / asset
    path.parent.mkdir(parents=True)
    path.touch()
    row, = c.get("/api/rules/list/item", params={"q": "Alchemy Jug", "katalog": True}).json()["items"]
    assert row["nahledy"] == [f"/repo/{asset}"]


def test_book_index_suppresses_a_custom_copy_only_when_visible():
    name, key = "Alchemy Jug", "predmet:alchemy-jug-test"
    con = db.connect()
    with con:
        con.execute(
            "INSERT INTO rules(kind,key,name,data) VALUES(?,?,?,?)",
            ("item", key, name, db.jdump({"vlastni": True, "cena": "12 sp"})),
        )
    try:
        for source in ("", "vlastni", "oficialni"):
            response = c.get("/api/rules/list/item", params={"katalog": True, "q": name, "zdroj": source})
            assert response.status_code == 200
            assert response.json()["total"] == 1
            row, = response.json()["items"]
            assert row["name"] == name
            assert row["vlastni"] == (source != "oficialni")
            assert bool(row["data"].get("index_knihy")) == (source == "oficialni")
            assert row["data"]["cena"] == (400 if source == "oficialni" else "12 sp")
    finally:
        with con:
            con.execute("DELETE FROM rules WHERE kind=? AND key=?", ("item", key))


@pytest.mark.parametrize(("name", "price", "method"), [
    ("Torch", "0.01", None),
    ("Potion of Healing", "50.00", None),
    ("Oil of Slipperiness", 200, "rarity"),
    ("Elemental Gem", 200, "rarity"),
    ("Chime of Opening", 2000, "rarity"),
    ("Ring of Three Wishes", 100000, "rarity"),
    ("Scarab of Protection", 100000, "rarity"),
    ("Wand of Fireballs", 4000, "rarity"),
    ("Plate Armor (+1)", 5500, "rarity"),
    ("Adamantine Armor (Plate)", 1900, "rarity"),
    ("Flame Tongue Greatsword", 4050, "rarity"),
    ("Defender (Club)", 200000.1, "rarity"),
    ("Mysterious Deck", 200000, "rarity"),
    ("Spell Scroll of Fireball", 300, "scribe"),
    ("Potions of Healing", None, None),
])
def test_item_catalog_resolves_prices(name, price, method):
    rows = c.get("/api/rules/list/item", params={"q": name, "katalog": True}).json()["items"]
    data = next(row["data"] for row in rows if row["name"] == name)
    assert data["cena"] == price
    assert data.get("cena_odhad") == method
    if method == "rarity":
        detail = c.get(f"/api/rules/item/{name}", params={"html": True}).json()["html"]
        assert "odhad dle vzácnosti" in detail


@pytest.mark.parametrize("name,price", [("Bloodseeker Ammunition", 20000), ("Winged Ammunition", 200)])
def test_legacy_ammunition_uses_consumable_price(name, price):
    row, = c.get("/api/rules/list/item", params={"q": name, "katalog": True, "legacy": True}).json()["items"]
    assert row["data"]["cena"] == price


def test_index_armor_price_includes_base_equipment():
    row, = c.get("/api/rules/list/item", params={"q": "Sentinel Shield", "katalog": True}).json()["items"]
    assert row["data"]["cena"] == 410
    assert row["data"]["cena_odhad"] == "rarity"


def test_artifact_value_is_priceless():
    row, = c.get("/api/rules/list/item", params={"q": "Dragon Orb", "katalog": True}).json()["items"]
    assert row["data"]["cena"] is None
    assert row["data"]["cena_bezcenny"] is True


def test_catalog_hides_legacy_subclasses_from_list_and_detail():
    items = c.get("/api/rules/list/subclass?katalog=true").json()["items"]
    assert "Champion" in {row["key"] for row in items}
    assert "Battlerager" not in {row["key"] for row in items}
    assert all(not row["data"].get("legacy") for row in items)
    assert c.get("/api/rules/subclass/Battlerager?html=true").status_code == 404
    assert c.get("/api/rules/subclass/Champion?html=true").status_code == 200


def test_handbook_separates_player_chapters_from_dm_tools():
    chapters = {k["id"]: k for k in c.get("/api/prirucka").json()["kapitoly"]}
    assert {s["id"] for s in chapters["hra"]["sekce"]} >= {"d20-tests", "combat"}
    assert "multiclassing" in {s["id"] for s in chapters["tvorba"]["sekce"]}
    assert "<table>" in c.get("/api/prirucka/tvorba/multiclassing").json()["html"]
    assert not any("nastroje_pj" in s["id"] for k in chapters.values() for s in k["sekce"])


def test_handbook_includes_creature_translations():
    owl = c.get("/api/prirucka/polozka/monster/Owl").json()["html"]
    assert "Sova nevyvolává Opportunity Attacks, když odlétá z dosahu nepřítele." in owl
    assert "Passive Perception 11" in c.get("/api/prirucka/polozka/monster/Bat").json()["html"]
    assert "5 (2d4)" in c.get("/api/prirucka/polozka/monster/Venomous Snake").json()["html"]
    creatures = c.get("/api/prirucka/tvorove/zvirata").json()["polozky"]
    assert {
        "Bat", "Cat", "Crab", "Deer", "Eagle", "Frog", "Giant Badger", "Giant Crab", "Giant Spider",
        "Hawk", "Owl", "Rat", "Raven", "Spider", "Venomous Snake", "Weasel", "Wolf",
    } <= {p["key"] for p in creatures}


def test_srd_bestiary_cover_is_optional_and_shared_with_handbook(tmp_path, monkeypatch):
    monkeypatch.setattr(catalog_images, "ROOT", tmp_path)
    asset = "web/assets/srd/obrazky/bestiar/Netvor_Venomous_Snake.webp"
    key = "Venomous Snake"

    def cover_urls():
        catalog = c.get("/api/rules/list/monster", params={"katalog": "true", "q": key}).json()["items"]
        handbook = c.get("/api/prirucka/tvorove/zvirata").json()["polozky"]
        return [next(row["nahledy"] for row in items if row["key"] == key) for items in (catalog, handbook)]

    assert cover_urls() == [[], []]
    path = tmp_path / asset
    path.parent.mkdir(parents=True)
    path.touch()
    assert cover_urls() == [[f"/repo/{asset}"], [f"/repo/{asset}"]]


def test_handbook_details_include_initiative_and_lifespan():
    wolf = c.get("/api/prirucka/polozka/monster/Wolf").json()["html"]
    elf = c.get("/api/prirucka/polozka/species/Elf").json()["html"]
    assert "<b>Initiative:</b> 2" in wolf
    assert "<b>Délka života:</b>" in elf and "750 let" in elf


def test_handbook_search_spans_prose_catalogs_and_translations():
    def search(q, **params):
        return c.get("/api/prirucka/hledat", params={"q": q, **params}).json()

    assert search("fireball")["items"][0]["url"] == "/prirucka/kouzla/popisy#i-Fireball"
    assert search("   ")["items"] == []
    assert "/prirucka/kouzla/popisy#i-Fireball" in {r["url"] for r in search("jasna cara")["items"]}
    assert "/prirucka/kouzla/popisy#i-Fireball" not in {r["url"] for r in search("jasna cara", lang="en")["items"]}
    assert "/prirucka/hra/combat#mounted-combat" in {r["url"] for r in search("mounted combat")["items"]}
    first, second = search("saving throw"), search("saving throw", offset=25)
    assert first["total"] == second["total"] > 25
    assert not {r["url"] for r in first["items"]} & {r["url"] for r in second["items"]}


@pytest.mark.parametrize("query", ["prubeh hry", "rhythm of play"])
def test_handbook_search_finds_prose_heading_in_both_languages(query):
    items = c.get("/api/prirucka/hledat", params={"q": query}).json()["items"]
    assert items[0]["url"] == "/prirucka/hra/rhythm-of-play"


@pytest.mark.parametrize("query,name", [("Wizard", "wizard"), ("paladin spell list", "paladin")])
def test_handbook_search_finds_class_spell_list_anchors(query, name):
    items = c.get("/api/prirucka/hledat", params={"q": query}).json()["items"]
    assert f"/prirucka/kouzla/seznamy#{name}" in {item["url"] for item in items}
    html = c.get("/api/prirucka/kouzla/seznamy").json()["html"]
    assert f'<h3 id="{name}">' in html


def test_handbook_catalogs_expose_class_links_and_sortable_spell_fields():
    classes = c.get("/api/prirucka/povolani/prehled").json()["polozky"]
    wizard = next(row for row in classes if row["key"] == "Wizard")
    assert wizard["url"] == "/prirucka/povolani/wizard"
    assert wizard["meta"]["hit_die"] == 6

    spell_lists = c.get("/api/prirucka/kouzla/seznamy").json()
    wizard_spells = next(group for group in spell_lists["skupiny"] if group["id"] == "wizard")
    assert "Fireball" in wizard_spells["klice"]
    fireball = next(row for row in spell_lists["polozky"] if row["key"] == "Fireball")
    assert fireball["meta"]["uroven"] == "Level 3"
    assert fireball["meta"]["slozky"].startswith("V, S, M")
    assert fireball["meta"]["tridy"] == ["Sorcerer", "Wizard"]
    detection = next(row["meta"] for row in spell_lists["polozky"] if row["key"] == "Detect Magic")
    assert detection["trvani"].startswith("Concentration")
    assert detection["cas"].endswith("Ritual")
    assert c.get("/api/rules/spell/Fireball", params={"html": "true"}).json()["html"]
    beasts = c.get("/api/prirucka/tvorove/zvirata").json()["polozky"]
    wolf = next(row["meta"] for row in beasts if row["key"] == "Wolf")
    assert wolf["rychlost"] == {"walk": 40}
    assert wolf["xp"] == 50


def test_handbook_pager_visits_class_overview_before_first_class():
    calculator = c.get("/api/prirucka/tvorba/kalkulacka").json()
    overview = c.get("/api/prirucka/povolani/prehled").json()
    barbarian = c.get("/api/prirucka/povolani/barbarian").json()
    assert (calculator["next"]["kap"], calculator["next"]["sek"]) == ("povolani", "prehled")
    assert (overview["prev"]["kap"], overview["prev"]["sek"]) == ("tvorba", "kalkulacka")
    assert (overview["next"]["kap"], overview["next"]["sek"]) == ("povolani", "barbarian")
    assert (barbarian["prev"]["kap"], barbarian["prev"]["sek"]) == ("povolani", "prehled")


def test_handbook_catalog_preserves_custom_item_type_weight_and_attunement(monkeypatch):
    from app.ingest.rules import normalize_custom

    item = normalize_custom("predmet", {"nazev": "Custom Item", "typ": "wondrous", "hmotnost": 2, "naladeni": False}, "Custom_Item.md")
    monkeypatch.setattr(prirucka, "_rows", lambda kind: [("Custom Item", "Custom Item", item)] if kind == "item" else [])
    meta = prirucka.polozky("item")[0]["meta"]
    assert meta["typ"] == "wondrous"
    assert meta["hmotnost"] == 2
    assert meta["naladeni"] is False


def test_handbook_search_ignores_invalid_custom_spell_level_in_class_lists(monkeypatch):
    rows = prirucka._rows
    spell = ("Custom Spell", "Custom Spell", {"uroven": "invalid", "tridy": ["Wizard", "Fighter"], "vlastni": True})
    monkeypatch.setattr(prirucka, "_rows", lambda kind: [*rows(kind), spell] if kind == "spell" else rows(kind))

    items = c.get("/api/prirucka/hledat", params={"q": "Wizard"}).json()["items"]
    assert "/prirucka/kouzla/seznamy#wizard" in {item["url"] for item in items}
    items = c.get("/api/prirucka/hledat", params={"q": "Custom Spell"}).json()["items"]
    assert items[0]["url"] == "/prirucka/kouzla/popisy#i-Custom%20Spell"
    html = c.get("/api/prirucka/kouzla/seznamy").json()["html"]
    assert "Fireball" in html and "Custom Spell" not in html
    fighter = c.get("/api/prirucka/povolani/fighter").json()["html"]
    assert 'href="/prirucka/kouzla/seznamy#fighter"' not in fighter
    redirect = c.get("/api/prirucka/presmerovani", params={"chapter": "kouzla", "anchor": "seznam-Fighter"})
    assert redirect.json()["url"] == "/prirucka/kouzla/sesilani"


def test_handbook_related_links_and_conditions():
    wizard = c.get("/api/prirucka/povolani/wizard").json()["html"]
    fighter = c.get("/api/prirucka/povolani/fighter").json()["html"]
    acolyte = c.get("/api/prirucka/polozka/background/Acolyte").json()["html"]
    champion = c.get("/api/prirucka/polozka/subclass/Champion").json()["html"]
    assert 'href="/prirucka/kouzla/seznamy#wizard"' in wizard
    assert 'href="/prirucka/kouzla/seznamy#fighter"' not in fighter
    assert 'href="/prirucka/featy/origin#i-Magic%20Initiate"' in acolyte
    assert 'href="/prirucka/povolani/fighter">Povolání: Fighter' in champion
    conditions = c.get("/api/prirucka/glosar/stavy").json()["polozky"]
    assert {"Deafened", "Incapacitated", "Paralyzed"} <= {p["name"] for p in conditions}
    assert {p["meta"]["stitek"] for p in conditions} == {"Condition"}


def test_handbook_explains_source_gaps_without_hiding_existing_content():
    assert "souvislý text kapitoly PHB" in c.get("/api/prirucka/vybava/zbrane").json()["html"]
    spells = c.get("/api/prirucka/kouzla/sesilani").json()["html"]
    assert "Souvislá pravidla sesílání" in spells and 'id="concentration"' in spells
    assert 'href="/prirucka/glosar/glosar#i-Concentration"' in spells
    cosmos = c.get("/api/prirucka/multivesmir/kosmologie").json()
    assert "přehled multiverza a rovin existence" in cosmos["html"] and cosmos["stranka_url"]
    assert "nikoli o úplný dodatek PHB" in c.get("/api/prirucka/tvorove/zvirata").json()["html"]


@pytest.mark.parametrize("chapter,anchor,url", [
    ("", "", "/prirucka"),
    ("nezname", "", "/prirucka"),
    ("hrani-hry", "", "/prirucka/hra/rhythm-of-play"),
    ("hrani-hry", "d20-tests", "/prirucka/hra/d20-tests"),
    ("hrani-hry", "ability-checks_1", "/prirucka/hra/social-interaction#ability-checks"),
    ("tvorba-postavy", "multiclassing", "/prirucka/tvorba/multiclassing"),
    ("povolani", "class-Wizard", "/prirucka/povolani/wizard"),
    ("povolani", "subclass-Champion", "/prirucka/povolani/fighter#i-Champion"),
    ("puvod-postavy", "background-Acolyte", "/prirucka/puvod/pozadi#i-Acolyte"),
    ("odbornosti", "epicke", "/prirucka/featy/epic-boon"),
    ("vybaveni", "item-Shield", "/prirucka/vybava/zbroje#i-Shield"),
    ("kouzla", "seznam-Wizard", "/prirucka/kouzla/seznamy#wizard"),
    ("kouzla", "spell-Fireball", "/prirucka/kouzla/popisy#i-Fireball"),
    ("multiverzum", "", "/prirucka/multivesmir/kosmologie"),
    ("tvorove", "monster-Venomous Snake", "/prirucka/tvorove/zvirata#i-Venomous%20Snake"),
    ("glosar", "stavy", "/prirucka/glosar/stavy"),
])
def test_legacy_handbook_links(chapter, anchor, url):
    response = c.get("/api/prirucka/presmerovani", params={"chapter": chapter, "anchor": anchor})
    assert response.json() == {"url": url}
