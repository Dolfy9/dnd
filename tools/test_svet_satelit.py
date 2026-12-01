import unittest

import numpy as np

from svet_satelit import draw_water, relief_light


class WaterTest(unittest.TestCase):
    def test_open_water_shelf_and_lakes_do_not_use_the_same_palette(self):
        distance = np.array([[2, 2, 160, 2]])
        lakes = np.array([[False, False, False, True]])
        slope = np.array([[0, 1, 0, 0]])
        noise = np.zeros_like(distance)
        shallow, cliff, deep, lake = draw_water(distance, lakes, slope, noise, noise, noise)[0]

        self.assertGreater(shallow[1], cliff[1])
        self.assertGreater(cliff[1], deep[1])
        self.assertGreater(lake[1], lake[2])
        self.assertGreater(deep[2], deep[1])

    def test_relief_uses_a_consistent_light_direction(self):
        ramp = np.tile(np.arange(40, dtype=np.float32), (40, 1))
        for direction in [ramp, ramp.T]:
            self.assertGreater(relief_light(direction)[20, 20], 0)
            self.assertLess(relief_light(-direction)[20, 20], 0)
        self.assertAlmostEqual(float(relief_light(np.zeros_like(ramp)).mean()), 0, places=4)
