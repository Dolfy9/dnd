import json
import tempfile
import unittest
from collections import deque
from pathlib import Path

from mapa_epicke import ROOT, update_store
from mapa_katakomby import generate, HALLS, MAP_ID


class CatacombTest(unittest.TestCase):
    def test_deterministic_editable_budget_and_manifest_references(self):
        m=generate()
        self.assertEqual(m,generate())
        self.assertEqual(m["id"],MAP_ID)
        self.assertEqual(len(m["mrizka"]),60)
        self.assertTrue(all(len(r)==80 for r in m["mrizka"]))
        self.assertNotIn("obrazek",m)
        self.assertGreaterEqual(len(m["objekty"]),1200)
        self.assertLessEqual(len(m["objekty"]),2000)
        flat=[o for o in m["objekty"] if o.get("z")==-12]
        self.assertGreater(len(flat),800)
        self.assertTrue(all(o["stin"] is False and o["anim"] is False and o["blocks"] is False for o in flat))
        self.assertGreaterEqual(len(m["svetla"]),20)
        for y,row in enumerate(m["mrizka"]):
            for x,c in enumerate(row):
                if c not in "#~":
                    self.assertTrue(any(abs(o["x"]-x-.5)<=2 and abs(o["y"]-y-.5)<=2 for o in m["objekty"]),(x,y))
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
        self.assertGreaterEqual(sum(o["asset"]=="kat-ossuary-wall" for o in m["objekty"]),90)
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
