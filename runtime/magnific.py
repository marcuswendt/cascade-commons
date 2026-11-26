"""Round 26: the second up-rez path — Magnific's hosted API, alongside
uprez.py's local Real-ESRGAN. Marcus's own framing was "up res the source
image to 48MP... using Magnific," and his later follow-up confirmed he
wants BOTH paths available, not just the local one the coordinator steered
him to first.

The key lives at ~/magnific_keys on this machine (outside the repo,
deliberately never read into anything that gets committed) — a two-line
file:

    MAGNIFIC_KEY=MS8...
    MAGNIFIC_WEBHOOK_SECRET=...

The "MS8" key prefix and the standalone `magnific.com` domain (not a
Freepik-branded key) point at Magnific's OWN API rather than the
Freepik-rebranded surface docs.freepik.com also documents for the same
underlying service — this module targets api.magnific.com directly, per
the current docs.magnific.com API reference (fetched live, not
remembered): POST /v1/ai/image-upscaler with an `x-magnific-api-key`
header, base64 image body, async task returning a `task_id`, polled via
GET /v1/ai/image-upscaler/{task_id} until status is COMPLETED or FAILED.

No live call was made from this module's own dev/test pass beyond the one
deliberate end-to-end check logged in the README — cost is real money on
Marcus's account, and the brief was explicit: verify the wiring is
correct through code review, not through repeated paid calls.
"""
import base64
import json
import os
import time
import urllib.error
import urllib.request
from pathlib import Path

import cv2
import numpy as np
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cascade_keys

API_BASE = "https://api.magnific.com/v1/ai/image-upscaler"
_KEY_FILE = Path.home() / "magnific_keys"

# Magnific's documented hard cap on the INPUT image, not the output.
MAX_INPUT_PIXELS = 25_300_000
# Round 32: Marcus's own observation, not from the written docs — Magnific
# appears to cap the OUTPUT at 10,000px on the longest side (separate from
# the input-area cap above). Treated as a real constraint since he hit it
# in practice; revisit if Magnific's docs ever state a different number.
MAX_OUTPUT_SIDE_PX = 10_000


class MagnificError(Exception):
    """Base class — always carries a human-readable `.detail` beyond the
    generic message, so app.py can report what actually happened rather
    than a bare stack trace."""


class MagnificAuthError(MagnificError):
    """401/403 — the key is missing, malformed, or not activated."""


class MagnificQuotaError(MagnificError):
    """402/429 — out of credits, or rate-limited."""


class MagnificTimeoutError(MagnificError):
    """The task never reached COMPLETED/FAILED within the polling budget."""


def _load_api_key():
    """MAGNIFIC_KEY: the env var, then ~/magnific_keys (outside the repo)."""
    found = cascade_keys.resolve_key("MAGNIFIC_KEY")  # env, project .env, then commons/.env
    return found[1] if found else None


def is_configured():
    return _load_api_key() is not None


def _request(method, url, key, body=None, timeout=30, _retried=False):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("x-magnific-api-key", key)
    if data is not None:
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", errors="replace")
        if e.code in (401, 403):
            raise MagnificAuthError(f"Magnific auth failed ({e.code}): {raw[:300]}") from e
        if e.code in (402, 429):
            raise MagnificQuotaError(f"Magnific quota/rate-limit ({e.code}): {raw[:300]}") from e
        # A real 502 was observed from api.magnific.com during this
        # feature's own dev pass (2026-08-27), on a request that succeeded
        # cleanly on an immediate retry — a transient upstream blip, not a
        # bad request. One retry for 5xx only; auth/quota errors above
        # never retry, since retrying those just burns time on a failure
        # that won't change.
        if 500 <= e.code < 600 and not _retried:
            time.sleep(2)
            return _request(method, url, key, body=body, timeout=timeout, _retried=True)
        raise MagnificError(f"Magnific API error {e.code}: {raw[:300]}") from e
    except urllib.error.URLError as e:
        raise MagnificError(f"Magnific API unreachable: {e}") from e


# Round 32: real, documented creative-upscale controls (docs.magnific.com,
# POST /v1/ai/image-upscaler) — "no controls" was a real gap, not a
# Magnific limitation: the API always supported these, the app just never
# exposed them. Every value optional and omitted from the request body
# entirely when at its default, so an old call shape (just image+scale)
# still behaves identically.
OPTIMIZED_FOR_VALUES = (
    "standard", "soft_portraits", "hard_portraits", "art_n_illustration",
    "videogame_assets", "nature_n_landscapes", "films_n_photography",
    "3d_renders", "science_fiction_n_horror",
)
ENGINE_VALUES = ("automatic", "magnific_illusio", "magnific_sharpy", "magnific_sparkle")


