#!/usr/bin/env python3
"""Derive the business mark's evidence commitments without using the packages.

Written from the format at the top of packages/core/src/business_mark.ts and crypto's canonical
record (packages/crypto/src/canonical.ts), on Python's own SHA3-256. src/business_mark.test.ts
holds the values this prints.

    python3 -I packages/core/scripts/mark_evidence_vectors.py

The two accounts are test addresses used elsewhere in the tests; the salts are the byte runs
0..31 and 100..131. They protect nothing.
"""
import hashlib
import struct
import unicodedata

TAG = b"KALUX::MARK_EVIDENCE::v1"
BUSINESS = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px"
MARKER = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg"


def record(kind: str, fields: dict) -> bytes:
    out = b"\x01" + struct.pack(">I", len(kind)) + kind.encode() + struct.pack(">I", len(fields))
    for name in sorted(fields):
        value = fields[name]
        if isinstance(value, str):
            kind_byte, raw = 1, unicodedata.normalize("NFC", value).encode("utf-8")
        else:
            kind_byte, raw = 2, struct.pack(">q", value)
        out += struct.pack(">I", len(name)) + name.encode() + bytes([kind_byte]) + struct.pack(">I", len(raw)) + raw
    return out


def commitment(salt: bytes, rec: bytes) -> int:
    return int.from_bytes(hashlib.sha3_256(TAG + salt + rec).digest()[:31], "little")


def token(network: str, name: str, account: str) -> str:
    return f"kalux-mark v1 network={network} name={name} account={account}"


def main() -> None:
    t1 = token("testnet", "joes-plumbing", BUSINESS)
    one = {
        "network": "testnet",
        "name": "joes-plumbing",
        "account": BUSINESS,
        "marker": MARKER,
        "checks": 3,
        "height": 1234567,
        "domain": "joes-plumbing.com",
        "register": "",
        "contact": "A hello from joes-plumbing",
        "notes": "Read from my own machine.",
        "file_url": "https://joes-plumbing.com/.well-known/kalux.txt",
        "file_status": 301,
        "file_redirect": "https://www.joes-plumbing.com/.well-known/kalux.txt",
        "file_redirect_status": 200,
        "file_text": t1 + "\n",
        "dns_name": "_kalux.joes-plumbing.com",
        "dns_resolver_1": "1.1.1.1",
        "dns_text_1": '"' + t1 + '"\n',
        "dns_resolver_2": "8.8.8.8",
        "dns_text_2": '"' + t1 + '"\n',
    }
    t2 = token("mainnet", "chase", BUSINESS)
    two = {
        "network": "mainnet",
        "name": "chase",
        "account": BUSINESS,
        "marker": MARKER,
        "checks": 13,
        "height": 9,
        "domain": "chase.com",
        "register": "Entry 42 in a public register",
        "contact": "",
        "notes": "",
        "file_url": "https://chase.com/.well-known/kalux.txt",
        "file_status": 200,
        "file_redirect": "",
        "file_redirect_status": 0,
        "file_text": t2,
    }
    # No domain, the register check alone, text outside ASCII (given decomposed here, so the NFC
    # step is what makes it match), the largest height.
    three = {
        "network": "testnet",
        "name": "joes-plumbing",
        "account": BUSINESS,
        "marker": MARKER,
        "checks": 8,
        "height": 4294967295,
        "domain": "",
        "register": "Entry 7 in a public register",
        "contact": "",
        "notes": "Cafe\u0301 visit",
    }
    salt1 = bytes(range(0, 32))
    salt2 = bytes(range(100, 132))
    r1, r2 = record("mark_evidence", one), record("mark_evidence", two)
    print("one record sha3", hashlib.sha3_256(r1).hexdigest(), len(r1))
    print("one commitment", commitment(salt1, r1))
    print("one commitment, salt two", commitment(salt2, r1))
    print("two record sha3", hashlib.sha3_256(r2).hexdigest(), len(r2))
    print("two commitment", commitment(salt2, r2))
    r3 = record("mark_evidence", three)
    print("three record sha3", hashlib.sha3_256(r3).hexdigest(), len(r3))
    print("three commitment", commitment(salt1, r3))


if __name__ == "__main__":
    main()
