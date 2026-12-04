#!/usr/bin/env python3
"""Run the Leo tests of every Kalux program, and fail unless every test ran and passed.

For each program in PROGRAMS, in order:
  1. Copy programs/ into a new temporary folder (the programs point at each other with relative
     paths, so they are copied together), leaving out build output.
  2. If the program has a signer_tests/ folder, make a fresh throwaway Aleo account with
     `leo account new`, write its private key into a copy of each file there in place of
     OTHER_SIGNER_PRIVATE_KEY, and put the copies in the program's tests/. Those tests run as a
     signer that is not the admin, so they show the admin's functions refuse anyone else. The
     key exists only in the temporary folder, is never printed, and is deleted with the folder.
     No key is ever written into the repository (CLAUDE.md, K-05).
  3. Run `leo test` there and read its summary line ("N tests run: P passed, F failed"). The
     program fails unless F is 0, P is N, and N is the number of @test functions in its test
     files, so a test that silently stops running fails the run too.

Usage, from the repository root:
    python3 -I programs/run_tests.py [--leo PATH_TO_LEO] [program ...]

Standard library only. Leo 4.4.6 (`leo --version`).
"""
import argparse
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PROGRAMS = ["kalux_names_v1", "kalux_letters_v1", "kalux_jobs_v1"]
PLACEHOLDER = "OTHER_SIGNER_PRIVATE_KEY"
ANSI = re.compile(r"\x1b\[[0-9;]*m")
KEYLIKE = re.compile(r"APrivateKey1[1-9A-HJ-NP-Za-km-z]+")
SUMMARY = re.compile(r"(\d+) tests? run: (\d+) passed, (\d+) failed")
TEST_FN = re.compile(r"^\s*@test\b", re.M)


def clean(text: str) -> str:
    """Leo's output without colour codes, and with anything shaped like a private key hidden."""
    return KEYLIKE.sub("<private key>", ANSI.sub("", text))


def make_key(leo: str, folder: Path) -> str:
    """A fresh throwaway account's private key, read from the .env file `leo account new -w` writes."""
    folder.mkdir()
    subprocess.run(
        [leo, "account", "new", "-w"], cwd=folder, check=True,
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    env = folder / ".env"
    key = ""
    for line in env.read_text().splitlines():
        if line.startswith("PRIVATE_KEY="):
            key = line.split("=", 1)[1].strip()
    env.unlink()
    if not KEYLIKE.fullmatch(key):
        raise RuntimeError("leo account new did not write a private key")
    return key


def run_one(leo: str, name: str) -> bool:
    with tempfile.TemporaryDirectory(prefix="kalux-leo-") as tmp:
        tmp_path = Path(tmp)
        copy = tmp_path / "programs"
        shutil.copytree(ROOT, copy, ignore=shutil.ignore_patterns("build", "outputs", "__pycache__"))
        program = copy / name
        tests = program / "tests"
        signer_tests = program / "signer_tests"
        if signer_tests.is_dir():
            key = make_key(leo, tmp_path / "account")
            for src in sorted(signer_tests.glob("*.leo")):
                text = src.read_text()
                if PLACEHOLDER not in text:
                    print(f"{name}: {src.name} has no {PLACEHOLDER}")
                    return False
                (tests / src.name).write_text(text.replace(PLACEHOLDER, key))
            shutil.rmtree(signer_tests)
        expected = sum(len(TEST_FN.findall(p.read_text())) for p in tests.glob("*.leo"))
        result = subprocess.run([leo, "test"], cwd=program, capture_output=True, text=True)
        output = clean(result.stdout + result.stderr)
        print(f"===== {name}: leo test =====")
        for line in output.splitlines():
            if line.strip() and "No network specified" not in line and "No endpoint specified" not in line:
                print(line)
        found = SUMMARY.findall(output)
        if not found:
            print(f"{name}: FAIL - leo test reported no tests run (exit code {result.returncode})")
            return False
        ran, passed, failed = (int(x) for x in found[-1])
        if result.returncode != 0 or failed != 0 or passed != ran or ran != expected:
            print(f"{name}: FAIL - {ran} run, {passed} passed, {failed} failed, {expected} expected"
                  f" (exit code {result.returncode})")
            return False
        print(f"{name}: PASS - {ran} tests run, {passed} passed, 0 failed")
        return True


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--leo", default="leo", help="path to the leo binary (default: leo on PATH)")
    parser.add_argument("programs", nargs="*", default=PROGRAMS)
    args = parser.parse_args()
    version = subprocess.run([args.leo, "--version"], capture_output=True, text=True).stdout.strip()
    if not version.startswith("leo 4.4.6"):
        print(f"expected leo 4.4.6, found: {version or 'nothing'}")
        return 1
    results = {name: run_one(args.leo, name) for name in args.programs}
    for name, ok in results.items():
        print(f"{name}: {'PASS' if ok else 'FAIL'}")
    return 0 if all(results.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
