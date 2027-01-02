"""Exercise the CI shard entry point with small suites."""
import contextlib
import io
import unittest
from collections import Counter
from unittest.mock import patch

import run_unit_shard


class UnitShards(unittest.TestCase):
    def run_shard(self, names: list[str], shard: int, total: int) -> list[str]:
        executed: list[str] = []

        class RecordedTest(unittest.TestCase):
            def __init__(self, name: str) -> None:
                super().__init__()
                self.name = name

            def id(self) -> str:
                return self.name

            def runTest(self) -> None:
                executed.append(self.name)

        suite = unittest.TestSuite([unittest.TestSuite(RecordedTest(name) for name in names)])
        argv = ["run_unit_shard.py", str(shard), str(total)]
        with patch.object(unittest.defaultTestLoader, "discover", return_value=suite):
            with patch("sys.argv", argv), contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(run_unit_shard.main(), 0)
        return executed

    def test_each_discovered_test_runs_once(self) -> None:
        names = ["listed", "new", "other", "another", "last"]
        with patch.dict(run_unit_shard.SLOW_TEST_MS, {"listed": 3000, "removed": 9000}, clear=True):
            for total in (1, 3, 4, 7):
                with self.subTest(total=total):
                    executed = Counter(
                        name for shard in range(1, total + 1)
                        for name in self.run_shard(names, shard, total)
                    )
                    self.assertEqual(executed, Counter(names))

    def test_timing_separates_slow_tests_independently_of_discovery_order(self) -> None:
        names = ["a-slow", "b-fast", "c-slow", "d-fast", "e-fast"]
        weights = {"a-slow": 3000, "c-slow": 2000}
        with patch.dict(run_unit_shard.SLOW_TEST_MS, weights, clear=True):
            shards = [self.run_shard(names, shard, 2) for shard in (1, 2)]
            self.assertEqual([len(set(group) & weights.keys()) for group in shards], [1, 1])
            self.assertEqual(shards, [self.run_shard(names[::-1], shard, 2) for shard in (1, 2)])
