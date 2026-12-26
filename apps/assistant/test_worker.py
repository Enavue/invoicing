import base64
import io
import os
import unittest
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from worker import extract, insights, handoff


class Assistant(unittest.TestCase):
    def test_anomaly(self):
        rows = [[str(i), 10000+i, 0, 0] for i in range(30)]
        rows.append(["late", 500000, 500000, 60])
        self.assertIn("late", insights(rows)["review"])
        self.assertEqual(insights(rows[:5])["review"], [])

    def test_photo(self):
        im = Image.new("RGB", (900, 300), "white")
        ImageDraw.Draw(im).text((45, 70), "Total USD 125.00", fill="black",
                                font=ImageFont.truetype("arial.ttf", 54))
        stream = io.BytesIO()
        im.save(stream, format="PNG")
        result = extract(base64.b64encode(stream.getvalue()))
        self.assertEqual(result["mode"], "Local OCR")
        self.assertEqual(result["amount"], "125.00", result)
        self.assertEqual(result["currency"], "USD")

    def test_invalid(self):
        with self.assertRaises(ValueError):
            extract("!")

    @unittest.skipUnless(os.getenv("ENAVUE_N8N_TEST"), "local n8n required")
    def test_workflow(self):
        self.assertEqual(handoff(dict(number="TEST-1", currency="USD", due="2026-01-01",
                                      balance=200, eventId="synthetic")), {"accepted": True})


if __name__ == "__main__":
    unittest.main()
