#!/usr/bin/env python3
"""Derive the terms vectors of docs/architecture/HANDOFF.md, part 4, without using the packages.

Written from part 4 of the hand-off specification alone, on Python's own SHA3-256: a writer and a
strict reader written apart from each other and from packages/core/src/terms.ts. It builds the three
vectors, the 34 byte strings a reader must refuse (each with the reason the reader gives) and the
two it must read, and writes them to src/terms.vectors.json, which src/terms.test.ts reads.

    python3 -I packages/core/scripts/terms_vectors.py            # print every vector
    python3 -I packages/core/scripts/terms_vectors.py --write    # write src/terms.vectors.json
    python3 -I packages/core/scripts/terms_vectors.py --check    # compare it, and the document

`--check` exits 1 when the fixture file is not exactly what this derives, or when the bytes, the
SHA3-256 or the terms hash printed in part 4 (and the two must-read hashes) differ from it.

The terms fields wait on Joshua's read (part 14, question 2) and may change until an offer has been
sent on a live build: change part 4 first, then this script, then terms.ts, and write again.

The salts are the byte runs 0..31, 32..63 and 64..95. They protect nothing.
"""
import hashlib
import json
import pathlib
import re
import struct
import sys
import unicodedata

HERE = pathlib.Path(__file__).resolve().parent
FIXTURE = HERE.parent / "src" / "terms.vectors.json"
SPEC = HERE.parent.parent.parent / "docs" / "architecture" / "HANDOFF.md"

TAG = b"KALUX::TERMS::v1"
FORMAT = 1

# ---- the hash: as name keys are made (packages/chain/src/programs/name_key.ts)


def field_of(tag: bytes, data: bytes) -> int:
    return int.from_bytes(hashlib.sha3_256(tag + data).digest()[:31], "little")


# The construction, held against a name key the repository's tests assert (names.test.ts, "kalux").
assert field_of(b"KALUX::NAME_KEY::v1", b"kalux".ljust(31, b"\0")) == 76993510506104957914822134448200441275707179168022897948396624213565469632

# ---- the writer: the writer normalises to form C; the cases below write text as given


def raw_text(s: str) -> bytes:
    b = s.encode("utf-8")
    return struct.pack(">H", len(b)) + b


def nfc_text(s: str) -> bytes:
    return raw_text(unicodedata.normalize("NFC", s))


def date(d) -> bytes:
    return b"\0\0\0\0" if d is None else struct.pack(">HBB", d["year"], d["month"], d["day"])


def header(kind: int, salt: bytes) -> bytes:
    return bytes([FORMAT, kind]) + salt


def body(v: dict, text) -> bytes:
    k = v["kind"]
    salt = bytes.fromhex(v["salt"])
    if k == 1:
        return (header(1, salt) + text(v["title"]) + bytes([v["employmentType"], v["payType"], v["currency"]]) + struct.pack(">Q", v["rate"])
                + bytes([v["payFrequency"]]) + date(v["startDate"]) + struct.pack(">H", v["minutesAWeek"]) + bytes([v["weekStart"], v["workDays"]]))
    if k == 2:
        return (header(2, salt) + text(v["title"]) + text(v["scope"]) + bytes([v["priceType"], v["currency"]]) + struct.pack(">Q", v["amount"])
                + date(v["startDate"]) + date(v["endDate"]) + bytes([v["closes"]]) + struct.pack(">H", v["warrantyDays"]))
    return (header(3, salt) + text(v["title"]) + bytes([v["relationship"], v["provider"]]) + text(v["scope"]) + bytes([v["priceType"], v["currency"]])
            + struct.pack(">Q", v["amount"]) + date(v["startDate"]) + date(v["endDate"]) + struct.pack(">H", v["netDays"]))


def build(v: dict, text=nfc_text) -> bytes:
    return body(v, text) + text(v["letter"])


# ---- the strict reader: "Reading is strict" and the format rule, by code point lists alone

REFUSED = [(0x00, 0x1F), (0x7F, 0x9F), (0xAD, 0xAD), (0x34F, 0x34F), (0x61C, 0x61C), (0x115F, 0x1160), (0x17B4, 0x17B5), (0x180B, 0x180F),
           (0x200B, 0x200B), (0x200E, 0x200F), (0x2028, 0x202E), (0x2060, 0x206F), (0x3164, 0x3164), (0xFEFF, 0xFEFF), (0xFFA0, 0xFFA0),
           (0xFFF0, 0xFFFB), (0x1BCA0, 0x1BCA3), (0x1D173, 0x1D17A), (0xE0000, 0xE00FF), (0xE01F0, 0xE0FFF)]
