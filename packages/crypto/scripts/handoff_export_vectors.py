#!/usr/bin/env python3
"""Derive the hand-off export vectors of docs/architecture/HANDOFF.md, part 7, without the package.

Written from part 7 of the hand-off specification alone, on Python's own SHA3-256, SHA-256 and
PBKDF2-HMAC-SHA256 and the `cryptography` package's AES-256-GCM: apart from
src/handoff_export.ts. It seals the vector of part 7, the seven boundary files and the three
files whose padding a reader must refuse though they are sealed under the right key, and writes
them to src/handoff_export.vectors.json, which src/handoff_export.test.ts reads.

    python3 -I packages/crypto/scripts/handoff_export_vectors.py            # print the vector
    python3 -I packages/crypto/scripts/handoff_export_vectors.py --write    # write the fixture
    python3 -I packages/crypto/scripts/handoff_export_vectors.py --check    # compare it, and the document

`--check` exits 1 when the fixture is not exactly what this derives, or when a value part 7
prints (the hand-off value's bytes, the locator, the key, the first 45 bytes, the first 32 bytes
of the sealed part, the tag, the two SHA-256 and the text's length and ends) differs from it.

It needs `cryptography`, which is not a dependency of this project, so CI does not run it. The
terms are core's vectors (packages/core/src/terms.vectors.json, written from part 4): the kind 2
vector for the export and the boundaries, the kind 3 vector for the longest terms.

The code, the file salt and the nonces are the ones part 7 names. They protect nothing.
"""
import base64
import hashlib
import json
import pathlib
import re
import struct
import sys

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

HERE = pathlib.Path(__file__).resolve().parent
FIXTURE = HERE.parent / "src" / "handoff_export.vectors.json"
TERMS_FIXTURE = HERE.parent.parent / "core" / "src" / "terms.vectors.json"
SPEC = HERE.parent.parent.parent / "docs" / "architecture" / "HANDOFF.md"

EXPORT_TAG = b"KALUX::HANDOFF_EXPORT::v1"
LOCATOR_TAG = b"KALUX::HANDOFF_LOCATOR::v1"
TERMS_TAG = b"KALUX::TERMS::v1"
MAGIC = b"KALUX-HO"
VERSION = 1
ROUNDS = 600_000
ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
CODE_LENGTH = 16
PADDED = (1024, 4096, 8192, 20480)
PREFIX = "kalux-handoff:"

HANDOFF = 1504842731326826015442021835462365573717257937773414786561182812262553851474
CODE_SHOWN = "7K3M-9QWX-YZ8P-2R4T"
FILE_SALT = bytes(range(0xA0, 0xB0))
FILE_NONCE = bytes(range(0xB0, 0xBC))


def canonical(typed: str) -> str:
    s = re.sub(r"[\s-]", "", typed.upper()).replace("I", "1").replace("L", "1").replace("O", "0")
    assert len(s) == CODE_LENGTH and all(c in ALPHABET for c in s), typed
    return s


CODE = canonical(CODE_SHOWN)
le32 = lambda v: v.to_bytes(32, "little")
locator = lambda h, fs: hashlib.sha3_256(LOCATOR_TAG + le32(h) + fs).digest()[:8]
key_of = lambda h, code, fs: hashlib.pbkdf2_hmac("sha256", le32(h) + code.encode("ascii"), EXPORT_TAG + b"\0" + fs, ROUNDS, 32)
terms_hash = lambda t: int.from_bytes(hashlib.sha3_256(TERMS_TAG + t).digest()[:31], "little")
text_of = lambda f: PREFIX + base64.urlsafe_b64encode(f).decode("ascii").rstrip("=")
nonce_of = lambda b: bytes([b]) * 12


def padded(terms: bytes) -> bytes:
    size = min(n for n in PADDED if n >= len(terms) + 2)
    return struct.pack(">H", len(terms)) + terms + b"\0" * (size - len(terms) - 2)


def seal_raw(key: bytes, nonce: bytes, plain: bytes) -> bytes:
    head = MAGIC + bytes([VERSION]) + locator(HANDOFF, FILE_SALT) + FILE_SALT + nonce
    assert len(head) == 45
    return head + AESGCM(key).encrypt(nonce, plain, head)


def build(parts) -> bytes:
    return b"".join(bytes.fromhex(p["hex"]) if "hex" in p else p["repeat"].encode("ascii") * p["count"] for p in parts)


