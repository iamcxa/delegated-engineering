"""Distribute the existing scripts/test_*.py discovery across CI runners."""
import argparse
import unittest
from pathlib import Path
from typing import Iterator, Protocol, cast


class ShardArgs(Protocol):
    shard: int
    total: int


def cases(suite: unittest.TestSuite) -> Iterator[unittest.TestCase]:
    for item in suite:
        if isinstance(item, unittest.TestSuite):
            yield from cases(item)
        else:
            yield item


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("shard", type=int)
    parser.add_argument("total", type=int)
    args = cast(ShardArgs, parser.parse_args())
    if not 1 <= args.shard <= args.total:
        parser.error("shard must be between 1 and total")

    discovered = unittest.defaultTestLoader.discover(str(Path(__file__).resolve().parent), "test_*.py")
    tests = list(cases(discovered))
    shard = unittest.TestSuite(tests[args.shard - 1 :: args.total])
    return int(not unittest.TextTestRunner(verbosity=2).run(shard).wasSuccessful())


if __name__ == "__main__":
    raise SystemExit(main())
