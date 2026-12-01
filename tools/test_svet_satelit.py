import unittest

import numpy as np

from svet_satelit import draw_water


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