def derive():
    tv = json.loads(TERMS_FIXTURE.read_text())
    k2 = bytes.fromhex(tv["terms"][1]["bytes"])
    k3 = bytes.fromhex(tv["terms"][2]["bytes"])
    assert k2[1] == 2 and k3[1] == 3 and k2[-2:] == b"\0\0", "the kind 2 vector ends with an empty letter"
    key = key_of(HANDOFF, CODE, FILE_SALT)

    # The kind 2 vector with a letter of x long enough to make the terms `length` bytes.
    def kind2(length):
        n = length - len(k2)
        return [{"hex": (k2[:-2] + struct.pack(">H", n)).hex()}, {"repeat": "x", "count": n}]

    # The longest terms: the kind 3 vector with a title of 120 t, a scope of 4,000 s and a letter of 16,000 x.
    # Kind 3: the header (34), the title, two bytes (relationship, provider), the scope, 20 bytes, the letter.
    at = 34
    title = struct.unpack(">H", k3[at:at + 2])[0]
    middle = k3[at + 2 + title:at + 2 + title + 2]
    at2 = at + 2 + title + 2
    scope = struct.unpack(">H", k3[at2:at2 + 2])[0]
    rest = k3[at2 + 2 + scope:at2 + 2 + scope + 20]
    end = at2 + 2 + scope + 20
    assert end + 2 + struct.unpack(">H", k3[end:end + 2])[0] == len(k3), "the kind 3 vector ends with its letter"
    longest = [
        {"hex": (k3[:34] + struct.pack(">H", 120)).hex()}, {"repeat": "t", "count": 120},
        {"hex": (middle + struct.pack(">H", 4000)).hex()}, {"repeat": "s", "count": 4000},
        {"hex": (rest + struct.pack(">H", 16000)).hex()}, {"repeat": "x", "count": 16000},
    ]

    vector_file = seal_raw(key, FILE_NONCE, padded(k2))
    assert len(vector_file) == 1085
    vector = {
        "handoff": str(HANDOFF),
        "handoff_le": le32(HANDOFF).hex(),
        "code_shown": CODE_SHOWN,
        "code": CODE,
        "file_salt": FILE_SALT.hex(),
        "file_nonce": FILE_NONCE.hex(),
        "terms": k2.hex(),
        "terms_hash": str(terms_hash(k2)),
        "locator": locator(HANDOFF, FILE_SALT).hex(),
        "key": key.hex(),
        "head": vector_file[:45].hex(),
        "sealed_start": vector_file[45:77].hex(),
        "tag": vector_file[-16:].hex(),
        "file_length": len(vector_file),
        "file_sha256": hashlib.sha256(vector_file).hexdigest(),
        "text": text_of(vector_file),
        "text_sha256": hashlib.sha256(text_of(vector_file).encode("ascii")).hexdigest(),
    }

    boundaries = []
    wanted = [(1022, 1085), (1023, 4157), (4094, 4157), (4095, 8253), (8190, 8253), (8191, 20541), (20182, 20541)]
    for i, (length, file_length) in enumerate(wanted):
        parts = longest if length == 20182 else kind2(length)
        terms = build(parts)
        assert len(terms) == length
        f = seal_raw(key, nonce_of(i + 1), padded(terms))
        assert len(f) == file_length
        boundaries.append({
            "terms_length": length,
            "kind": terms[1],
            "parts": parts,
            "terms_hash": str(terms_hash(terms)),
            "file_nonce": nonce_of(i + 1).hex(),
            "file_length": len(f),
            "file_sha256": hashlib.sha256(f).hexdigest(),
            "text": text_of(f),
        })

    # Padding a reader refuses at check 5, each sealed under the right key, each with its own nonce.
    t1022 = build(kind2(1022))
    too_large = struct.pack(">H", 1022) + t1022 + b"\0" * (4096 - 1024)
    lying = bytearray(padded(t1022))
    lying[0:2] = struct.pack(">H", 1023)
    dirty = bytearray(padded(k2))
    dirty[-1] = 1
    bad = []
    for j, (name, plain) in enumerate([
        ("terms of 1,022 bytes padded to 4,096", too_large),
        ("a length of 1,023 written into the 1,024 size", bytes(lying)),
        ("a last byte of padding that is 01", bytes(dirty)),
    ]):
        f = seal_raw(key, nonce_of(0x10 + j), plain)
        bad.append({"name": name, "file_nonce": nonce_of(0x10 + j).hex(), "file_length": len(f), "file_sha256": hashlib.sha256(f).hexdigest(), "text": text_of(f)})

    return {
        "note": "Written by packages/crypto/scripts/handoff_export_vectors.py from docs/architecture/HANDOFF.md, part 7, and core's terms vectors; never by hand.",
        "vector": vector,
        "boundaries": boundaries,
        "bad_padding": bad,
    }


def spec_problems(v) -> list:
    """The values part 7 prints, looked for in the document."""
    flat = re.sub(r"\s+", "", SPEC.read_text())
    x = v["vector"]
    head = x["head"]
    want = [
        x["handoff_le"], "locator:" + x["locator"], "key:" + x["key"], head, "thefirst32bytesofsealed:" + x["sealed_start"], "tag:" + x["tag"],
        "SHA-256ofthefile:" + x["file_sha256"], "SHA-256ofthetext:" + x["text_sha256"],
        f"astext:{len(x['text']):,}characters", '"' + x["text"][:40] + '"', '"' + x["text"][-12:] + '"',
    ]
    return [w for w in want if w not in flat]


def main(argv) -> int:
    v = derive()
    text = json.dumps(v, indent=2, ensure_ascii=True) + "\n"
    if "--write" in argv:
        FIXTURE.write_text(text)
        print(f"wrote {FIXTURE.name}: the vector, {len(v['boundaries'])} boundaries, {len(v['bad_padding'])} bad paddings")
        return 0
    if "--check" in argv:
        problems = []
        if not FIXTURE.exists() or FIXTURE.read_text() != text:
            problems.append(f"{FIXTURE.name} is not what this script derives")
        problems += [f"part 7 does not print {w}" for w in spec_problems(v)]
        for p in problems:
            print(p)
        print("the same" if not problems else f"{len(problems)} differences")
        return 1 if problems else 0
    x = v["vector"]
    for k in ("handoff_le", "locator", "key", "head", "sealed_start", "tag", "file_sha256", "text_sha256"):
        print(f"{k}: {x[k]}")
    print(f"text: {len(x['text'])} characters, {x['text'][:40]} ... {x['text'][-12:]}")
    for b in v["boundaries"]:
        print(f"terms {b['terms_length']:>6} (kind {b['kind']}): file {b['file_length']:>6}, {b['file_sha256']}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
