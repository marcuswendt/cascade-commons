"""General PDF stages: pdf_page_render (one PDF page to a PNG via pdftoppm).

Split out of the launch film's sequence_book.py (21 Dec 2026) when that moved to its own project.
"""
from __future__ import annotations

import os
import subprocess


def pdf_page_render(args):
    pdf, page, dpi = args["pdf"], int(args.get("page", 1)), int(args.get("dpi", 100))
    out = args.get("out") or os.path.join("renders", "pdf-pages", "%s-p%02d-%ddpi.png" % (os.path.splitext(os.path.basename(pdf))[0], page, dpi))
    if not os.path.exists(out):
        os.makedirs(os.path.dirname(out), exist_ok=True)
        stem = out[:-4]
        subprocess.run(["/opt/homebrew/bin/pdftoppm", "-f", str(page), "-l", str(page), "-r", str(dpi), "-png", "-singlefile", pdf, stem],
                       check=True, capture_output=True)
    from PIL import Image
    with Image.open(out) as im:
        w, h = im.size
    return {"image": {"path": os.path.relpath(out), "size": [w, h], "channels": "rgb", "depth": "u8", "space": "srgb"}}


STAGES = {"pdf_page_render": pdf_page_render}
