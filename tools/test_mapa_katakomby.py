import json
import tempfile
import unittest
from collections import deque
from pathlib import Path

from mapa_epicke import ROOT, update_store
from mapa_katakomby import generate, HALLS, MAP_ID


class CatacombTest(unittest.TestCase):
    def test_flooded_crypt_organic_shore_and_source_owned_dressing(self):
        m=generate();room=[o for o in m["objekty"] if 49<o["x"]<70 and 8<o["y"]<22]
        self.assertFalse(any(o["asset"]=="kamen" for o in room))
        statues=[o for o in room if o["asset"]=="kat-statue-king-top"]
        self.assertEqual({o["v"] for o in statues},{0,1,2})
        self.assertTrue(all(o["w"]>=2 for o in statues))
        self.assertEqual(sum(bool(o.get("light")) for o in room),3)
        for asset in ("kat-sarcophagus-open","kat-sarcophagus-lid-broken","schod-dolu","p3-sloup-ruina","d-listi","kat-floor-moss","kat-cobweb-grey","kat-bone-scatter"):
            self.assertTrue(any(o["asset"]==asset for o in room),asset)
        shore=next(p for p in m["malba"] if p["t"]=="melka-voda")
        self.assertGreater(len(shore["p"]),15)
        self.assertEqual(shore["o"],1)
        self.assertNotIn("52,10",m["vyska"])
        self.assertEqual(m["vyska"]["60,15"],-5)
        self.assertEqual(m["mrizka"][16][66],"S")

    def test_purposeful_room_clusters_and_solid_altar(self):
        m=generate();objects=m["objekty"]
        for x,y,w,h,_ in HALLS:
            self.assertGreaterEqual(sum(x<o["x"]<x+w and y<o["y"]<y+h and o["asset"]!="kat-wall-base-grime" for o in objects),40)
        altar=next(o for o in objects if o["asset"]=="kat-necro-altar")
        self.assertTrue(altar["blocks"])
        self.assertGreater(altar["vyska"],0)
        self.assertTrue(all(abs(x-altar["x"])>altar["w"]/2+.5 or abs(y-altar["y"])>altar["h"]/2+.5
                            for x,y in m["start"]["druzina"]+m["start"]["nepratele"]))
        self.assertTrue(all(o.get("v")==0 for o in objects if o["asset"]=="gen2-sloup"))
        self.assertGreaterEqual(sum(o["asset"]=="kat-sarcophagus-lid-broken" for o in objects),12)
        sanctum=[o for o in objects if 48<o["x"]<71 and 38<o["y"]<54]
        self.assertGreaterEqual(sum(o["asset"]=="kat-open-grimoire" for o in sanctum),3)
        self.assertGreaterEqual(sum(o["asset"]=="kat-skull-candles-top" for o in sanctum),9)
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
        self.assertGreaterEqual(len(m["objekty"]),1000)
        self.assertLessEqual(len(m["objekty"]),1300)
        self.assertEqual(len({o["id"] for o in m["objekty"]}),len(m["objekty"]))
        flat=[o for o in m["objekty"] if o.get("z")==-12]
        self.assertGreater(len(flat),70)
        self.assertTrue(all(o["stin"] is False and o["anim"] is False and o["blocks"] is False for o in flat))
        self.assertEqual(len(m["svetla"]),2)
        empty=sum(not any(abs(o["x"]-x-.5)<=1.5 and abs(o["y"]-y-.5)<=1.5 for o in m["objekty"])
                  for y,row in enumerate(m["mrizka"]) for x,c in enumerate(row) if c not in "#~")
        self.assertGreater(empty,120)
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

    def test_varied_floor_focal_decals_and_grouped_small_dressing(self):
        m=generate();objects=m["objekty"]
        for texture in ["kat-flagstone-worn","kat-flagstone-grimy","kat-ossuary-floor"]:
            self.assertTrue(any(p["t"]==texture for p in m["malba"]))
        self.assertTrue(any(p["t"]=="kat-flagstone-grimy" and p["h"]<.2 and p["b"]>3 for p in m["malba"]))
        altar=next(o for o in objects if o["asset"]=="kat-necro-altar")
        ritual=next(o for o in objects if o["asset"]=="kat-ritual-circle-floor")
        self.assertEqual((ritual["x"],ritual["y"]),(altar["x"],altar["y"]))
        self.assertTrue(6<=ritual["w"]<=8)
        self.assertLess(ritual["z"],altar.get("z",0))
        mosaic=next(o for o in objects if o["asset"]=="kat-floor-mosaic-skull")
        self.assertEqual((mosaic["x"],mosaic["y"],mosaic["w"]),(18,15,5))
        self.assertFalse(any(o["asset"]=="kat-muted-rune" for o in objects))
        grime=[o for o in objects if o["asset"]=="kat-wall-base-grime"]
        self.assertGreater(len(grime),20)
        self.assertTrue(all(not o["blocks"] and not o["stin"] and not o["anim"] for o in grime))
        for o in objects:
            if o["w"]>=.6 or not any(x+3<o["x"]<x+w-3 and y+3<o["y"]<y+h-3 for x,y,w,h,_ in HALLS):continue
            self.assertTrue(any(p["id"]!=o["id"] and abs(p["x"]-o["x"])<.85 and abs(p["y"]-o["y"])<.85 for p in objects),o)

    def test_themed_rooms_corridor_coverage_and_ground_layering(self):
        rooms=[];m=generate(rooms);new=[o for o in m["objekty"] if o["id"].startswith("kat-dressing-")]
        for room in rooms[4:]:
            nearby=[o for o in new if abs(o["x"]-room["x"])<2 and abs(o["y"]-room["y"])<2]
            self.assertGreaterEqual(len(nearby),5,room)
        themes=[("kat-sarcophagus-open","kat-sarcophagus-lid-broken"),("kat-cave-in-rubble","p3-sloup-ruina"),
                ("kat-ossuary-niche-strip","gen2-kosti"),("kat-statue-king-top","kat-open-grimoire"),
                ("d-seno","smiti"),("kat-floor-puddle","kat-floor-moss"),("zbroj-stojan","gen2-bedny")]
        for i,(cx,cy) in enumerate(dict.fromkeys((r["x"],r["y"]) for r in rooms[4:])):
            nearby={o["asset"] for o in new if abs(o["x"]-cx)<2 and abs(o["y"]-cy)<2}
            self.assertTrue(set(themes[i%7]).issubset(nearby),(cx,cy,themes[i%7],nearby))
        self.assertTrue(all(not o["blocks"] and not o["difficult"] and o["anim"] is False for o in new))
        ground=[o for o in new if o["asset"] in ("kat-bone-scatter","kat-rubble-scatter","gen2-kosti","kat-floor-moss")]
        self.assertGreater(len(ground),300)
        self.assertTrue(all(o["z"]<0 for o in ground))
        small=[(r["x"],r["y"]) for r in rooms[4:]]
        for y,row in enumerate(m["mrizka"]):
            for x,c in enumerate(row):
                if c=="#" or x==0 or y==0 or x==79 or y==59:continue
                if any(hx-1<x<hx+w and hy-1<y<hy+h for hx,hy,w,h,_ in HALLS):continue
                if any(abs(x+.5-cx)<2.4 and abs(y+.5-cy)<2.4 for cx,cy in small):continue
                if not any(m["mrizka"][y+dy][x+dx]=="#" for dx,dy in [(1,0),(-1,0),(0,1),(0,-1)]):continue
                self.assertTrue(any((o["x"]-x-.5)**2+(o["y"]-y-.5)**2<16 for o in new),(x,y))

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
