import json
import tempfile
import unittest
from collections import deque
from pathlib import Path

from mapa_epicke import ROOT, update_store
from mapa_katakomby import generate, HALLS, MAP_ID


class CatacombTest(unittest.TestCase):
    def test_purposeful_room_clusters_and_solid_altar(self):
        m=generate();objects=m["objekty"]
        halls=[o for o in objects if any(x<o["x"]<x+w and y<o["y"]<y+h for x,y,w,h,_ in HALLS)]
        self.assertGreater(len(halls),len(objects)*.6)
        altar=next(o for o in objects if o["asset"]=="kat-necro-altar")
        self.assertTrue(altar["blocks"])
        self.assertGreater(altar["vyska"],0)
        self.assertTrue(all(abs(x-altar["x"])>altar["w"]/2+.5 or abs(y-altar["y"])>altar["h"]/2+.5
                            for x,y in m["start"]["druzina"]+m["start"]["nepratele"]))
        self.assertTrue(all(o.get("v")==0 for o in objects if o["asset"]=="gen2-sloup"))
        self.assertGreaterEqual(sum(o["asset"]=="kat-sarcophagus-lid-broken" for o in objects),12)
        sanctum=[o for o in objects if 48<o["x"]<71 and 38<o["y"]<54]
        self.assertGreaterEqual(sum(o["asset"]=="kat-open-grimoire" for o in sanctum),3)
        self.assertGreaterEqual(sum(o["asset"]=="kat-skull-candles-top" for o in sanctum),15)
        cold=[o for o in objects if 49<o["x"]<70 and 8<o["y"]<22 and o.get("light",{}).get("color")=="#9cb9d9"]
        self.assertEqual(len(cold),1)
        self.assertEqual(cold[0]["asset"],"kat-statue-king-top")
        self.assertGreater(cold[0]["light"]["intenzita"],.3)

    def test_deterministic_editable_budget_and_manifest_references(self):
        m=generate()
        self.assertEqual(m,generate())
        self.assertEqual(m["id"],MAP_ID)
        self.assertEqual(len(m["mrizka"]),60)
        self.assertTrue(all(len(r)==80 for r in m["mrizka"]))
        self.assertNotIn("obrazek",m)
        self.assertGreaterEqual(len(m["objekty"]),600)
        self.assertLessEqual(len(m["objekty"]),800)
        flat=[o for o in m["objekty"] if o.get("z")==-12]
        self.assertGreater(len(flat),70)
        self.assertTrue(all(o["stin"] is False and o["anim"] is False and o["blocks"] is False for o in flat))
        self.assertEqual(len(m["svetla"]),2)
        empty=sum(not any(abs(o["x"]-x-.5)<=1.5 and abs(o["y"]-y-.5)<=1.5 for o in m["objekty"])
                  for y,row in enumerate(m["mrizka"]) for x,c in enumerate(row) if c not in "#~")
        self.assertGreater(empty,500)
        assets={a["id"]:a for a in json.loads((ROOT/"11_Mapy/bojove/assets/assety.json").read_text())["assety"]}
        textures={t["id"] for t in json.loads((ROOT/"11_Mapy/bojove/textury/textury.json").read_text())["textury"]}
        for o in m["objekty"]:
            self.assertIn(o["asset"],assets)
            self.assertLessEqual(o.get("v",0),len(assets[o["asset"]].get("varianty",[])))
            self.assertTrue(0<o["x"]<80 and 0<o["y"]<60)
        for p in m["malba"]:
            self.assertIn(p["t"],textures)
        for key in ["objekty","steny","svetla","poznamky","malba"]:
            self.assertEqual(len(m[key]),len({v["id"] for v in m[key]}))
        self.assertLess(m["atmosfera"]["amb"],.4)
        self.assertTrue(m["mlha"])
        self.assertEqual(len(m["interiery"]),1)
        self.assertGreaterEqual(sum(o["asset"]=="kat-ossuary-niche-strip" for o in m["objekty"]),35)
        removed={"kat-ossuary-wall","kat-burial-alcove-coffin","kat-skull-candles","z-socha-kral","z-urna-kamen","pavouk-web","d-sut","d-kaluz","d-mech","d-prasklina"}
        self.assertTrue(removed.isdisjoint(o["asset"] for o in m["objekty"]))
        for asset in ["kat-bone-scatter","kat-rubble-scatter","kat-cobweb-grey","kat-burial-alcove-top","kat-statue-king-top","kat-urn-top"]:
            self.assertTrue(any(o["asset"]==asset for o in m["objekty"]),asset)
        nonflat=[o for o in m["objekty"] if assets[o["asset"]].get("vyska",0)>0 and not assets[o["asset"]].get("blend")]
        self.assertTrue(all(o.get("stin") is True for o in nonflat))
        emitters=[(o,o.get("light",assets[o["asset"]].get("light"))) for o in m["objekty"]]
        emitters=[(o,l) for o,l in emitters if l and l.get("intenzita",1)>0]
        self.assertGreaterEqual(sum(bool(l.get("stiny")) for _,l in emitters),7)
        self.assertLessEqual(sum(bool(l.get("stiny")) for _,l in emitters),9)
        self.assertTrue(all(not any(abs(o["x"]-l["x"])<.2 and abs(o["y"]-l["y"])<.2 for o,_ in emitters) for l in m["svetla"]))
        candle=assets["kat-skull-candles-top"]
        self.assertTrue(candle["prepinatelny"])
        self.assertTrue((ROOT/"11_Mapy"/candle["srcVyp"]).is_file())
        profiles=json.loads((ROOT/"11_Mapy/bojove/assets/stiny.json").read_text())
        for asset in ["kat-"+name for name in ["ossuary-niche-strip","burial-alcove-top","skull-candles-top","statue-king-top","urn-top","cobweb-grey","bone-scatter","rubble-scatter"]]:
            self.assertEqual(len(assets[asset]["varianty"]),2)
            self.assertEqual(len(profiles[asset]["hulls"]),3)
        self.assertGreaterEqual(sum(w.get("art")=="kat-portcullis" for w in m["steny"]),4)
        self.assertTrue(any(w["typ"]=="secret" for w in m["steny"]))
        self.assertGreater(sum(w["a"][0]!=w["b"][0] and w["a"][1]!=w["b"][1] for w in m["steny"]),30)
        self.assertGreater(sum(p["h"]<.5 for p in m["malba"]),10)
        for texture in ["melka-voda","hluboka-voda","mramor"]:
            patches=[p for p in m["malba"] if p["t"]==texture]
            self.assertTrue(patches)
            self.assertTrue(all(p["h"]<=.2 and p["b"]>=2.6 for p in patches))
        self.assertTrue(all(l.get("efekt")=="zadny" for l in m["svetla"]))

    def test_all_halls_and_corridors_connect_with_open_doors(self):
        m=generate();grid=m["mrizka"]
        free={(x,y) for y,r in enumerate(grid) for x,c in enumerate(r) if c!="#"}
        start=tuple(m["start"]["druzina"][0]);seen={start};queue=deque([start])
        while queue:
            x,y=queue.popleft()
            for p in [(x-1,y),(x+1,y),(x,y-1),(x,y+1)]:
                if p in free and p not in seen:
                    seen.add(p);queue.append(p)
        self.assertEqual(free,seen)
        for x,y,w,h,_ in HALLS:
            self.assertIn((x+w//2,y+h//2),seen)
        self.assertTrue(all(tuple(p) in seen for p in m["start"]["druzina"]))
        self.assertGreater(sum(c=="~" for r in grid for c in r),20)

    def test_store_preserves_other_maps_empty_store_and_replaces_only_own_id(self):
        with tempfile.TemporaryDirectory() as d:
            path=Path(d)/"maps.json"
            original={"mapy":[{"id":"protected","nazev":"Nedotýkat"}],"custom":{"keep":True}}
            path.write_text(json.dumps(original))
            update_store(path,[generate()]);update_store(path,[generate()])
            result=json.loads(path.read_text())
            self.assertEqual(result["mapy"][0],original["mapy"][0])
            self.assertEqual(result["custom"],original["custom"])
            self.assertEqual(sum(m["id"]==MAP_ID for m in result["mapy"]),1)
            path.write_text('{"mapy":[]}')
            update_store(path,[generate()])
            self.assertEqual(len(json.loads(path.read_text())["mapy"]),1)


if __name__ == "__main__":
    unittest.main()
