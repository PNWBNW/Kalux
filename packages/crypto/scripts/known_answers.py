#!/usr/bin/env python3
"""Derive the known answers of @kalux/crypto without using the package.

Every construction here is written from packages/crypto/README.md alone, on
other implementations: the Rust reference BLAKE3 (through its Python binding),
OpenSSL (through `cryptography`) for P-256, HKDF-SHA256 and AES-256-GCM, and
kyber-py (a pure-Python ML-KEM written from FIPS 203) for ML-KEM-768.
src/known_answers.test.ts holds the values this prints, and opens the
envelopes and the two parcels (an application and a response to an
opportunity) sealed here.

It needs three Python packages that are not dependencies of this project:

    python3 -m venv /tmp/known-answers && /tmp/known-answers/bin/pip install blake3 cryptography kyber-py
    /tmp/known-answers/bin/python packages/crypto/scripts/known_answers.py           # print every value
    /tmp/known-answers/bin/python packages/crypto/scripts/known_answers.py --check   # compare with the test file

When a construction changes on purpose, change it here from the README first,
run this, and copy the new values into the test. `--check` exits 1 and names
each value the test file does not hold.

The key pairs are test keys: their scalars are the byte runs 1..32, 33..64,
101..132 and 150..181, and the ML-KEM seeds the runs 120..183 and 190..253.
They protect nothing.
"""
import hashlib
import json
import struct
import sys
import zlib
from pathlib import Path

from blake3 import blake3
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from kyber_py.ml_kem import ML_KEM_768

TEST_FILE = Path(__file__).resolve().parent.parent / "src" / "known_answers.test.ts"
# The order of P-256's group (FIPS 186-4, D.1.2.3).
ORDER = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551


def tag(name):
    return ("KALUX::%s::v1" % name).encode()


def u32(n):
    return struct.pack(">I", n)


def run(start, length):
    return bytes(range(start, start + length))


def tagged_hash(name, *fields):
    data = tag(name) + b"\x00"
    for field in fields:
        data += u32(len(field)) + field
    return blake3(data).digest()


def hkdf(ikm, salt_name, info):
    return HKDF(algorithm=hashes.SHA256(), length=32, salt=tag(salt_name), info=info).derive(ikm)


def key_pair(scalar):
    private = ec.derive_private_key(int.from_bytes(scalar, "big"), ec.SECP256R1())
    public = private.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.CompressedPoint)
    return private, public


def ecdh(private, public):
    return private.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), public))


SIDE = {"low": b"\x01", "high": b"\x02"}


def lookup_id(pair_key, side, counter):
    return tagged_hash("LOOKUP", pair_key, SIDE[side], u32(counter))


def seal(key, lookup, message, nonce, deflate):
    aad = tag("ENVELOPE_AAD") + b"\x00\x01" + lookup
    if deflate:
        deflater = zlib.compressobj(9, zlib.DEFLATED, -15)
        packed = b"\x01" + u32(len(message)) + deflater.compress(message) + deflater.flush()
    else:
        packed = b"\x00" + message
    return b"\x01" + nonce + AESGCM(key).encrypt(nonce, packed, aad)


def hybrid(purpose, context, initiator_private, initiator_public, kem_seed, responder_private, responder_public, randomness):
    """The hybrid pair key (README, "The hybrid pair key"): both sides, checked to agree."""
    ek, dk = ML_KEM_768.key_derive(kem_seed)
    offer = b"\x01" + initiator_public + ek
    kem_shared, ct = ML_KEM_768._encaps_internal(ek, randomness)
    answer = b"\x01" + responder_public + ct
    assert ML_KEM_768.decaps(dk, ct) == kem_shared
    ecdh_shared = ecdh(responder_private, initiator_public)
    assert ecdh_shared == ecdh(initiator_private, responder_public)
    ikm = b"\x01" + u32(32) + ecdh_shared + b"\x02" + u32(32) + kem_shared
    info = b"\x01" + u32(len(context)) + context + initiator_public + responder_public + hashlib.sha256(ek).digest() + hashlib.sha256(ct).digest()
    return offer, answer, hkdf(ikm, purpose, info)


