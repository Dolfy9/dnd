import json
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

from import_gen13_walls import MAPS, import_wall


class CatacombWallArtTest(unittest.TestCase):
    def test_tileable_authored_masonry_and_world_scale(self):
        path = MAPS/"bojove/textury/kat-wall-top.webp"
        with Image.open(path) as image:
            self.assertEqual(image.size, (1024, 1024))
            pixels = np.asarray(image.convert("RGB"), dtype=float)
        ordinary = (np.abs(np.diff(pixels, axis=0)).mean()+np.abs(np.diff(pixels, axis=1)).mean())/2
        self.assertLess(np.abs(pixels[0]-pixels[-1]).mean(), ordinary*1.5)
        self.assertLess(np.abs(pixels[:, 0]-pixels[:, -1]).mean(), ordinary*1.5)
        self.assertGreater(pixels.std(), 20)
        entries = json.loads((MAPS/"bojove/textury/textury.json").read_text())["textury"]
        entry = next(t for t in entries if t["id"]=="kat-wall-top")
        self.assertEqual(entry["cells"], 4)
        self.assertEqual(MAPS/entry["src"], path)

    def test_missing_source_leaves_catalog_unchanged(self):
        catalog = MAPS/"bojove/textury/textury.json"
        before = catalog.read_bytes()
        with tempfile.TemporaryDirectory() as source, self.assertRaisesRegex(ValueError, "Chybí zdroj"):
            import_wall(Path(source))
        self.assertEqual(catalog.read_bytes(), before)


if __name__=="__main__":
    unittest.main()
