"""Tier policy regression tests: tool tiers, plan limits, payloads and parity."""

from __future__ import annotations

import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fileora.plans import (  # noqa: E402
    TIER_LIMITS,
    TOOL_TIER_REQUIREMENTS,
    has_feature_access,
    is_high_tool,
    plan_payload,
    required_tier_for_tool,
)


class TierPolicyTests(unittest.TestCase):
    def test_unknown_tool_id_fails_closed(self):
        self.assertEqual(required_tier_for_tool("no-such-tool"), "PRO_10")
        self.assertEqual(required_tier_for_tool(""), "PRO_10")
        self.assertEqual(required_tier_for_tool(None), "PRO_10")

    def test_tool_tier_map_matches_frontend_catalog(self):
        text = (ROOT / "web" / "lib" / "plans" / "ui.ts").read_text(encoding="utf-8")
        frontend_ids = set()
        for match in re.finditer(r"new Set\(\[([^\]]*)\]\)", text):
            frontend_ids.update(re.findall(r'"([a-z0-9-]+)"', match.group(1)))
        self.assertEqual(set(TOOL_TIER_REQUIREMENTS), frontend_ids)

    def test_tier_limit_values(self):
        expected = {
            "FREE": {"dailyTasks": 3, "serverPriority": 0, "serverDelayMs": 2500, "downloadKbps": 96, "highToolsPerDay": 1},
            "STARTER_3": {"dailyTasks": 20, "serverPriority": 1, "serverDelayMs": 0, "downloadKbps": 1024, "highToolsPerDay": 20},
            "PLUS_5": {"dailyTasks": None, "serverPriority": 2, "serverDelayMs": 0, "downloadKbps": 4096, "highToolsPerDay": None},
            "PRO_10": {"dailyTasks": None, "serverPriority": 3, "serverDelayMs": 0, "downloadKbps": None, "highToolsPerDay": None},
        }
        for tier, limits in expected.items():
            for key, value in limits.items():
                self.assertEqual(TIER_LIMITS[tier][key], value, (tier, key))

    def test_plan_payload_exposes_server_policy_fields(self):
        free = plan_payload(None, effective="FREE")
        for key in (
            "serverPriority",
            "serverDelayMs",
            "downloadKbps",
            "queueLabel",
            "highToolsPerDay",
            "highToolsUsedToday",
            "highToolsRemaining",
        ):
            self.assertIn(key, free)
        self.assertEqual(free["serverPriority"], 0)
        self.assertEqual(free["serverDelayMs"], 2500)
        self.assertEqual(free["downloadKbps"], 96)
        self.assertEqual(free["queueLabel"], "standard")
        self.assertEqual(free["highToolsPerDay"], 1)
        self.assertEqual(free["highToolsRemaining"], 1)

        pro = plan_payload(None, effective="PRO_10")
        self.assertIsNone(pro["downloadKbps"])
        self.assertEqual(pro["serverPriority"], 3)
        self.assertEqual(pro["serverDelayMs"], 0)
        self.assertEqual(pro["queueLabel"], "pro-priority")
        self.assertIsNone(pro["highToolsPerDay"])

    def test_high_tool_classification(self):
        self.assertTrue(is_high_tool("bank-to-excel"))
        self.assertTrue(is_high_tool("protect-pdf"))
        self.assertTrue(is_high_tool("ocr-pdf"))
        self.assertFalse(is_high_tool("merge-pdf"))
        self.assertFalse(is_high_tool("compress-pdf"))

    def test_feature_access_ranking(self):
        self.assertTrue(has_feature_access("STARTER_3", "STARTER_3"))
        self.assertFalse(has_feature_access("STARTER_3", "PLUS_5"))
        self.assertTrue(has_feature_access("PLUS_5", "PLUS_5"))
        self.assertFalse(has_feature_access("PLUS_5", "PRO_10"))
        self.assertTrue(has_feature_access("PRO_10", "PRO_10"))


if __name__ == "__main__":
    unittest.main()
