import unittest
from unittest.mock import patch

import mapa


class AtlasLabelsTest(unittest.TestCase):
    def test_draws_custom_labels_and_never_draws_hidden_labels(self):
        places = [
            {"nazev": "Město", "typ": "mesto", "x": 20, "y": 20, "popisek": {"text": "Nový text"}},
            {"nazev": "Neviditelné", "typ": "mesto", "x": 20, "y": 20,
             "popisek": {"text": "Skrytý text", "skryt": True}},
            {"nazev": "Původní", "typ": "mesto", "x": 20, "y": 20, "popisek": {"styl": "mesto", "text": ""}},
        ]
        with patch.object(mapa, "text_layer") as text_layer, patch.object(mapa, "paste"):
            mapa.draw_labels(None, {"mista": places})
        self.assertEqual([call.args[0] for call in text_layer.call_args_list], ["Nový text", "Původní", "Montelien"])
