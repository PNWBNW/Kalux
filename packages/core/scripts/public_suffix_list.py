#!/usr/bin/env python3
"""Write packages/core/src/public_suffix_list.ts from a pinned copy of the Public Suffix List.

The business mark's domain rule (docs: the business mark design, D16) needs the list's two
sections: a mark's domain must be exactly a registrable domain whose public suffix is in the ICANN
section. The app never fetches the list (K-08: core touches no network); this script turns one
downloaded copy into a data file, once, and refuses any copy whose SHA-256 is not the pinned one.

To move the pin: download the list, read the new commit and SHA-256, change PINNED below, run this,
and say why in the pull request (K-13: an outside dependency, even as data).

    curl -sS -o /tmp/psl/public_suffix_list.dat \\
      https://raw.githubusercontent.com/publicsuffix/list/<commit>/public_suffix_list.dat
    python3 -I packages/core/scripts/public_suffix_list.py /tmp/psl/public_suffix_list.dat

What it writes: every rule of each section, in the list's own order, one per line, with comments
and blank lines left out. A rule written in Unicode (an internationalised label) is written as its
ASCII form ("xn--" and Punycode, label by label), since a mark's domain is stored and compared as
ASCII and never decoded. The list's licence notice (MPL 2.0) is kept at the top of the file.

Standard library only.
"""
import hashlib
import re
import sys
import unicodedata
from pathlib import Path

PINNED = {
    "commit": "ac5bc7fb4ad642a1911190bed1d4d059e7db1ed0",
    "sha256": "6453d03fd10fc2eff28442cb5dd72371111d173f61c2eb618d23c5a080d630a0",
    "fetched": "2026-12-05",
}
SOURCE = "https://raw.githubusercontent.com/publicsuffix/list/{commit}/public_suffix_list.dat"
OUT = Path(__file__).resolve().parent.parent / "src" / "public_suffix_list.ts"

BEGIN_ICANN, END_ICANN = "// ===BEGIN ICANN DOMAINS===", "// ===END ICANN DOMAINS==="
BEGIN_PRIVATE, END_PRIVATE = "// ===BEGIN PRIVATE DOMAINS===", "// ===END PRIVATE DOMAINS==="
RULE = re.compile(r"^(?:!|\*\.)?(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$")
MPL = (
    "// This Source Code Form is subject to the terms of the Mozilla Public\n"
    "// License, v. 2.0. If a copy of the MPL was not distributed with this\n"
    "// file, You can obtain one at https://mozilla.org/MPL/2.0/.\n"
)


def ascii_rule(rule: str) -> str:
    """The rule with every Unicode label as its A-label. The list writes Unicode labels in NFC, lower case."""
    out = []
    for label in rule.split("."):
        if label.isascii():
            out.append(label)
            continue
        if unicodedata.normalize("NFC", label) != label or label != label.lower():
            raise SystemExit(f"a Unicode label not in NFC lower case: {rule!r}")
        out.append("xn--" + label.encode("punycode").decode("ascii"))
    return ".".join(out)


def section(lines: list[str], begin: str, end: str) -> list[str]:
    start, stop = lines.index(begin), lines.index(end)
    rules = []
    for line in lines[start + 1 : stop]:
        line = line.strip()
        if not line or line.startswith("//"):
            continue
        rule = ascii_rule(line)
        if not RULE.match(rule):
            raise SystemExit(f"a rule this script does not read: {line!r}")
        rules.append(rule)
    return rules


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    raw = Path(sys.argv[1]).read_bytes()
    digest = hashlib.sha256(raw).hexdigest()
    if digest != PINNED["sha256"]:
        print(f"refused: SHA-256 {digest} is not the pinned {PINNED['sha256']}", file=sys.stderr)
        return 1
    lines = raw.decode("utf-8").split("\n")
    icann = section(lines, BEGIN_ICANN, END_ICANN)
    private = section(lines, BEGIN_PRIVATE, END_PRIVATE)
    both = icann + private
    if len(set(both)) != len(both):
        raise SystemExit("a rule appears twice")
    for rule in both:
        if "`" in rule or "${" in rule or "\\" in rule:
            raise SystemExit(f"a rule that cannot sit in a template string: {rule!r}")

    url = SOURCE.format(commit=PINNED["commit"])
    text = (
        MPL
        + "\n"
        + "// ---------------------------------------------------------------------------\n"
        + "// The Public Suffix List, pinned: the rules of its two sections, as data.\n"
        + "//\n"
        + "// Written by packages/core/scripts/public_suffix_list.py from one downloaded copy; never\n"
        + "// edited by hand and never fetched at run time. Comments and blank lines are left out;\n"
        + "// a rule written in Unicode is written as its ASCII form (xn--, label by label).\n"
        + "// business_mark.ts reads it for the mark's domain rule.\n"
        + "// ---------------------------------------------------------------------------\n"
        + "\n"
        + "/** Where this copy came from: the list's repository at one commit, and the SHA-256 of the file as downloaded. */\n"
        + "export const PUBLIC_SUFFIX_SOURCE = {\n"
        + f'  url: "{url}",\n'
        + f'  commit: "{PINNED["commit"]}",\n'
        + f'  sha256: "{PINNED["sha256"]}",\n'
        + f'  fetched: "{PINNED["fetched"]}",\n'
        + f"  icannRules: {len(icann)},\n"
        + f"  privateRules: {len(private)},\n"
        + "} as const;\n"
        + "\n"
        + "/** The ICANN section: one rule a line. */\n"
        + "export const ICANN_SUFFIX_RULES = `"
        + "\n".join(icann)
        + "`;\n"
        + "\n"
        + "/** The private section (shared hosts and the like): one rule a line. */\n"
        + "export const PRIVATE_SUFFIX_RULES = `"
        + "\n".join(private)
        + "`;\n"
    )
    OUT.write_text(text, encoding="utf-8")
    print(f"wrote {OUT.name}: {len(icann)} ICANN rules, {len(private)} private rules, from {PINNED['commit']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
