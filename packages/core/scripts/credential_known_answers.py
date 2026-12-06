#!/usr/bin/env python3
"""Derive the known answers of a credential without using any package.

Everything here is written from packages/core/README.md ("Credentials") and
packages/crypto/README.md (the tagged hash, a record's bytes, the facts tree)
alone, on a BLAKE3 written out below from its specification. It needs nothing
but Python 3: no package of this project and none from anywhere else.
src/credential.test.ts holds the values this prints.

    python3 -I packages/core/scripts/credential_known_answers.py           # print every value
    python3 -I packages/core/scripts/credential_known_answers.py --check   # compare with the test file

When the format changes on purpose, change it here from the README first, run
this, and copy the new values into the test. `--check` exits 1 and names each
value the test file does not hold.

The two addresses are test accounts' and the secret, root and seed are byte
runs (1..32, 64..95, 100..131). They protect nothing.
"""
import struct
import sys
from pathlib import Path

TEST_FILE = Path(__file__).resolve().parent.parent / "src" / "credential.test.ts"

# ---- BLAKE3, from the specification (hash mode, 32 bytes out) ----------------

IV = [0x6A09E667, 0xBB67AE85, 0x3C6EF372, 0xA54FF53A, 0x510E527F, 0x9B05688C, 0x1F83D9AB, 0x5BE0CD19]
PERMUTATION = [2, 6, 3, 10, 7, 0, 4, 13, 1, 11, 12, 5, 9, 14, 15, 8]
CHUNK_START, CHUNK_END, PARENT, ROOT = 1, 2, 4, 8
MASK = 0xFFFFFFFF


def rotr(x, n):
    return ((x >> n) | (x << (32 - n))) & MASK


def g(s, a, b, c, d, mx, my):
    s[a] = (s[a] + s[b] + mx) & MASK
    s[d] = rotr(s[d] ^ s[a], 16)
    s[c] = (s[c] + s[d]) & MASK
    s[b] = rotr(s[b] ^ s[c], 12)
    s[a] = (s[a] + s[b] + my) & MASK
    s[d] = rotr(s[d] ^ s[a], 8)
    s[c] = (s[c] + s[d]) & MASK
    s[b] = rotr(s[b] ^ s[c], 7)


def one_round(s, m):
    g(s, 0, 4, 8, 12, m[0], m[1])
    g(s, 1, 5, 9, 13, m[2], m[3])
    g(s, 2, 6, 10, 14, m[4], m[5])
    g(s, 3, 7, 11, 15, m[6], m[7])
    g(s, 0, 5, 10, 15, m[8], m[9])
    g(s, 1, 6, 11, 12, m[10], m[11])
    g(s, 2, 7, 8, 13, m[12], m[13])
    g(s, 3, 4, 9, 14, m[14], m[15])


def compress(cv, block, counter, block_len, flags):
    m = list(struct.unpack("<16I", block))
    s = cv[:] + IV[:4] + [counter & MASK, (counter >> 32) & MASK, block_len, flags]
    for i in range(7):
        one_round(s, m)
        if i < 6:
            m = [m[p] for p in PERMUTATION]
    for i in range(8):
        s[i] ^= s[i + 8]
        s[i + 8] ^= cv[i]
    return s


def chunk_value(chunk, counter, is_root):
    cv = IV[:]
    blocks = [chunk[i : i + 64] for i in range(0, len(chunk), 64)] or [b""]
    for i, block in enumerate(blocks):
        flags = 0
        if i == 0:
            flags |= CHUNK_START
        if i == len(blocks) - 1:
            flags |= CHUNK_END
            if is_root:
                flags |= ROOT
        cv = compress(cv, block.ljust(64, b"\0"), counter, len(block), flags)[:8]
    return cv


def parent_value(left, right, is_root):
    return compress(IV[:], struct.pack("<16I", *(left + right)), 0, 64, PARENT | (ROOT if is_root else 0))[:8]


def blake3(data):
    chunks = [data[i : i + 1024] for i in range(0, len(data), 1024)] or [b""]
    if len(chunks) == 1:
        return struct.pack("<8I", *chunk_value(chunks[0], 0, True))

    def tree(lo, hi, is_root):
        n = hi - lo
        if n == 1:
            return chunk_value(chunks[lo], lo, False)
        # The left side takes the largest power of two below n.
        p = 1
        while p * 2 < n:
            p *= 2
        return parent_value(tree(lo, lo + p, False), tree(lo + p, hi, False), is_root)

    return struct.pack("<8I", *tree(0, len(chunks), True))