def record(kind, fields):
    data = b"\x01" + u32(len(kind)) + kind.encode() + u32(len(fields))
    for name in sorted(fields):
        kind_byte, value = fields[name]
        data += u32(len(name)) + name.encode() + bytes([kind_byte]) + u32(len(value)) + value
    return data


def merkle_root(items):
    level = [tagged_hash("MERKLE_LEAF", item) for item in items]
    while len(level) > 1:
        above = []
        for i in range(0, len(level), 2):
            above.append(tagged_hash("MERKLE_NODE", level[i], level[i + 1]) if i + 1 < len(level) else level[i])
        level = above
    return tagged_hash("MERKLE_ROOT", u32(len(items)), level[0])


def compact(value):
    return json.dumps(value, separators=(",", ":")).encode()


def derive():
    out = {}
    pair_key = run(0, 32)

    out["tagged hash, no fields (LOOKUP)"] = tagged_hash("LOOKUP")
    out["tagged hash, two 32-byte fields (MERKLE_NODE)"] = tagged_hash("MERKLE_NODE", run(0, 32), run(32, 32))
    out["tagged hash, one empty field (FACT_LEAF)"] = tagged_hash("FACT_LEAF", b"")

    for side, counter in [("low", 0), ("high", 0), ("low", 1), ("high", 4294967295)]:
        out["lookup id, %s, counter %d" % (side, counter)] = lookup_id(pair_key, side, counter)

    private_a, public_a = key_pair(run(1, 32))
    private_b, public_b = key_pair(run(101, 32))
    out["public key A (scalar 1..32)"] = public_a
    out["public key B (scalar 101..132)"] = public_b
    low, high = sorted([public_a, public_b])
    shared = ecdh(private_a, public_b)
    assert shared == ecdh(private_b, public_a)
    out["pair key of A and B"] = hkdf(shared, "CONVERSATION_PAIR", low + high + u32(0))
    context = b"posting-7"
    out["pair key of A and B, context posting-7"] = hkdf(shared, "CONVERSATION_PAIR", low + high + u32(len(context)) + context)

    # The two ends of the scalar's range. 1 makes the base point; n - 1 makes its mirror image.
    out["public key of scalar 1 (the base point)"] = key_pair((1).to_bytes(32, "big"))[1]
    out["public key of scalar n - 1"] = key_pair((ORDER - 1).to_bytes(32, "big"))[1]

    key_low = hkdf(pair_key, "ENVELOPE_KEY", SIDE["low"])
    key_high = hkdf(pair_key, "ENVELOPE_KEY", SIDE["high"])
    out["envelope, stored, low side, counter 7"] = seal(
        key_low, lookup_id(pair_key, "low", 7), compact({"text": "Sealed outside the app.", "n": 3}), run(200, 12), False
    )
    out["envelope, deflated, high side, counter 2"] = seal(
        key_high, lookup_id(pair_key, "high", 2), compact({"text": "again and again " * 40}), run(220, 12), True
    )

    posting = b"posting-0001"
    out["application lookup id of posting-0001"] = tagged_hash("APPLICATION_LOOKUP", posting)
    out["applied marker (secret 64..95, posting-0001)"] = tagged_hash("APPLIED_MARKER", run(64, 32), posting)
    private_hiring, public_hiring = key_pair(run(33, 32))
    private_one_time, public_one_time = key_pair(run(150, 32))
    out["hiring public key (scalar 33..64)"] = public_hiring
    out["one-time public key (scalar 150..181)"] = public_one_time
    hiring_offer, application_answer, application_pair = hybrid(
        "HYBRID_APPLICATION_PAIR", posting, private_hiring, public_hiring, run(190, 64), private_one_time, public_one_time, run(30, 32)
    )
    out["hiring key (offer), SHA-256"] = hashlib.sha256(hiring_offer).digest()
    out["application pair key"] = application_pair
    application_key = hkdf(application_pair, "APPLICATION_KEY", b"")
    out["parcel"] = application_answer + seal(
        application_key,
        tagged_hash("APPLICATION_LOOKUP", posting),
        compact({"name": "Sample Applicant", "note": "Sealed outside the app."}),
        run(90, 12),
        False,
    )

    # Responding to an opportunity (README, "Responding to an opportunity"): the same hiring key
    # pair and seed stand in for an opportunity's response key, under the opportunity's own tags.
    # The poster is an address's text in shape only (aleo1, then the bech32 alphabet twice, cut to 58).
    poster = ("aleo1" + ("qpzry9x8gf2tvdw0s3jn54khce6mua7l" * 2)[:58]).encode()
    assert len(poster) == 63
    opportunity = run(1, 31)
    out["opportunity lookup id of the sample poster"] = tagged_hash("OPPORTUNITY_LOOKUP", poster)
    out["responded marker (secret 64..95, sample poster, id 1..31)"] = tagged_hash("RESPONDED_MARKER", run(64, 32), poster, opportunity)
    response_offer, response_answer, response_pair = hybrid(
        "HYBRID_OPPORTUNITY_PAIR", poster + opportunity, private_hiring, public_hiring, run(190, 64), private_one_time, public_one_time, run(40, 32)
    )
    assert response_offer == hiring_offer
    out["response pair key"] = response_pair
    out["response parcel"] = response_answer + seal(
        hkdf(response_pair, "OPPORTUNITY_KEY", b""),
        tagged_hash("OPPORTUNITY_LOOKUP", poster),
        compact({"name": "sample-works", "note": "Sealed outside the app."}),
        run(100, 12),
        False,
    )

    offer, answer, conversation_pair = hybrid("HYBRID_CONVERSATION_PAIR", b"", private_a, public_a, run(120, 64), private_b, public_b, run(60, 32))
    out["hybrid offer of A (seed 120..183), SHA-256"] = hashlib.sha256(offer).digest()
    out["hybrid answer of B (randomness 60..91), SHA-256"] = hashlib.sha256(answer).digest()
    out["hybrid conversation pair key of A and B"] = conversation_pair

    # The derived encapsulation (README, "The hybrid pair key"): B answers A's offer with
    # m = HKDF(B's scalar, HYBRID_ENCAPS, SHA-256(offer)) as the randomness.
    derived = hkdf(run(101, 32), "HYBRID_ENCAPS", hashlib.sha256(offer).digest())
    out["derived encapsulation randomness of B for A's offer"] = derived
    _, derived_answer, derived_pair = hybrid("HYBRID_CONVERSATION_PAIR", b"", private_a, public_a, run(120, 64), private_b, public_b, derived)
    out["derived hybrid answer of B, SHA-256"] = hashlib.sha256(derived_answer).digest()
    out["derived hybrid conversation pair key of A and B"] = derived_pair
    out["offer tag of A's offer"] = hashlib.sha256(offer).digest()[:16]

    facts = [
        record("job", {"employer": (1, b"Sample Bakery"), "title": (1, b"Baker"), "years": (2, struct.pack(">q", 4))}),
        record("licence", {"current": (3, b"\x01"), "name": (1, b"Food handler")}),
        record("school", {"name": (1, b"Sample College"), "finished": (2, struct.pack(">q", 2019))}),
    ]
    seed = run(10, 32)
    out["canonical bytes of the first fact"] = facts[0]
    salts = [tagged_hash("FACT_SALT", seed, u32(i), facts[i]) for i in range(3)]
    items = [tagged_hash("FACT_LEAF", salts[i], facts[i]) for i in range(3)]
    out["salt of fact 1 (seed 10..41)"] = salts[1]
    out["root over the three facts"] = merkle_root(items)
    out["Merkle root over five items"] = merkle_root([bytes([i]) * 32 for i in range(5)])
    return out


def main():
    values = derive()
    if "--check" not in sys.argv[1:]:
        for name, value in values.items():
            print("%s\n  %s" % (name, value.hex()))
        return 0
    text = "".join(TEST_FILE.read_text("utf-8").split())
    missing = [name for name, value in values.items() if value.hex() not in text]
    for name in missing:
        print("not in %s: %s\n  %s" % (TEST_FILE.name, name, values[name].hex()))
    print("known answers: %d derived, %d missing from the test file" % (len(values), len(missing)))
    return 1 if missing else 0


if __name__ == "__main__":
    sys.exit(main())
