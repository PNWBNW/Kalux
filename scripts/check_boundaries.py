#!/usr/bin/env python3
"""Fail the build when a package reaches past its layer (CLAUDE.md, rules K-02, K-07, K-08, K-09).

The layers, lowest first: crypto, then vault and core, then chain, then wallet, then the app.
  - crypto, vault and core never touch the network: no fetch, XMLHttpRequest or WebSocket.
  - crypto, vault and core never import chain or wallet; chain never imports wallet.
  - Only vault opens IndexedDB. localStorage and sessionStorage are used only in the files
    listed in ALLOWED_STORAGE (small display preferences, never account data).
  - Only wallet imports the Shield adapter packages.
  - Nothing imports from Hewn: no "@pnw/" import and no path that leaves the repository.

Test files (*.test.ts, *.test.tsx) are read too, except for the network rule.
Standard library only. Run from the repository root: python3 -I scripts/check_boundaries.py
"""
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NETWORK = re.compile(r"\b(?:fetch\s*\(|XMLHttpRequest\b|new\s+WebSocket\b|navigator\.sendBeacon\b)")
IMPORT = re.compile(r"""(?:from\s+|import\s*\(\s*|require\s*\(\s*)["']([^"']+)["']""")
STORAGE = re.compile(r"\b(?:localStorage|sessionStorage)\b")
INDEXED_DB = re.compile(r"\bindexedDB\b")
ADAPTER = re.compile(r"^@provablehq/aleo-(?:wallet-|types)")

OFFLINE = ("packages/crypto/", "packages/vault/", "packages/core/")
MAY_NOT_IMPORT = {
    "packages/crypto/": ("@kalux/vault", "@kalux/core", "@kalux/chain", "@kalux/wallet"),
    "packages/vault/": ("@kalux/core", "@kalux/chain", "@kalux/wallet"),
    "packages/core/": ("@kalux/vault", "@kalux/chain", "@kalux/wallet"),
    "packages/chain/": ("@kalux/wallet", "@kalux/vault"),
    "packages/wallet/": ("@kalux/vault", "@kalux/core"),
}
# Files that may use localStorage or sessionStorage, each with what it keeps there.
ALLOWED_STORAGE = {
    "app/src/components/theme/theme.ts": "the light or dark choice",
}


def source_files() -> list[str]:
    out = subprocess.run(
        ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "app/src", "packages"],
        cwd=ROOT, capture_output=True, check=True,
    )
    return [p for p in out.stdout.decode().split("\0") if p.endswith((".ts", ".tsx", ".mts", ".mjs"))]


def main() -> int:
    problems = []
    files = source_files()
    for rel in files:
        path = ROOT / rel
        if not path.is_file():
            continue
        text = path.read_text("utf-8", "replace")
        is_test = ".test." in rel
        code = "\n".join(line for line in text.splitlines() if not line.lstrip().startswith(("//", "*", "/*")))
        if rel.startswith(OFFLINE) and not is_test and NETWORK.search(code):
            problems.append(f"{rel}: reaches the network (crypto, vault and core never do)")
        for target in IMPORT.findall(code):
            if target.startswith("@pnw/") or "/pnw/" in target or "/hewn/" in target:
                problems.append(f"{rel}: imports from Hewn ({target}); Kalux stands alone")
            for layer, banned in MAY_NOT_IMPORT.items():
                if rel.startswith(layer) and any(target == b or target.startswith(b + "/") for b in banned):
                    problems.append(f"{rel}: imports {target}, which is above its layer")
            if ADAPTER.match(target) and not rel.startswith("packages/wallet/"):
                problems.append(f"{rel}: imports the wallet adapter ({target}); only packages/wallet may")
        if STORAGE.search(code) and rel not in ALLOWED_STORAGE and not is_test:
            problems.append(f"{rel}: uses localStorage or sessionStorage (add it to ALLOWED_STORAGE with what it keeps, or use the vault)")
        if INDEXED_DB.search(code) and not rel.startswith("packages/vault/") and not is_test:
            problems.append(f"{rel}: opens IndexedDB; only packages/vault may")
    if problems:
        print("boundaries: FAIL", file=sys.stderr)
        for p in problems:
            print(f"  - {p}", file=sys.stderr)
        return 1
    print(f"boundaries: PASS - {len(files)} source files")
    return 0


if __name__ == "__main__":
    sys.exit(main())
