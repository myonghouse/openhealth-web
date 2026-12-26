"""Offline OHAI v1 adapter. No model, network requests or persistent state."""
from hashlib import sha256
import json
import math
import re
import struct

_PROTOCOL = "openhealth.dicom.ai/1"
_FIELDS = {"protocol", "type", "reference", "dims", "spacing", "kind", "start", "end", "position"}
_MAX_REQUEST = 8 + 16384 + (64 << 20) + 32


def _check(valid):
    if not valid:
        raise ValueError("Invalid OHAI packet")


def _number(value):
    return type(value) in (int, float) and math.isfinite(value)


def _voxel(position, dims):
    return isinstance(position, list) and len(position) == 3 and all(
        type(v) is int and 0 <= v < n for v, n in zip(position, dims)
    )


def _layout(plan):
    _check(isinstance(plan, dict) and plan.keys() == _FIELDS)
    _check(plan["protocol"] == _PROTOCOL and plan["type"] == "request")
    _check(plan["kind"] in ("lung", "liver", "nodule"))
    _check(isinstance(plan["reference"], str) and re.fullmatch(r"[a-f0-9]{64}", plan["reference"]))
    dims, spacing = plan["dims"], plan["spacing"]
    _check(isinstance(dims, list) and len(dims) == 3 and all(type(n) is int and n > 0 for n in dims))
    _check(math.prod(dims) <= 64 << 20 and _voxel(plan["position"], dims))
    _check(isinstance(spacing, list) and len(spacing) == 3 and all(_number(n) and n > 0 for n in spacing))
    first, last = plan["start"], plan["end"]
    _check(type(first) is int and type(last) is int and 0 <= first <= last < dims[2])
    count = dims[0] * dims[1] * (last - first + 1)
    _check(count <= 16 << 20)
    return count


def read_request(stream):
    """Read a binary file object. Return the plan and a little-endian float32 HU memoryview."""
    data = stream.read(_MAX_REQUEST + 1)
    _check(40 <= len(data) <= _MAX_REQUEST)
    magic, size = struct.unpack_from("<4sI", data)
    _check(magic == b"OHAI" and size <= 16384 and 8 + size <= len(data) - 32)
    body = memoryview(data)[:-32]
    _check(sha256(body).digest() == data[-32:])
    plan = json.loads(data[8:8 + size].decode("utf-8"))
    pixels = body[8 + size:]
    _check(len(pixels) == _layout(plan) * 4)
    _check(all(math.isfinite(x) for x, in struct.iter_unpack("<f", pixels)))
    return plan, pixels


def encode_result(plan, mask, candidates=()):
    """Encode one byte per selected voxel. Candidate coordinates use absolute series indices."""
    count = _layout(plan)
    _check(isinstance(mask, (bytes, bytearray)) and len(mask) == count)
    _check(max(mask) <= 1 and len(candidates) <= 20 and (not candidates or plan["kind"] == "nodule"))
    w, h, _ = plan["dims"]
    for hit in candidates:
        _check(isinstance(hit, dict) and hit.keys() == {"position", "diameter", "score"})
        _check(_voxel(hit["position"], plan["dims"]))
        x, y, z = hit["position"]
        _check(plan["start"] <= z <= plan["end"] and mask[((z - plan["start"]) * h + y) * w + x])
        _check(_number(hit["score"]) and _number(hit["diameter"]) and 0 < hit["diameter"] <= 500)
    header = json.dumps(dict(plan, type="result", candidates=candidates),
                        separators=(",", ":"), allow_nan=False).encode("utf-8")
    _check(len(header) <= 16384)
    bits = bytearray((count + 7) // 8)
    for i, value in enumerate(mask):
        if value:
            bits[i >> 3] |= 1 << (i & 7)
    body = struct.pack("<4sI", b"OHAI", len(header)) + header + bits
    return body + sha256(body).digest()
