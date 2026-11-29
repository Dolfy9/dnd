import json
import subprocess
import sys
import tempfile
import unittest

import numpy as np
from PIL import Image

from import_gen13 import ASSETS, MAPS, ROOT, extinguish, feather, slug


class Gen13AssetsTest(unittest.TestCase):
    def test_variants_profiles_alpha_and_no_magenta(self):
        assets={a["id"]:a for a in json.loads((MAPS/"bojove/assets/assety.json").read_text())["assety"]}
        profiles=json.loads((MAPS/"bojove/assets/stiny.json").read_text())
        for name in ASSETS:
            asset=assets[slug(name)]
            paths=[asset["src"],*asset["varianty"]]
            self.assertEqual(len(paths),3)
            self.assertEqual(len({(MAPS/p).read_bytes() for p in paths}),3)
            self.assertEqual(len(profiles[asset["id"]]["hulls"]),3)
            for path in paths:
                with self.subTest(path=path),Image.open(MAPS/path) as image:
                    pixels=np.asarray(image,dtype=int)
                    self.assertEqual(image.mode,"RGBA")
                    self.assertEqual(pixels[0,0,3],0)
                    self.assertTrue((pixels[:,:,3]>32).any())
                    self.assertFalse(((np.minimum(pixels[:,:,0],pixels[:,:,2])-pixels[:,:,1]>30)&(pixels[:,:,3]>0)).any())
        candle=assets["kat-skull-candles-top"]
        with Image.open(MAPS/candle["src"]) as on,Image.open(MAPS/candle["srcVyp"]) as off:
            self.assertTrue(np.array_equal(np.asarray(on)[:,:,3],np.asarray(off)[:,:,3]))
            self.assertLess(np.asarray(off)[:,:,:3].mean(),np.asarray(on)[:,:,:3].mean())

    def test_feather_and_extinguish_preserve_empty_alpha(self):
        image=Image.new("RGBA",(32,32),(240,180,35,255))
        treated=feather(image)
        self.assertEqual(treated.getpixel((0,0))[3],0)
        self.assertEqual(treated.getpixel((16,16))[3],255)
        empty=Image.new("RGBA",(32,32))
        self.assertIsNone(feather(empty).getbbox())
        self.assertIsNone(extinguish(empty).getbbox())

    def test_missing_inputs_do_not_write_catalog(self):
        path=MAPS/"bojove/assets/assety.json";before=path.read_bytes()
        with tempfile.TemporaryDirectory() as source:
            result=subprocess.run([sys.executable,str(ROOT/"tools/import_gen13.py"),source],capture_output=True,text=True)
        self.assertNotEqual(result.returncode,0)
        self.assertIn("Chybí zdroje",result.stderr)
        self.assertEqual(path.read_bytes(),before)


if __name__=="__main__":unittest.main()
