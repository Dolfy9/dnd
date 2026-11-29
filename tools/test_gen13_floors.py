import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

from import_gen13_floors import DECALS, MAPS, TEXTURES, feather, import_floors, seamless


class CatacombFloorArtTest(unittest.TestCase):
    def test_periodic_edges_keep_texture_detail(self):
        yy, xx = np.mgrid[:64, :64]
        source = np.stack([xx*2+yy, xx+yy*2, (xx%9)*10+yy], axis=-1).astype("uint8")
        tile = np.asarray(seamless(Image.fromarray(source)), dtype=float)
        self.assertLess(np.abs(tile[:, 0]-tile[:, -1]).mean(), 3)
        self.assertLess(np.abs(tile[0]-tile[-1]).mean(), 3)
        self.assertGreater(tile.std(), 5)

    def test_feather_has_clear_corners_solid_centre_and_keeps_empty_alpha(self):
        image = feather(Image.new("RGBA", (65, 65), (80, 70, 50, 255)))
        self.assertEqual(image.getpixel((0, 0))[3], 0)
        self.assertEqual(image.getpixel((32, 32))[3], 255)
        self.assertTrue(0<image.getpixel((62, 32))[3]<255)
        self.assertIsNone(feather(Image.new("RGBA", (65, 65))).getbbox())

    def test_imported_floor_art_is_tileable_and_decals_are_feathered(self):
        for key, _ in TEXTURES.values():
            with Image.open(MAPS/"bojove/textury"/(key+".webp")) as image:
                a = np.asarray(image.convert("RGB"), dtype=float)
                self.assertEqual(image.size, (1024, 1024))
                ordinary = (np.abs(np.diff(a, axis=0)).mean()+np.abs(np.diff(a, axis=1)).mean())/2
                self.assertLess(np.abs(a[0]-a[-1]).mean(), ordinary*1.5)
                self.assertLess(np.abs(a[:, 0]-a[:, -1]).mean(), ordinary*1.5)
        for key in [*[value[0] for value in DECALS.values()], "kat-wall-base-grime"]:
            with Image.open(MAPS/"bojove/assets/Katakomby"/(key+".webp")) as image:
                self.assertEqual(image.mode, "RGBA")
                self.assertEqual(image.getpixel((0, 0))[3], 0)
                self.assertGreater(image.getpixel((image.width//2, image.height//2))[3], 200)

    def test_missing_sources_leave_catalogs_unchanged(self):
        paths = [MAPS/"bojove/textury/textury.json", MAPS/"bojove/assets/assety.json", MAPS/"bojove/assets/stiny.json"]
        before = [p.read_bytes() for p in paths]
        with tempfile.TemporaryDirectory() as source, self.assertRaisesRegex(ValueError, "Chybí zdroje"):
            import_floors(Path(source))
        self.assertEqual(before, [p.read_bytes() for p in paths])


if __name__=="__main__":
    unittest.main()