EDGE = [(0x20, 0x20), (0xA0, 0xA0), (0x1680, 0x1680), (0x2000, 0x200A), (0x202F, 0x202F), (0x205F, 0x205F), (0x3000, 0x3000)]
MAX_AMOUNT = 2**53 - 1


class Refuse(Exception):
    pass


def within(ranges, c):
    return any(a <= c <= b for a, b in ranges)


def format_rule(b: bytes, block: bool, least: int, most: int) -> str:
    if not least <= len(b) <= most:
        raise Refuse("text_size")
    try:
        # Python's strict decoder refuses overlong forms, surrogates and anything past U+10FFFF.
        s = b.decode("utf-8", errors="strict")
    except UnicodeDecodeError:
        raise Refuse("bad_utf8")
    points = [ord(ch) for ch in s]
    if any(within(REFUSED, c) and not (block and c == 0x0A) for c in points):
        raise Refuse("bad_character")
    edge = EDGE + ([(0x0A, 0x0A)] if block else [])
    if points and (within(edge, points[0]) or within(edge, points[-1])):
        raise Refuse("edge_space")
    return s


def last_day(y, m):
    if m == 2:
        return 29 if (y % 4 == 0 and y % 100 != 0) or y % 400 == 0 else 28
    return [31, 0, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]


def read_strict(b: bytes) -> dict:
    at = 0

    def take(n):
        nonlocal at
        if at + n > len(b):
            raise Refuse("ends_early")
        out = b[at:at + n]
        at += n
        return out

    def u8():
        return take(1)[0]

    def u16():
        return struct.unpack(">H", take(2))[0]

    def code(most):
        v = u8()
        if not 1 <= v <= most:
            raise Refuse("bad_code")
        return v

    def amount():
        v = struct.unpack(">Q", take(8))[0]
        if not 1 <= v <= MAX_AMOUNT:
            raise Refuse("out_of_range")
        return v

    def text(block, least, most):
        return format_rule(take(u16()), block, least, most)

    def a_date(must):
        raw = take(4)
        if raw == b"\0\0\0\0":
            if must:
                raise Refuse("date_unset")
            return None
        y, m, d = struct.unpack(">HBB", raw)
        if not (2000 <= y <= 2199 and 1 <= m <= 12 and 1 <= d <= last_day(y, m)):
            raise Refuse("bad_date")
        return {"year": y, "month": m, "day": d}

    def in_order(s, e):
        if s and e and (e["year"], e["month"], e["day"]) < (s["year"], s["month"], s["day"]):
            raise Refuse("end_before_start")

    if u8() != FORMAT:
        raise Refuse("bad_format")
    kind = u8()
    if not 1 <= kind <= 3:
        raise Refuse("bad_kind")
    out = {"kind": kind, "salt": take(32).hex()}
    if kind == 1:
        out["title"] = text(False, 1, 120)
        out["employmentType"] = code(6)
        out["payType"] = code(6)
        out["currency"] = code(1)
        out["rate"] = amount()
        out["payFrequency"] = code(5)
        out["startDate"] = a_date(True)
        out["minutesAWeek"] = u16()
        if out["minutesAWeek"] > 10080:
            raise Refuse("out_of_range")
        out["weekStart"] = code(7)
        out["workDays"] = u8()
        if out["workDays"] & 0x80:
            raise Refuse("work_days_bit_7")
    elif kind == 2:
        out["title"] = text(False, 1, 120)
        out["scope"] = text(True, 1, 4000)
        out["priceType"] = code(3)
        out["currency"] = code(1)
        out["amount"] = amount()
        out["startDate"] = a_date(False)
        out["endDate"] = a_date(False)
        in_order(out["startDate"], out["endDate"])
        out["closes"] = code(4)
        if out["closes"] == 3 and out["endDate"] is None:
            raise Refuse("closes_without_end_date")
        out["warrantyDays"] = u16()
        if out["closes"] == 4:
            if out["warrantyDays"] == 0:
                raise Refuse("warranty_mismatch")
            if out["warrantyDays"] > 3650:
                raise Refuse("out_of_range")
        elif out["warrantyDays"] != 0:
            raise Refuse("warranty_mismatch")
    else:
        out["title"] = text(False, 1, 120)
        out["relationship"] = code(4)
        out["provider"] = code(2)
        out["scope"] = text(True, 1, 4000)
        out["priceType"] = code(4)
        out["currency"] = code(1)
        out["amount"] = amount()
        out["startDate"] = a_date(False)
        out["endDate"] = a_date(False)
        in_order(out["startDate"], out["endDate"])
        out["netDays"] = u16()
        if out["netDays"] > 365:
            raise Refuse("out_of_range")
    fields = at
    out["letter"] = text(True, 0, 16000)
    if at != len(b):
        raise Refuse("trailing_bytes")
    return out, fields


