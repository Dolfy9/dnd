import json
import subprocess
import sys
import tempfile
import unittest

import numpy as np
from PIL import Image

from import_gen12 import CUTOUTS, FX, TEXTURES, MAPS, ROOT, seamless, slug


class Gen12AssetsTest(unittest.TestCase):
    def test_cutouts_variants_off_art_and_shadow_profiles(self):
        assets = {a["id"]:a for a in json.loads((MAPS/"bojove/assets/assety.json").read_text())["assety"]}
        profiles = json.loads((MAPS/"bojove/assets/stiny.json").read_text())
        for name,(_,w,h,height) in CUTOUTS.items():
            a=assets[slug(name)]
            self.assertEqual((a["w"],a["h"],a["vyska"]),(w,h,height))
            paths=[a["src"],*a["varianty"]]
            self.assertEqual(len(paths),3)
            self.assertEqual(len({(MAPS/p).read_bytes() for p in paths}),3)
            self.assertEqual(len(profiles[a["id"]]["hulls"]),3)
            for path in paths:
                with self.subTest(path=path),Image.open(MAPS/path) as im:
                    self.assertEqual(im.mode,"RGBA")
                    self.assertEqual(im.format,"WEBP")
                    self.assertLessEqual(max(im.size),512)
                    rgb=np.asarray(im,dtype=int)
                    self.assertEqual(rgb[0,0,3],0)
                    self.assertGreater(float((rgb[:,:,3]>32).mean()),.15)
                    self.assertFalse(((np.minimum(rgb[:,:,0],rgb[:,:,2])-rgb[:,:,1]>30)&(rgb[:,:,3]>0)).any())
            if "srcVyp" in a:
                self.assertTrue(a["prepinatelny"])
                self.assertEqual(a["anim"],"ohen")
                self.assertIn("color",a["light"])
                with Image.open(MAPS/a["src"]) as on,Image.open(MAPS/a["srcVyp"]) as off:
                    self.assertEqual(on.size,off.size)
                    self.assertTrue(np.array_equal(np.asarray(on)[:,:,3],np.asarray(off)[:,:,3]))
                    self.assertLess(np.asarray(off)[:,:,:3].mean(),np.asarray(on)[:,:,:3].mean())

    def test_fx_are_local_screen_overlays_and_textures_are_seamless(self):
        assets={a["id"]:a for a in json.loads((MAPS/"bojove/assets/assety.json").read_text())["assety"]}
        textures={a["id"]:a for a in json.loads((MAPS/"bojove/textury/textury.json").read_text())["textury"]}
        for name,(_,anim,_,_) in FX.items():
            a=assets[slug(name)]
            self.assertEqual(a["blend"],"screen")
            self.assertEqual(a["anim"],anim)
            self.assertFalse(a["blocks"])
            self.assertTrue((MAPS/a["src"]).is_file())
        for name in TEXTURES:
            with Image.open(MAPS/textures[slug(name)]["src"]) as im:
                rgb=np.asarray(im)
                self.assertTrue(np.array_equal(rgb[0],rgb[-1]))
                self.assertTrue(np.array_equal(rgb[:,0],rgb[:,-1]))
        blank=seamless(Image.new("RGB",(64,64),(45,45,45)))
        self.assertEqual(blank.size,(512,512))

    def test_missing_inputs_fail_without_writes(self):
        manifest=MAPS/"bojove/assets/assety.json"
        before=manifest.read_bytes()
        with tempfile.TemporaryDirectory() as source:
            result=subprocess.run([sys.executable,str(ROOT/"tools/import_gen12.py"),source],capture_output=True,text=True)
        self.assertNotEqual(result.returncode,0)
        self.assertIn("Chybí zdrojové obrázky",result.stderr)
        self.assertEqual(manifest.read_bytes(),before)


if __name__ == "__main__":
    unittest.main()
