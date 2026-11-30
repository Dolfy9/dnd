"""Příručka hráče: struktura PHB 2024, sekce, filtry a vyřazení legacy obsahu."""
from fastapi.testclient import TestClient

from app.main import app

c = TestClient(app)


def _toc():
    r = c.get("/api/prirucka")
    assert r.status_code == 200
    return r.json()["kapitoly"]


def test_poradi_kapitol_phb():
    ids = [k["id"] for k in _toc()]
    assert ids == ["uvod", "hra", "tvorba", "povolani", "puvod", "featy", "vybava", "kouzla",
                   "multivesmir", "tvorove", "glosar"]


def test_povolani_phb_poradi_a_bez_legacy():
    kap = next(k for k in _toc() if k["id"] == "povolani")
    names = [s["nazev"] for s in kap["sekce"]]
    assert names[:12] == ["Barbarian", "Bard", "Cleric", "Druid", "Fighter", "Monk", "Paladin",
                          "Ranger", "Rogue", "Sorcerer", "Warlock", "Wizard"]
    r = c.get("/api/prirucka/povolani/fighter").json()
    assert "Core Fighter Traits" in r["html"] and "Second Wind" in r["html"]
    assert r["akce"] == {"trida": "Fighter"}
    sub = {p["name"] for p in r["polozky"]}
    assert "Champion" in sub
    assert all(p["meta"]["trida"] == "Fighter" for p in r["polozky"])


def test_legacy_vyrazeno():
    druhy = c.get("/api/prirucka/puvod/druhy").json()["polozky"]
    assert druhy and not any("2014" in p["zdroj"] for p in druhy)
    assert not any(p["zdroj"].startswith("Mordenkainen") for p in druhy)


def test_kapitola_rozdelena_a_glosar_odkazy():
    kap = next(k for k in _toc() if k["id"] == "hra")
    assert [s["nazev"] for s in kap["sekce"]][0] == "Rhythm of Play"
    r = c.get("/api/prirucka/hra/combat").json()
    assert r["toc"] and r["prev"]["sek"] == "exploration"
    assert 'data-srd="glosar:' in r["html"]


def test_featy_podle_kategorie_a_kouzla_filtry():
    f = c.get("/api/prirucka/featy/origin").json()["polozky"]
    assert f and all(p["meta"]["kategorie"] == "Origin" for p in f)
    k = c.get("/api/prirucka/kouzla/popisy").json()
    pole = {x["pole"]: x["hodnoty"] for x in k["filtry"]}
    assert pole["uroven"][0] == "Cantrip" and "Wizard" in pole["tridy"]


def test_detail_cs_en():
    cs = c.get("/api/prirucka/polozka/spell/Acid Splash?lang=cs").json()["html"]
    en = c.get("/api/prirucka/polozka/spell/Acid Splash?lang=en").json()["html"]
    assert "Casting Time" in en and cs != en
    assert c.get("/api/prirucka/polozka/monster/Wolf").json()["html"].count("<h4>") >= 1
    assert c.get("/api/prirucka/nic/nic").status_code == 404


def test_kapitoly_bez_artefaktu_pdf():
    for sek in ("create-your-character", "multiclassing", "level-advancement"):
        r = c.get(f"/api/prirucka/tvorba/{sek}").json()
        assert "\x07" not in r["html"]
        assert all("&para;" not in t["title"] and "¶" not in t["title"] for t in r["toc"])
    mc = c.get("/api/prirucka/tvorba/multiclassing").json()["html"]
    # tabulka Multiclass Spellcaster celá včetně 20. úrovně
    assert "<td>20</td>" in mc and "\n20 4 3 3" not in mc


def test_postup_vsech_20_urovni():
    r = c.get("/api/prirucka/povolani/warlock?lang=en").json()
    assert [t["title"] for t in r["toc"]] == [f"Level {i}" for i in range(1, 21)]
    assert "Mystic Arcanum (Level 7 Spell)" in r["html"]
    b = c.get("/api/prirucka/povolani/barbarian?lang=en").json()["html"]
    l13 = b[b.find('id="uroven-13"'):b.find('id="uroven-14"')]
    assert "Staggering Blow" in l13 and "2d10" not in l13


