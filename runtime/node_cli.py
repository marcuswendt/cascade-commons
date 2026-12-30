#!/usr/bin/env python3
"""Stage dispatcher (same contract as field-rocks).

    python3 runtime/node_cli.py --stage <name> --args -

Everything it can do lives in `stages.py`; paths resolve against the project root.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import traceback
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "runtime"))

from stages import STAGES  # noqa: E402


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--stage", required=True)
    ap.add_argument("--args", default="-")
    ns = ap.parse_args()

    stage = STAGES.get(ns.stage)
    if stage is None:
        print(json.dumps({"error": f"unknown stage: {ns.stage}", "known": sorted(STAGES)}))
        return 2

    os.chdir(ROOT)
    try:
        payload = json.load(sys.stdin) if ns.args == "-" else json.loads(ns.args)
        result = stage(payload)
    except Exception as error:
        print(json.dumps({"error": f"{type(error).__name__}: {error}",
                          "trace": traceback.format_exc(limit=4)}))
        return 1
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
