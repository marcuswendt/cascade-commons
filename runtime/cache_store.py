"""Beside-the-graph cache store (26 Nov 2026). One layout for every node that keeps an expensive result.

    <graph>.cache/<node-id>/<key>/manifest.json   what the entry is: input file and full-content hash, engine, settings, size, date, cost, parent keys
    <graph>.cache/<node-id>/<key>/<files>         the result itself (master.npy) and anything derived from it (derived/)

`cascade cache ls|clear <graph> [node]` reads this layout (it only needs the manifests), so the format is the contract:
  {format: 'cascade.cache', version: 1, node, key, kind, input: {ref, kind, hash, bytes, size}, engine, settings, size: [w, h],
   created, bytes, cost: {paid, engine, seconds}, parents: [{node, key, path}], files: [...], protected, previous?, imported_from?}
An entry whose cost.paid is true is `protected`: nothing here ever evicts or clears it unless the caller says force. Modes:
  auto       read the entry when there is one, compute and store when there is not
  read-only  never compute; a missing entry is an error
  rebuild    compute again and replace the entry (a paid entry's old result is kept beside it as master.<stamp>.prev.npy)
Without a graph file (Studio, a stage run by hand) the store falls back to .cascade-cache/cache/<node-id>/.
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import time

import numpy as np

FORMAT = 'cascade.cache'
VERSION = 1
MODES = ('auto', 'read-only', 'rebuild')
_HASHES: dict = {}


def safe(name):
    return ''.join(c if c.isalnum() or c in '_-' else '_' for c in str(name)) or 'node'


def node_dir(args, node_id=None, base=None):
    """The folder holding every entry of one node: <graph>.cache/<node>/ (graph_file), else .cascade-cache/cache/<node>/."""
    node = safe(node_id or args.get('node_id') or 'node')
    gf = args.get('graph_file')
    if gf:
        root = gf + '.cache'
    else:
        root = os.path.join(base or os.getcwd(), '.cascade-cache', 'cache')
    d = os.path.join(root, node)
    os.makedirs(d, exist_ok=True)
    return d


def mode_of(args):
    m = str(args.get('cache_mode') or 'auto').strip().lower()
    if m not in MODES:
        raise ValueError(f'cache mode {m!r}: use one of {", ".join(MODES)}')
    return m


def file_hash(path):
    """Full-content sha256 of a file, memoised per (path, size, mtime)."""
    st = os.stat(path)
    k = (path, st.st_size, st.st_mtime_ns)
    if k not in _HASHES:
        h = hashlib.sha256()
        with open(path, 'rb') as f:
            while True:
                b = f.read(8 << 20)
                if not b:
                    break
                h.update(b)
        _HASHES[k] = h.hexdigest()
    return _HASHES[k]


def array_hash(a):
    """Full-content sha256 of an array (shape, dtype and every value), read in slabs so a memmap never loads whole."""
    h = hashlib.sha256(f'{a.shape}:{a.dtype}'.encode())
    step = max(1, (16 << 20) // max(1, int(np.prod(a.shape[1:])) * a.dtype.itemsize)) if a.ndim > 1 else len(a)
    for r in range(0, a.shape[0], step):
        h.update(np.ascontiguousarray(a[r:r + step]).tobytes())
    return h.hexdigest()


def parent_of(path):
    """The cache entry a file lives in, if it does: {node, key, path}, so layered caches trace back."""
    d = os.path.dirname(os.path.abspath(path))
    for _ in range(3):
        m = os.path.join(d, 'manifest.json')
        if os.path.exists(m):
            try:
                j = json.load(open(m))
                if j.get('format') == FORMAT:
                    return {'node': j.get('node'), 'key': j.get('key'), 'path': d}
            except Exception:
                pass
            return None
        d = os.path.dirname(d)
    return None


def make_key(*parts):
    h = hashlib.sha256()
    for p in parts:
        h.update(json.dumps(p, sort_keys=True, default=str).encode())
        h.update(b'\0')
    return h.hexdigest()[:16]


def entry_dir(nd, key):
    return os.path.join(nd, key)


def read_manifest(d):
    try:
        with open(os.path.join(d, 'manifest.json')) as f:
            return json.load(f)
    except Exception:
        return None


def dir_bytes(d):
    return sum(os.path.getsize(os.path.join(r, f)) for r, _, fs in os.walk(d) for f in fs)


def status(d, key, mode):
    """The cache line a node shows: cached yes/no, where, how big, when, what it cost."""
    m = read_manifest(d) if d and os.path.isdir(d) else None
    if not m:
        return {'cached': False, 'key': key, 'mode': mode, 'path': d, 'bytes': 0, 'created': None, 'cost': None}
    return {'cached': True, 'key': key, 'mode': mode, 'path': d, 'bytes': dir_bytes(d), 'created': m.get('created'), 'cost': m.get('cost'),
            'engine': m.get('engine'), 'size': m.get('size'), 'protected': bool(m.get('protected')), 'parents': m.get('parents') or []}


def describe(st):
    if not st['cached']:
        return f"cache: no entry ({st['mode']}), would be {st['path']}"
    c = st.get('cost') or {}
    paid = f", paid {c.get('engine')} {c.get('seconds', 0):.0f}s" if c.get('paid') else ''
    return f"cache: yes ({st['mode']}), {st['bytes'] / 1e6:.0f} MB, {st['created']}{paid}, {st['path']}"


def write_manifest(d, **fields):
    m = {'format': FORMAT, 'version': VERSION, **fields}
    tmp = os.path.join(d, f'manifest.json.{os.getpid()}.part')
    with open(tmp, 'w') as f:
        json.dump(m, f, indent=1, default=str)
    os.replace(tmp, os.path.join(d, 'manifest.json'))
    return m


def now():
    return time.strftime('%Y-%m-%dT%H:%M:%S%z')


def retire(d, name):
    """Rebuild of a paid entry: keep the old result beside the new one instead of overwriting money."""
    p = os.path.join(d, name)
    if os.path.exists(p):
        stem, ext = os.path.splitext(name)
        os.replace(p, os.path.join(d, f"{stem}.{time.strftime('%Y%m%d-%H%M%S')}.prev{ext}"))


def clear(nd, key=None, force=False):
    """Remove entries under a node folder (all, or one key). Protected (paid) entries stay unless force. Returns (removed, kept)."""
    removed, kept = [], []
    if not os.path.isdir(nd):
        return removed, kept
    for k in sorted(os.listdir(nd)):
        d = os.path.join(nd, k)
        if not os.path.isdir(d) or (key and k != key):
            continue
        m = read_manifest(d) or {}
        if m.get('protected') and not force:
            kept.append(k)
            continue
        shutil.rmtree(d)
        removed.append(k)
    return removed, kept