def refused(b: bytes):
    try:
        read_strict(b)
    except Refuse as e:
        return str(e)
    return None


# ---- the three vectors (part 4, "Test vectors")


def run(first):
    return bytes(range(first, first + 32)).hex()


V1 = {"kind": 1, "salt": run(0x00), "title": "Finish carpenter", "employmentType": 1, "payType": 1, "currency": 1, "rate": 3250, "payFrequency": 2,
      "startDate": {"year": 2027, "month": 1, "day": 4}, "minutesAWeek": 2400, "weekStart": 1, "workDays": 0x1F,
      "letter": "Welcome to the crew.\nBring your own hand tools."}
V2 = {"kind": 2, "salt": run(0x20), "title": "Kitchen repaint", "scope": "Café walls and ceiling, two coats. Paint included.", "priceType": 1,
      "currency": 1, "amount": 185000, "startDate": {"year": 2027, "month": 2, "day": 1}, "endDate": {"year": 2027, "month": 2, "day": 5},
      "closes": 2, "warrantyDays": 0, "letter": ""}
V3 = {"kind": 3, "salt": run(0x40), "title": "Framing subcontract", "relationship": 1, "provider": 2,
      "scope": "Frame two houses on Alder Street to the drawings of 3 March.", "priceType": 1, "currency": 1, "amount": 4200000,
      "startDate": {"year": 2027, "month": 3, "day": 15}, "endDate": {"year": 2027, "month": 5, "day": 28}, "netDays": 30,
      "letter": "Insurance certificate before the first day."}
VECTORS = [("kind 1, a job", V1), ("kind 2, customer work", V2), ("kind 3, business to business", V3)]


def with_(v, **change):
    return build({**v, **change}, raw_text)


def tag_words(w):
    return "".join(chr(0xE0000 + ord(ch)) for ch in w)


def cases():
    built = [build(v) for _, v in VECTORS]
    refuse = []
    for (_, v), b in zip(VECTORS, built):
        k = v["kind"]
        refuse += [
            (f"kind {k}, format 02", bytes([2]) + b[1:], "bad_format"),
            (f"kind {k}, kind 04", b[:1] + bytes([4]) + b[2:], "bad_kind"),
            (f"kind {k}, one byte 00 after the letter", b + b"\0", "trailing_bytes"),
            (f"kind {k}, the last byte dropped", b[:-1], "ends_early"),
        ]
    b1 = built[0]
    refuse += [
        ("kind 1, work_days 9f", with_(V1, workDays=0x9F), "work_days_bit_7"),
        ("kind 1, start_date 00000000", with_(V1, startDate=None), "date_unset"),
        ("kind 1, start_date 2027-02-30", with_(V1, startDate={"year": 2027, "month": 2, "day": 30}), "bad_date"),
        ("kind 1, currency 02", with_(V1, currency=2), "bad_code"),
        ("kind 1, rate 0", with_(V1, rate=0), "out_of_range"),
        ("kind 1, the title \"Finish carpenter \"", with_(V1, title="Finish carpenter "), "edge_space"),
        ("kind 1, the title starting with U+00A0", with_(V1, title=" Finish carpenter"), "edge_space"),
        ("kind 1, the title \"Finish\" 0a \"carpenter\"", with_(V1, title="Finish\ncarpenter"), "bad_character"),
        ("kind 1, the title \"Finish\" U+200B \"carpenter\"", with_(V1, title="Finish​carpenter"), "bad_character"),
        ("kind 1, the title ending in the lone byte c3", header(1, bytes.fromhex(V1["salt"])) + struct.pack(">H", 7) + b"Finish\xc3" + b1[52:], "bad_utf8"),
        ("kind 1, the letter with words hidden in tag characters",
         with_(V1, letter=V1["letter"][:-1] + tag_words(" for the first week only") + "."), "bad_character"),
        ("kind 2, warranty_days 5 with closes 2", with_(V2, warrantyDays=5), "warranty_mismatch"),
        ("kind 2, closes 4 with warranty_days 0", with_(V2, closes=4), "warranty_mismatch"),
        ("kind 2, closes 3 with the end date unset", with_(V2, closes=3, endDate=None), "closes_without_end_date"),
        ("kind 2, the end date 2027-02-01 with the start date 2027-02-05",
         with_(V2, startDate={"year": 2027, "month": 2, "day": 5}, endDate={"year": 2027, "month": 2, "day": 1}), "end_before_start"),
        ("kind 2, price_type 04", with_(V2, priceType=4), "bad_code"),
        ("kind 3, relationship 05", with_(V3, relationship=5), "bad_code"),
        ("kind 3, provider 03", with_(V3, provider=3), "bad_code"),
        ("kind 3, price_type 05", with_(V3, priceType=5), "bad_code"),
        ("kind 3, net_days 366", with_(V3, netDays=366), "out_of_range"),
        ("kind 3, the end date 2027-03-14 with the start date 2027-03-15", with_(V3, endDate={"year": 2027, "month": 3, "day": 14}), "end_before_start"),
        ("kind 3, a scope of no bytes", with_(V3, scope=""), "text_size"),
    ]
    read = [
        ("kind 2, the title \"Cafe\" U+0301 \" repaint\", not in form C", with_(V2, title="Café repaint")),
        ("kind 1, the title \"Fin\" U+200D \"ish carpenter\"", with_(V1, title="Fin‍ish carpenter")),
    ]
    return built, refuse, read


