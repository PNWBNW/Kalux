#!/usr/bin/env python3
"""The domain tags of kalux_reviews_v1, computed from their ASCII bytes, and checked against the
constants in its main.leo.

A domain tag in a Kalux program is the tag's ASCII bytes read as one little-endian unsigned number:
byte i is multiplied by 256 to the power i (docs/architecture/HANDOFF.md, part 3, "Constants").
OFFER_ID_TAG and JOB_ID_TAG were in the program before the hand-off; reproducing them is the check
that HANDOFF_TAG is computed the same way.

For each tag it prints the bytes, the number, and whether the number is below the field's modulus,
then fails unless main.leo holds `const <NAME>: field = <number>field;` exactly once for each and
every number is below the modulus. programs/run_tests.py runs it before kalux_reviews_v1's tests.

Usage, from the repository root:
    python3 -I programs/tags.py

Standard library only.
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
MAIN = ROOT / "kalux_reviews_v1" / "src" / "main.leo"
# The modulus of Aleo's base field, the `field` type.
MODULUS = 8444461749428370424248824938781546531375899335154063827935233455917409239041
# Each constant of main.leo and the tag it holds.
TAGS = {
    "OFFER_ID_TAG": "KALUX::OFFER_ID::v1",
    "JOB_ID_TAG": "KALUX::JOB_ID::v1",
    "HANDOFF_TAG": "KALUX::HANDOFF::v1",
}


def tag_number(tag: str) -> int:
    """The tag's ASCII bytes read as a little-endian unsigned number."""
    return int.from_bytes(tag.encode("ascii"), "little")


def main() -> int:
    text = MAIN.read_text()
    ok = True
    for name, tag in TAGS.items():
        data = tag.encode("ascii")
        number = tag_number(tag)
        below = number < MODULUS
        found = re.findall(rf"^const {name}: field = (\d+)field;", text, re.M)
        matches = found == [str(number)]
        print(f"{tag}  {len(data)} bytes  {data.hex()}")
        print(f"  = {number}field  below the modulus: {'yes' if below else 'NO'}"
              f"  {name} in main.leo: {'matches' if matches else f'FAIL (found {found})'}")
        ok = ok and below and matches
    print(f"tags: {'PASS' if ok else 'FAIL'}")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
