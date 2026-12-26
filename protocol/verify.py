# SPDX-License-Identifier: AGPL-3.0-only
"""Offline v2 interop check. Requires Python 3.10+ and cryptography."""
import base64
import hashlib
import json
from pathlib import Path
import re

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

SCOPE = "emberbyte-main-v1"
FIELDS = {"post": ("topic", "title", "body"), "reply": ("target", "body"),
          "like": ("target",), "unlike": ("target",)}
# ECMAScript trim characters, including U+FEFF.
SPACE = ("\u0009\u000a\u000b\u000c\u000d\u0020\u00a0\u1680"
         "\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009"
         "\u200a\u2028\u2029\u202f\u205f\u3000\ufeff")


def check(ok):
    if not ok:
        raise ValueError("Invalid record")


def decode(value, size):
    check(isinstance(value, str) and len(value) == (size * 8 + 5) // 6)
    raw = base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))
    check(len(raw) == size and base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii") == value)
    return raw


def text(value, limit, body=False):
    check(isinstance(value, str) and 0 < len(value.encode("utf-16-le")) <= 2 * limit)
    check(value == value.strip(SPACE))
    check(not re.search(r"[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]", value))
    check(body or not re.search(r"[\n\t]", value))


def verified_bytes(event, now_ms):
    """Return the actual signed bytes or raise. No keys or network access needed."""
    kind = event["kind"]
    extra = FIELDS[kind]
    check(set(event) == {"version", "author", "alias", "created", "id", "signature", "kind", *extra})
    check(event["version"] == 2)
    author, alias, created = event["author"], event["alias"], event["created"]
    check(type(created) is int and 1 <= created <= min(2**53 - 1, now_ms + 300000))
    text(alias, 28)
    if kind == "post":
        check(event["topic"] in ("general", "community", "tech", "help", "ideas"))
        text(event["title"], 120)
        text(event["body"], 6000, True)
    else:
        check(re.fullmatch(r"[a-zA-Z0-9_-]{43}", event["target"]))
        if kind == "reply":
            text(event["body"], 2000, True)
    parts = ["emberbyte/forum", 2, SCOPE, author, alias, created, kind, *(event[k] for k in extra)]
    data = json.dumps(parts, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    check(hashlib.sha256(data).digest() == decode(event["id"], 32))
    key = Ed25519PublicKey.from_public_bytes(decode(author, 32))
    key.verify(decode(event["signature"], 64), data)
    return data


if __name__ == "__main__":
    cases = json.loads(Path(__file__).with_name("vectors.json").read_text(encoding="utf-8"))
    check(cases["forum"] == SCOPE)
    for case in cases["records"]:
        check(verified_bytes(case["event"], cases["now"]).hex() == case["utf8Hex"])
    for bad in cases["reject"]:
        try:
            verified_bytes(bad, cases["now"])
        except (InvalidSignature, ValueError, KeyError, TypeError):
            continue
        raise ValueError("Accepted an invalid sample")
    print("Python verified", len(cases["records"]), "records and rejected", len(cases["reject"]), "invalid samples.")
