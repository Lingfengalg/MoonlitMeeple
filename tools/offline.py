# SPDX-License-Identifier: GPL-3.0-or-later
"""Run deterministic unittest suites. Keep only nonpersonal counts in the saved report."""
from collections import Counter
from datetime import datetime, timezone
import json
from pathlib import Path
import sys
import time
import unittest

ROOT=Path(__file__).resolve().parents[1]


class Counts(unittest.TextTestResult):
    def __init__(self,*args,**kwargs):
        super().__init__(*args,**kwargs)
        self.groups=Counter()

    def addSuccess(self,test):
        super().addSuccess(test)
        self.groups[test.id().split(".")[0]]+=1


def main():
    if not __debug__:
        raise RuntimeError("Tests require assertions. Do not pass -O.")
    started=time.monotonic()
    suite=unittest.defaultTestLoader.discover(str(ROOT/"tests"),pattern="test_*.py")
    result=unittest.TextTestRunner(resultclass=Counts,verbosity=1).run(suite)
    detail={"version":(ROOT/"VERSION").read_text().strip(),
            "timestamp":datetime.now(timezone.utc).isoformat(),
            "python":".".join(map(str,sys.version_info[:3])),
            "count":result.testsRun,"passedBySuite":dict(sorted(result.groups.items())),
            "errors":len(result.errors),"failed":len(result.failures),"skipped":len(result.skipped),
            "seconds":round(time.monotonic()-started,2),
            "pass":result.wasSuccessful() and result.testsRun>0 and not result.skipped}
    if detail["pass"] and sum(detail["passedBySuite"].values())!=result.testsRun:
        raise RuntimeError("Some tests did not report success")
    out=ROOT/"proof"
    out.mkdir(exist_ok=True)
    (out/"offline-test.json").write_text(json.dumps(detail,indent=2)+"\n",encoding="utf8")
    if not detail["pass"]:
        raise SystemExit(1)


if __name__=="__main__":
    main()