def test_kalkulacka_multiclass():
    r = c.post("/api/prirucka/kalkulacka", json={
        "druh": "Elf", "tridy": [{"trida": "Paladin", "uroven": 6}, {"trida": "Warlock", "uroven": 3}, {"trida": "Sorcerer", "uroven": 2}],
        "atributy": {"STR": 14, "CHA": 16}}).json()
    assert r["uroven"] == 11 and r["pb"] == 4
    assert r["kouzelnicka_uroven"] == 5 and r["sloty"][:3] == [4, 3, 2]
    assert r["pact"] == {"pocet": 2, "uroven": 2}
    assert r["zachrany_zdatnost"] == ["WIS", "CHA"]
    assert all(p["splneno"] for p in r["prerekvizity"])
    assert any("Warlock" == z["trida"] and z["typ"] == "multiclass" for z in r["zdatnosti"])


def test_kalkulacka_monk_potrebuje_dex_i_wis():
    r = c.post("/api/prirucka/kalkulacka", json={
        "tridy": [{"trida": "Fighter", "uroven": 1}, {"trida": "Monk", "uroven": 1}],
        "atributy": {"STR": 13, "DEX": 14, "WIS": 12}}).json()
    monk = next(p for p in r["prerekvizity"] if p["trida"] == "Monk")
    assert monk["rezim"] == "all" and monk["splneno"] is False


def test_kalkulacka_chyby():
    assert c.post("/api/prirucka/kalkulacka", json={"tridy": [{"trida": "Fighter", "uroven": 15}, {"trida": "Rogue", "uroven": 6}]}).json()["chyby"]
    assert c.post("/api/prirucka/kalkulacka", json={"tridy": []}).json()["chyby"]


# ---------- ověření kalkulačky proti tabulkám povolání (všechna povolání × úrovně 1–20) ----------
import json as _json
from app import prirucka as _P
from app.engine.compute import MULTI as _MULTI

_R = _json.loads((_P.A / "pravidla2024.json").read_text(encoding="utf-8"))
_COLS = _P.SLOT_COLS


def _calc(tridy):
    r = _P.kalkulacka({"tridy": tridy})
    assert not r.get("chyby"), r
    return r


def test_single_class_kouzla_odpovidaji_tabulce():
    chyby = []
    for tn, cl in _R["tridy"].items():
        tab = cl.get("tabulka") or {}
        if not tab or not any(c in tab["1"] for c in ("Cantrips", "Prepared Spells", "1st", "Slot Level")) \
                and not any(c in tab.get("2", {}) for c in ("1st", "Prepared Spells")):
            continue
        for lv in range(1, 21):
            row = tab[str(lv)]
            r = _calc([{"trida": tn, "uroven": lv}])
            k = next((x for x in r["kouzla"] if x["trida"] == tn), None)
            if "Slot Level" in row:
                if r["pact"] != {"pocet": int(row["Spell Slots"]), "uroven": int(row["Slot Level"])}:
                    chyby.append((tn, lv, "pact", r["pact"]))
            else:
                exp = [_P._int0(row.get(c)) for c in _COLS]
                if r["sloty"] != exp:
                    chyby.append((tn, lv, "sloty", r["sloty"], exp))
                # engine (karta postavy) musí dát stejné sloty
                if r["sloty"] and (list(_P.charsheet_slots(tn, lv)) + [0] * 9)[:9] != exp:
                    chyby.append((tn, lv, "engine sloty", _P.charsheet_slots(tn, lv), exp))
            if k is None:
                if any(_P._int0(row.get(c)) for c in ("Cantrips", "Prepared Spells")):
                    chyby.append((tn, lv, "chybí kouzlení"))
                continue
            if k["cantrips"] != _P._int0(row.get("Cantrips")) or k["pripravena"] != _P._int0(row.get("Prepared Spells")):
                chyby.append((tn, lv, "počty", k["cantrips"], k["pripravena"], row.get("Cantrips"), row.get("Prepared Spells")))
            if k["pripravena"] and not k["max_uroven"]:
                chyby.append((tn, lv, "připravená bez úrovně"))
            if any(not k["vyber"].get(str(l)) for l in range(1, k["max_uroven"] + 1)):
                chyby.append((tn, lv, "prázdný seznam kouzel", {l: len(v) for l, v in k["vyber"].items()}))
    assert not chyby, chyby[:20]