def official(n):
    """BLAKE3's own test input: the bytes i mod 251."""
    return bytes(i % 251 for i in range(n))


# BLAKE3's published test vectors, so the hash above is known to be BLAKE3.
assert blake3(b"").hex() == "af1349b9f5f9a1a6a0404dea36dcc9499bcb25c9adc112b7cc9a93cae41f3262"
assert blake3(official(1)).hex() == "2d3adedff11b61f14c886e35afa036736dcd87a74d27b5c1510225d0f592e213"
assert blake3(official(1024)).hex() == "42214739f095a406f3fc83deb889744ac00df831c10daa55189b5d121c855af7"
assert blake3(official(1025)).hex() == "d00278ae47eb27b34faecf67b4fe263f82d5412916c1ffd97c8cb7fb814b8444"
assert blake3(official(2049)).hex() == "5f4d72f40d7a5f82b15ca2b2e44b1de3c2ef86c426c95c1af0b6879522563030"
assert blake3(official(3073)).hex() == "7124b49501012f81cc7f11ca069ec9226cecb8a2c850cfe644e327d22d3e1cd3"

# ---- The constructions, from the two READMEs ---------------------------------


def u32(n):
    return struct.pack(">I", n)


def tagged_hash(name, *fields):
    data = ("KALUX::%s::v1" % name).encode() + b"\x00"
    for field in fields:
        data += u32(len(field)) + field
    return blake3(data)


def run(start, length):
    return bytes((start + i) & 0xFF for i in range(length))


def record(kind, fields):
    """A fact record's canonical bytes: version 1, the kind, then the fields by name."""
    out = b"\x01" + u32(len(kind)) + kind.encode() + u32(len(fields))
    for name in sorted(fields):
        value = fields[name].encode()
        out += u32(len(name)) + name.encode() + b"\x01" + u32(len(value)) + value
    return out


def facts_root(records, seed):
    leaves = []
    for place, rec in enumerate(records):
        salt = tagged_hash("FACT_SALT", seed, u32(place), rec)
        leaves.append(tagged_hash("FACT_LEAF", salt, rec))
    level = [tagged_hash("MERKLE_LEAF", leaf) for leaf in leaves]
    while len(level) > 1:
        level = [level[i] if i + 1 >= len(level) else tagged_hash("MERKLE_NODE", level[i], level[i + 1]) for i in range(0, len(level), 2)]
    return tagged_hash("MERKLE_ROOT", u32(len(records)), level[0])


def holder_lock(secret):
    return tagged_hash("CREDENTIAL_SECRET", secret)


def holder_commitment(subject, lock):
    return tagged_hash("CREDENTIAL_HOLDER", subject.encode(), lock)


def id_bytes(issuer, holder, root):
    return tagged_hash("CREDENTIAL_ID", issuer.encode(), holder, root)[:31]


SUBJECT = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px"
ISSUER = "aleo1z0hm7szzffq864307fvz3hc69xnyaqzy7dftdjcrf0lgnsc5my8sjuwd5z"


def answers():
    out = {}
    lock = holder_lock(run(1, 32))
    holder = holder_commitment(SUBJECT, lock)
    out["lock"] = lock.hex()
    out["holder"] = holder.hex()
    fixed = id_bytes(ISSUER, holder, run(64, 32))
    out["id_bytes"] = fixed.hex()
    out["id"] = str(int.from_bytes(fixed, "little"))

    employment = [("role", "Site lead"), ("from", "2024-03"), ("to", ""), ("place", "Yakima"), ("hours", "full-time"), ("summary", "")]
    records = [record("credential_header", {"kind": "employment", "expires": ""})]
    records += [record("credential_field", {"name": name, "value": value}) for name, value in employment]
    records.append(record("blank", {"blank": ""}))
    assert len(records) == 8
    root = facts_root(records, run(100, 32))
    out["whole_header"] = records[0].hex()
    out["whole_root"] = root.hex()
    out["whole_id"] = str(int.from_bytes(id_bytes(ISSUER, holder, root), "little"))
    return out


def main():
    values = answers()
    if "--check" not in sys.argv[1:]:
        for name, value in values.items():
            print("%-13s %s" % (name, value))
        return 0
    text = TEST_FILE.read_text(encoding="utf-8")
    missing = [name for name, value in values.items() if '"%s"' % value not in text]
    for name in missing:
        print("not in %s: %s = %s" % (TEST_FILE.name, name, values[name]))
    if not missing:
        print("credential known answers: %d values, all in %s" % (len(values), TEST_FILE.name))
    return 1 if missing else 0


if __name__ == "__main__":
    sys.exit(main())
