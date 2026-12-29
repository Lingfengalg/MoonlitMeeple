# SPDX-License-Identifier: GPL-3.0-or-later
"""Run the contributor checks locally. No downloads, network service or browser."""
from pathlib import Path
import shutil
import subprocess
import sys


ROOT = Path(__file__).resolve().parents[1]


def main():
    if not __debug__:
        raise SystemExit("Checks require assertions. Do not use Python -O.")
    node = shutil.which("node")
    if node is None:
        raise SystemExit("Node.js is required for module syntax checks. See CONTRIBUTING.md.")
    for args in (
        ["-I", "tests/bundle.py"],
        ["-m", "tools.check_game", "all"],
        ["-m", "tools.offline"],
        ["-m", "tools.regression"],
    ):
        print("Checking", " ".join(args), flush=True)
        subprocess.run([sys.executable, "-B", "-E", "-s", "-X", "utf8", *args],
                       cwd=ROOT, check=True)
    modules = sorted([*(ROOT/"web").glob("*.js"), *(ROOT/"tests").glob("*.mjs")])
    for path in modules:
        try:
            subprocess.run([node, "--input-type=module", "--check"], input=path.read_bytes(),
                           cwd=ROOT, check=True, timeout=20)
        except subprocess.CalledProcessError:
            raise SystemExit("Module syntax error in " + path.name) from None
    for name in ("clip-cache", "mobile-effects", "portrait-variants"):
        subprocess.run([node, "tests/" + name + ".mjs"], cwd=ROOT, check=True, timeout=30)
    print("Passed offline checks,",len(modules),"JavaScript syntax checks and 3 media checks.")


if __name__ == "__main__":
    main()
