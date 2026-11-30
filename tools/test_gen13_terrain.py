import json
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

from import_gen13_terrain import MAPS, TEXTURES, import_terrain


class TerrainArtTest(unittest.TestCase):
    def test_tileability_and_catalog(self):
        catalog = json.loads((MAPS/"bojove/textury/textury.json").read_text())["textury"]
        for identifier, _ in TEXTURES.values():
            entry = next(t for t in catalog if t["id"]==identifier)
            self.assertEqual(entry["cells"], 4)
            with Image.open(MAPS/entry["src"]) as image:
                self.assertEqual(image.size, (1024, 1024))
                pixels = np.asarray(image.convert("RGB"), dtype=float)
            ordinary = (np.abs(np.diff(pixels, axis=0)).mean()+np.abs(np.diff(pixels, axis=1)).mean())/2
            self.assertLess(np.abs(pixels[0]-pixels[-1]).mean(), ordinary*1.5)
            self.assertLess(np.abs(pixels[:, 0]-pixels[:, -1]).mean(), ordinary*1.5)
            self.assertGreater(pixels.std(), 10)

    def test_all_sources_required_before_writing(self):
        catalog = MAPS/"bojove/textury/textury.json"
        before = catalog.read_bytes()
        with tempfile.TemporaryDirectory() as source:
            with self.assertRaisesRegex(ValueError, "Chybí zdroj"):
                import_terrain(Path(source))
        self.assertEqual(catalog.read_bytes(), before)


if __name__=="__main__":
    unittest.main()