def derive() -> dict:
    built, refuse, read = cases()
    terms = []
    for (name, v), b in zip(VECTORS, built):
        back, fields = read_strict(b)
        want = {k: (unicodedata.normalize("NFC", x) if isinstance(x, str) and k != "salt" else x) for k, x in v.items()}
        assert back == want, name
        digest = hashlib.sha3_256(TAG + b).digest()
        terms.append({"name": name, "values": v, "fields": b[:fields].hex(), "bytes": b.hex(), "sha3_256": digest.hex(), "hash": str(field_of(TAG, b))})
    assert len(refuse) == 34
    must_refuse = []
    for name, b, reason in refuse:
        got = refused(b)
        assert got == reason, f"{name}: refused for {got}, not {reason}"
        must_refuse.append({"name": name, "reason": reason, "bytes": b.hex()})
    must_read = []
    for name, b in read:
        read_strict(b)
        must_read.append({"name": name, "bytes": b.hex(), "hash": str(field_of(TAG, b))})
    return {
        "note": "Written by packages/core/scripts/terms_vectors.py from docs/architecture/HANDOFF.md, part 4; never by hand.",
        "terms": terms,
        "must_refuse": must_refuse,
        "must_read": must_read,
    }


def as_text(values: dict) -> str:
    return json.dumps(values, indent=2, ensure_ascii=True) + "\n"


def spec_problems(values: dict) -> list:
    """Where part 4's printed vectors differ from what this derives."""
    doc = SPEC.read_text(encoding="utf-8")
    printed = re.findall(r"```\nterms bytes \((\d+); the fields are the first (\d+)\):\n(.*?)\nSHA3-256: ([0-9a-f]+)\nterms hash: (\d+)field\n```", doc, re.S)
    problems = []
    if len(printed) != len(values["terms"]):
        return [f"part 4 prints {len(printed)} vectors, not {len(values['terms'])}"]
    for (length, fields, hexes, sha, hash_), t in zip(printed, values["terms"]):
        b = bytes.fromhex(hexes.replace("\n", ""))
        if b.hex() != t["bytes"] or int(length) != len(b) or b[: int(fields)].hex() != t["fields"]:
            problems.append(f"{t['name']}: the bytes printed in part 4 differ")
        if sha != t["sha3_256"] or hash_ != t["hash"]:
            problems.append(f"{t['name']}: the hash printed in part 4 differs")
    for r in values["must_read"]:
        if re.sub(r"\s+", "", r["hash"]) not in re.sub(r"\s+", "", doc):
            problems.append(f"{r['name']}: its hash is not in part 4")
    return problems


def main():
    values = derive()
    args = sys.argv[1:]
    if "--write" in args:
        FIXTURE.write_text(as_text(values), encoding="utf-8")
        print(f"wrote {FIXTURE.name}")
        return 0
    if "--check" in args:
        problems = spec_problems(values)
        if not FIXTURE.exists() or FIXTURE.read_text(encoding="utf-8") != as_text(values):
            problems.append(f"{FIXTURE.name} is not what this script derives: run it with --write")
        for p in problems:
            print(p)
        if not problems:
            print(f"terms vectors: {len(values['terms'])} vectors, {len(values['must_refuse'])} refused, {len(values['must_read'])} read; the fixture and part 4 agree")
        return 1 if problems else 0
    for t in values["terms"]:
        print(f"== {t['name']}\n  bytes ({len(t['bytes']) // 2}; the fields are the first {len(t['fields']) // 2}): {t['bytes']}\n  SHA3-256: {t['sha3_256']}\n  terms hash: {t['hash']}field")
    for r in values["must_refuse"]:
        print(f"refused ({r['reason']}): {r['name']}")
    for r in values["must_read"]:
        print(f"read: {r['name']}\n  terms hash: {r['hash']}field")
    return 0


if __name__ == "__main__":
    sys.exit(main())
