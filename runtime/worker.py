#!/usr/bin/env python3
"""Warm stage worker (`exec.stages.worker`): the same stages as node_cli.py, in one long-lived process.

A one-shot `node_cli.py --stage` start costs about 106 ms of interpreter and imports, and 350 ms more for stages that
import scipy or OpenCV. Here the process stays up for the run, so each module is imported once, at its first stage.

Protocol (newline-delimited JSON, see Cascade's server/src/pythonWorker.ts):
  in:  {"id": n, "stage": "<name>", "args": {...}, "cascade": {...}}
  out: {"id": n, "ok": true, "result": ...}  or  {"id": n, "ok": false, "error": "..."}
SIGINT cancels the stage in flight: the answer is {"id": n, "ok": false, "cancelled": true} and the worker stays warm.
Anything a stage prints goes to stderr, so stdout carries the protocol only.
"""
from __future__ import annotations

import json
import os
import sys
import traceback
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "runtime"))
os.chdir(ROOT)

from stages import STAGES  # noqa: E402


def main() -> int:
    out = os.fdopen(os.dup(1), "w", buffering=1)
    os.dup2(2, 1)           # a stray print or a child process writing to fd 1 lands on stderr
    sys.stdout = sys.stderr
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        rid = None
        try:
            req = json.loads(line)
            rid = req.get("id")
            stage = STAGES.get(req.get("stage"))
            if stage is None:
                reply = {"id": rid, "ok": False, "error": f"unknown stage: {req.get('stage')}"}
            else:
                reply = {"id": rid, "ok": True, "result": stage(req.get("args") or {})}
        except KeyboardInterrupt:
            reply = {"id": rid, "ok": False, "cancelled": True}
        except Exception as error:
            traceback.print_exc(limit=4)
            reply = {"id": rid, "ok": False, "error": f"{type(error).__name__}: {error}"}
        try:
            out.write(json.dumps(reply) + "\n")
        except (TypeError, ValueError) as error:
            out.write(json.dumps({"id": rid, "ok": False, "error": f"result is not JSON: {error}"}) + "\n")
        out.flush()
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except KeyboardInterrupt:
        raise SystemExit(130)
