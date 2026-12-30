import re
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


class ToolImageTests(unittest.TestCase):
    def test_every_tool_has_header_and_card_images(self):
        source = (ROOT / "web/lib/tools.ts").read_text(encoding="utf-8")
        start = source.index("export const TOOLS")
        end = source.index("export const ALL_TOOLS")
        ids = set(re.findall(r'\bid:\s*"([^"]+)"', source[start:end]))
        self.assertGreaterEqual(len(ids), 70)
        missing = []
        for tool_id in ids:
            for relative in (
                "web/public/images/tools/{}.svg",
                "fileora/static/studio_app/images/tools/{}.svg",
                "fileora/static/assets/tools/{}.svg",
            ):
                if not (ROOT / relative.format(tool_id)).is_file():
                    missing.append(tool_id)
        self.assertEqual(missing, [])

    def test_header_preview_loads_eagerly_with_fallback(self):
        source = (ROOT / "web/components/layout/AllToolsDropdown.tsx").read_text(encoding="utf-8")
        self.assertIn('loading="eager"', source)
        self.assertIn("/images/tools/merge-pdf.svg", source)