def test_third_caster_proti_tabulce_subclassu():
    for sub, tn in (("Eldritch Knight", "Fighter"), ("Arcane Trickster", "Rogue")):
        tab = next(rows for head, rows in _P.text_tables(_R["podtridy"][sub]["rysy"]["Spellcasting"]["text"]) if "Prepared Spells" in head)
        assert [int(r[0]) for r in tab] == list(range(3, 21))
        for row in tab:
            lv = int(row[0])
            r = _calc([{"trida": tn, "uroven": lv, "podtrida": sub}])
            k = r["kouzla"][0]
            assert k["pripravena"] == int(row[1]) and k["seznam"] == "Wizard"
            assert r["sloty"][:4] == [_P._int0(x) for x in row[2:6]], (sub, lv, r["sloty"])
            assert k["cantrips"] == (_P.THIRD_CANTRIPS[sub][1] if lv >= 10 else _P.THIRD_CANTRIPS[sub][0])


def test_multiclass_tabulka_je_tabulka_plneho_kouzelnika():
    w = _R["tridy"]["Wizard"]["tabulka"]
    for lv in range(1, 21):
        assert (_MULTI[lv] + [0] * 9)[:9] == [_P._int0(w[str(lv)].get(c)) for c in _COLS]


def test_multiclass_kouzelnicka_uroven_2024():
    # (třídy, očekávaná úroveň pro Multiclass Spellcaster)
    for tridy, lvl in [
        ([("Paladin", 5), ("Sorcerer", 2)], 5),          # 3 (nahoru) + 2
        ([("Ranger", 3), ("Cleric", 1)], 3),             # 2 + 1
        ([("Paladin", 1), ("Ranger", 1)], 2),            # 1 + 1
        ([("Wizard", 3), ("Fighter", 7, "Eldritch Knight")], 5),  # 3 + 2 (dolů)
        ([("Rogue", 5, "Arcane Trickster"), ("Bard", 4)], 5),     # 1 + 4
        ([("Artificer", 3), ("Wizard", 2)], 4),          # 2 + 2
    ]:
        rows = [{"trida": t[0], "uroven": t[1], **({"podtrida": t[2]} if len(t) > 2 else {})} for t in tridy]
        r = _calc(rows)
        assert r["kouzelnicka_uroven"] == lvl, (tridy, r["kouzelnicka_uroven"])
        assert r["sloty"] == (_MULTI[lvl] + [0] * 9)[:9], (tridy, r["sloty"])


def test_warlock_pact_a_arcanum():
    r = _calc([{"trida": "Warlock", "uroven": 17}, {"trida": "Wizard", "uroven": 3}])
    k = next(x for x in r["kouzla"] if x["trida"] == "Warlock")
    assert r["pact"] == {"pocet": 4, "uroven": 5} and k["arcanum"] == [6, 7, 8, 9]
    assert r["sloty"][:2] == [4, 2]                       # Wizard 3 jako jediný Spellcasting
    w = next(x for x in r["kouzla"] if x["trida"] == "Wizard")
    assert w["max_uroven"] == 2 and w["pripravena"] == 6
    goo = _calc([{"trida": "Warlock", "uroven": 6, "podtrida": "Great Old One Patron"}])["kouzla"][0]["vzdy"]
    assert [v["uroven"] for v in goo] == [3, 5]


def test_predpoklady_vsech_trid():
    oba = {"Monk": ("DEX", "WIS"), "Paladin": ("STR", "CHA"), "Ranger": ("DEX", "WIS")}
    for tn in ("Barbarian", "Bard", "Cleric", "Druid", "Fighter", "Monk", "Paladin", "Ranger", "Rogue", "Sorcerer", "Warlock", "Wizard"):
        ab, mode = _P.primarni(_R["tridy"][tn])
        assert ab, tn
        assert mode == ("all" if tn in oba else "any"), tn
        if tn in oba:
            assert tuple(ab) == oba[tn]
