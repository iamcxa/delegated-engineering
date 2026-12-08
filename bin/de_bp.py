import os
import shutil
import signal
import sys

INSTALL = "curl -fsSL https://raw.githubusercontent.com/iamcxa/delegated-engineering/main/product-map/install.sh | bash"


def run_blueprint(plugin_root, args):
    program = shutil.which("blueprint")
    if program is None:
        print(f"de bp runs the blueprint command, which is not on PATH. Install it: {INSTALL}", file=sys.stderr)
        return 1
    sys.stdout.flush()
    signal.signal(signal.SIGPIPE, signal.SIG_DFL)
    os.execv(program, [program, *args])
