"""Cross-month encoding boundaries."""
import base64
import gzip
import json
import re
import unittest

from schedule_platform.offline import _reader_blocks
from schedule_platform.offline_delta import changes


class DeltaTests(unittest.TestCase):
    def test_object_and_array_changes(self):
        self.assertEqual(changes([1], [1, 2]), [4, [2]])
        self.assertEqual(changes([None, False], [None, 0]), [2, 2, {1: [0, 0]}])
        self.assertEqual(changes({"a": None}, {"b": None}), [1, {"b": [0, None]}, ["a"]])
        self.assertEqual(changes({"a": 1, "b": 2}, {"b": 2, "a": 1}), [1, {}, [], ["b", "a"]])
        rows = [{"id": str(i)} for i in range(16)]
        self.assertEqual(changes(rows, rows[::-1]), [3, [str(i) for i in reversed(range(16))], {}])
        self.assertEqual(changes(rows, rows[:-1]+[rows[0]])[0], 2)

    def test_project_and_chain_boundaries(self):
        value = {"data": [f"activity-{i}" for i in range(100)]}
        keys = [f"project-P-1-{2024+i//12}-{1+i%12:02}-3" for i in range(25)]
        keys += ["project-P2-2026-01-2", "time-path-P2-2026-01-2"]
        for i, block in enumerate(_reader_blocks((k, value) for k in keys)):
            data = re.search(r'">([^<]+)', block)[1]
            record = json.loads(gzip.decompress(base64.b64decode(data)))
            if 0 < i < 24:
                self.assertEqual(record, {"$base": keys[i-1], "patch": None})
            else:
                self.assertEqual(record, value)