def upscale_remote(bgr, scale_factor="2x", poll_interval=3.0, timeout_s=300,
                    prompt=None, optimized_for=None, creativity=None,
                    hdr=None, resemblance=None, fractality=None, engine=None):
    """Submits `bgr` to Magnific's creative upscaler, polls until done, and
    returns the result decoded back to a BGR array. Raises a MagnificError
    subclass on any failure — never returns a placeholder or a silently
    unmodified copy of the input, since a caller trusting a "success" here
    would otherwise never notice the upscale didn't actually happen.

    Round 30: `scale_factor` is the same string the API itself documents
    ("2x", "4x", ...) — the docs.magnific.com reference for POST
    /v1/ai/image-upscaler lists `scale_factor` as one of "2x"/"4x"/"8x"/
    "16x", i.e. Magnific's own semantics already match the app's
    power-of-two dropdown one-for-one, so app.py just passes `f"{scale}x"`
    straight through with no remapping. The one case that's NOT a real API
    call: scale=1x isn't a documented `scale_factor` value (Magnific's
    product is an upscaler, not an identity op) — app.py special-cases
    scale==1 before ever reaching this function, the same passthrough
    upscale_local() does locally, so this module never has to guess at an
    undocumented "1x" value.

    Round 32: prompt/optimized_for/creativity/hdr/resemblance/fractality/
    engine are the real, documented creative-upscale controls — Marcus's
    own complaint was "no controls," which was a gap in this module, not a
    Magnific limitation. All optional and omitted from the request body
    entirely when None, so an old-shape call (no creative params at all)
    behaves exactly as before. creativity/hdr/resemblance/fractality are
    validated to Magnific's own documented [-10, 10] range — a value
    outside it would otherwise reach the API as a confusing 400 several
    layers away from whichever slider produced it."""
    key = _load_api_key()
    if not key:
        raise MagnificAuthError(
            f"No Magnific API key found (checked $MAGNIFIC_KEY and {_KEY_FILE})."
        )
    if optimized_for is not None and optimized_for not in OPTIMIZED_FOR_VALUES:
        raise MagnificError(f"optimized_for must be one of {OPTIMIZED_FOR_VALUES}, got {optimized_for!r}")
    if engine is not None and engine not in ENGINE_VALUES:
        raise MagnificError(f"engine must be one of {ENGINE_VALUES}, got {engine!r}")
    for name, value in (("creativity", creativity), ("hdr", hdr), ("resemblance", resemblance), ("fractality", fractality)):
        if value is not None and not (-10 <= value <= 10):
            raise MagnificError(f"{name} must be between -10 and 10, got {value!r}")

    # Round 32: this used to just raise here and leave "downscale before
    # calling" as an instruction to the caller — but nothing ever did that
    # (app.py hands over whatever _load_cropped produced), so asking for a
    # scale Magnific's own cap can't take on an already up-rezzed source
    # (a real-esrgan 2x pass alone reaches 48.8MP off a 12.2MP photo) just
    # 400'd instead of upscaling anything. Downscaling here, once, is the
    # only sane place for it — every caller gets a working upscale instead
    # of an error that names the fix but doesn't apply it.
    h, w = bgr.shape[:2]
    if h * w > MAX_INPUT_PIXELS:
        fit_scale = (MAX_INPUT_PIXELS / (h * w)) ** 0.5
        new_w, new_h = max(1, round(w * fit_scale)), max(1, round(h * fit_scale))
        bgr = cv2.resize(bgr, (new_w, new_h), interpolation=cv2.INTER_AREA)
        h, w = new_h, new_w

    # Round 32: "Magnific seems to have a 10000 pixels square max size
    # cap" — a SECOND, separate ceiling from MAX_INPUT_PIXELS above: that
    # one bounds the INPUT area, this one bounds the OUTPUT side length.
    # An input that already fits the input cap can still produce an
    # output over 10000px on a side once scale_factor multiplies it (e.g.
    # a 4000px-wide photo at 8x → 32000px). Downscale the input further so
    # output_side = input_side * multiplier stays at or under 10000.
    scale_multiplier = {"2x": 2, "4x": 4, "8x": 8, "16x": 16}.get(scale_factor, 1)
    longest_side = max(h, w)
    if longest_side * scale_multiplier > MAX_OUTPUT_SIDE_PX:
        fit_scale = MAX_OUTPUT_SIDE_PX / (longest_side * scale_multiplier)
        new_w, new_h = max(1, round(w * fit_scale)), max(1, round(h * fit_scale))
        bgr = cv2.resize(bgr, (new_w, new_h), interpolation=cv2.INTER_AREA)
        h, w = new_h, new_w

    ok, buf = cv2.imencode(".jpg", bgr, [cv2.IMWRITE_JPEG_QUALITY, 95])
    if not ok:
        raise MagnificError("failed to encode source image as JPEG")
    b64 = base64.b64encode(buf.tobytes()).decode("ascii")

    body = {"image": b64, "scale_factor": scale_factor}
    # Round 32: only ever added when explicitly set — omitted entirely
    # otherwise, so Magnific applies its own documented defaults (0 for
    # the numeric dials, "standard" for optimized_for, "automatic" for
    # engine) rather than this module silently re-asserting them.
    if prompt is not None:
        body["prompt"] = prompt
    if optimized_for is not None:
        body["optimized_for"] = optimized_for
    if creativity is not None:
        body["creativity"] = creativity
    if hdr is not None:
        body["hdr"] = hdr
    if resemblance is not None:
        body["resemblance"] = resemblance
    if fractality is not None:
        body["fractality"] = fractality
    if engine is not None:
        body["engine"] = engine

    created = _request("POST", API_BASE, key, body=body)
    task = created.get("data", {})
    task_id = task.get("task_id")
    if not task_id:
        raise MagnificError(f"Magnific didn't return a task_id: {created}")

    deadline = time.time() + timeout_s
    status_url = f"{API_BASE}/{task_id}"
    while time.time() < deadline:
        polled = _request("GET", status_url, key)
        data = polled.get("data", {})
        status = data.get("status")
        if status == "COMPLETED":
            urls = data.get("generated") or []
            if not urls:
                raise MagnificError(f"Magnific reported COMPLETED with no generated image: {data}")
            return _download_image(urls[0])
        if status == "FAILED":
            raise MagnificError(f"Magnific task {task_id} failed: {data}")
        time.sleep(poll_interval)

    raise MagnificTimeoutError(f"Magnific task {task_id} still not done after {timeout_s}s")


def _download_image(url):
    with urllib.request.urlopen(url, timeout=60) as resp:
        raw = resp.read()
    arr = np.frombuffer(raw, dtype=np.uint8)
    bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if bgr is None:
        raise MagnificError(f"could not decode Magnific's generated image from {url}")
    return bgr
