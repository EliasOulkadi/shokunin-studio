import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


class TestReportMCP(unittest.TestCase):
    def test_stdio_protocol_and_private_fields(self):
        requests = [
            ("initialize", {"protocolVersion": "2025-06-18"}),
            ("notifications/initialized", {}),
            ("tools/list", {}),
            ("tools/call", {"name": "studio_review"}),
            ("tools/call", {"name": "studio_review", "arguments": {"finding_id": "SEC-001"}}),
            ("tools/call", {"name": "studio_review", "arguments": {"path": "another.json"}}),
        ]
        lines = []
        for i, (method, params) in enumerate(requests):
            item = {"jsonrpc": "2.0", "method": method, "params": params}
            if i != 1:
                item["id"] = i
            lines.append(json.dumps(item))
        with tempfile.TemporaryDirectory() as tmp:
            export = Path(tmp) / "snapshot.json"
            export.write_text(json.dumps({"findings": [{"id": "SEC-001", "fix": "Expected fix",
                                                         "note": "Private text", "owner": "Internal owner"}]}))
            script = Path(__file__).resolve().parents[1] / "report_mcp.py"
            output = subprocess.run([sys.executable, str(script), str(export)], input="\n".join(lines),
                                    text=True, capture_output=True, check=True, timeout=5).stdout
        results = [json.loads(row)["result"] for row in output.splitlines()]
        self.assertEqual(len(results), 5)
        self.assertEqual(results[0]["protocolVersion"], "2025-06-18")
        self.assertTrue(results[1]["tools"][0]["annotations"]["readOnlyHint"])
        self.assertEqual(json.loads(results[2]["content"][0]["text"])["total"], 1)
        self.assertIn("Expected fix", results[3]["content"][0]["text"])
        self.assertTrue(results[4]["isError"])
        self.assertNotIn("Internal owner", output)
        self.assertNotIn("Private text", output)

