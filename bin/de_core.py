"""Expose the same Core brief used by the standalone entry."""
import runpy


def core_command(verb):
    def run(plugin_root, args):
        core = runpy.run_path(str(plugin_root / 'src/core/commitments.py'))
        return core['command'](verb, args)
    return run
