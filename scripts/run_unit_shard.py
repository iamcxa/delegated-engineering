"""Distribute the existing scripts/test_*.py discovery across CI runners."""
import argparse
import unittest
from pathlib import Path
from typing import Iterator, Protocol, cast


# To refresh from a green main CI run, record the 20 slowest test durations and the mean of the rest, in milliseconds.
SLOW_TEST_MS = {
    "test_de_design.RealChromeTests.test_real_chrome_gives_the_phone_width_and_reports_the_error": 26958,
    "test_de_flow.FlowRebuild.test_the_shipped_pages_are_rebuilt_by_commands_alone": 17944,
    "test_auto_seats.AutoSeatsTest.test_all_dispatch_and_council_seats_use_auto": 17161,
    "test_de_code.CodeChecks.test_counts_honoured_ignore_marks": 11372,
    "test_flow_publication.Publication.test_kill_and_retry": 10532,
    "test_de_code.CodeChecks.test_jscpd_settings_cannot_change_reporting_or_exit": 10490,
    "test_de.DeCli.test_codex_list_failures_exit_two": 10388,
    "test_de_flow.FlowShow.test_odd_scalars_are_refused": 10378,
    "test_de_design.DesignLookTests.test_pictures_that_do_not_come_together_are_taken_one_after_the_other": 9342,
    "test_de_browser.BrowserTests.test_signals_stop_wrapped_and_direct_clients": 9028,
    "test_de_browser.BrowserTests.test_run_preserves_status_when_an_adopted_child_exits": 6589,
    "test_de_flow.FlowLinks.test_refused_io_and_calls_write_nothing": 6385,
    "test_de_fleet_progress.FleetProgress.test_a_question_whose_line_cannot_be_used_is_named_until_the_record_settles_it": 6328,
    "test_de_code.CodeChecks.test_walk_rule_enabled_at_head_refuses_only_new_faults": 6247,
    "test_de_code.CodeChecks.test_vulture_uses_root_options_with_fixed_paths_and_report": 6218,
    "test_de_close.CloseTests.test_refusals_precede_effects": 6199,
    "test_de_code.CodeChecks.test_edits_to_existing_copies_pass": 5937,
    "test_de_flow.FlowWrite.test_refusals_write_nothing": 5850,
    "test_de_code.CodeChecks.test_copy_growth_counts_lines_per_file_including_moved_copies": 5736,
    "test_de_flow.FlowRebuild.test_odd_texts_are_read_back_as_given": 5371,
}
DEFAULT_TEST_MS = 430


class ShardArgs(Protocol):
    shard: int
    total: int


def cases(suite: unittest.TestSuite) -> Iterator[unittest.TestCase]:
    for item in suite:
        if isinstance(item, unittest.TestSuite):
            yield from cases(item)
        else:
            yield item


def split_tests(tests: list[unittest.TestCase], total: int) -> list[list[unittest.TestCase]]:
    shards: list[list[unittest.TestCase]] = [[] for _ in range(total)]
    loads = [0] * total

    def order(test: unittest.TestCase) -> tuple[int, str]:
        name = test.id()
        return -SLOW_TEST_MS.get(name, DEFAULT_TEST_MS), name

    for test in sorted(tests, key=order):
        index = min(range(total), key=loads.__getitem__)
        shards[index].append(test)
        loads[index] += SLOW_TEST_MS.get(test.id(), DEFAULT_TEST_MS)
    return shards


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("shard", type=int)
    parser.add_argument("total", type=int)
    args = cast(ShardArgs, parser.parse_args())
    if not 1 <= args.shard <= args.total:
        parser.error("shard must be between 1 and total")

    discovered = unittest.defaultTestLoader.discover(str(Path(__file__).resolve().parent), "test_*.py")
    shards = split_tests(list(cases(discovered)), args.total)
    shard = unittest.TestSuite(shards[args.shard - 1])
    return int(not unittest.TextTestRunner(verbosity=2).run(shard).wasSuccessful())


if __name__ == "__main__":
    raise SystemExit(main())
