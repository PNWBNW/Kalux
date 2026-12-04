#!/usr/bin/env python3
"""Run the Leo tests of every Kalux program, and fail unless every test ran and passed.

Each program is tested in up to two passes, each in a new temporary copy of programs/ (the
programs point at each other with relative paths, so they are copied together, without build
output). In both passes the constructor's `@admin(address = "...")` is set, in the copy only, to
DEV_ADDRESS, the public address of the development account `leo test` signs with and deploys
from, so the tests run whatever admin address is committed.

  1. As deployed: the program as committed, with tests/ and, if the program has one,
     signer_tests/. For signer_tests/, a fresh throwaway Aleo account is made with
     `leo account new` and its private key written in place of OTHER_SIGNER_PRIVATE_KEY in a copy
     of each file there. The key exists only in the temporary folder, is never printed, and is
     deleted with the folder. No key is ever written into the repository (CLAUDE.md, K-05).
  2. The admin's functions, if the program has admin_tests/: the admin check in each admin
     function reads the caller (`let admin_caller: address = std::ctx::caller();`), and every call
     in `leo test` comes from a test program, so the check refuses them all. In this pass the copy
     reads the signer there instead (`std::ctx::signer()`), which in `leo test` is the program's
     owner, and only admin_tests/ runs. The runner fails unless it finds that exact line, and
     the check that uses it, exactly ADMIN_FUNCTIONS[program] times.

For each pass it runs `leo test` and reads the summary line ("N tests run: P passed, F failed").
A pass fails unless F is 0, P is N, and N is the number of @test functions in the files it ran,
so a test that silently stops running fails the run too.

With --release it also fails while any program's @admin address is still DEV_ADDRESS: run it so
before deploying (programs/README.md, "Before deploying").

Usage, from the repository root:
    python3 -I programs/run_tests.py [--leo PATH_TO_LEO] [--release] [program ...]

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
# The public address of the development account `leo test` uses by default. Public: it is printed
# in Leo's own documentation, so it must never administer a deployed program.
DEV_ADDRESS = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px"
ADMIN_ANNOTATION = re.compile(r'@admin\(address = "(aleo1[a-z0-9]+)"\)')
ADMIN_LINE = "let admin_caller: address = std::ctx::caller();"
ADMIN_LINE_TEST = "let admin_caller: address = std::ctx::signer();"
ADMIN_CHECK = "assert_eq(admin_caller, std::ctx::program_owner());"
# How many admin functions each program has; each holds ADMIN_LINE and ADMIN_CHECK once.
ADMIN_FUNCTIONS = {"kalux_names_v1": 5, "kalux_letters_v1": 0, "kalux_jobs_v1": 3}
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


def admin_address(name: str) -> str:
    """The address in a program's one @admin annotation."""
    found = ADMIN_ANNOTATION.findall((ROOT / name / "src" / "main.leo").read_text())
    if len(found) != 1:
        raise RuntimeError(f"{name}: expected one @admin(address = ...) annotation, found {len(found)}")
    return found[0]


def copy_programs(tmp_path: Path) -> Path:
    """A copy of programs/ whose @admin annotations all name DEV_ADDRESS."""
    copy = tmp_path / "programs"
    shutil.copytree(ROOT, copy, ignore=shutil.ignore_patterns("build", "outputs", "__pycache__"))
    for name in PROGRAMS:
        main = copy / name / "src" / "main.leo"
        main.write_text(ADMIN_ANNOTATION.sub(f'@admin(address = "{DEV_ADDRESS}")', main.read_text()))
    return copy


def leo_test(leo: str, label: str, program: Path) -> bool:
    """Run `leo test` in `program` and check its summary against the @test lines in tests/."""
    expected = sum(len(TEST_FN.findall(p.read_text())) for p in (program / "tests").glob("*.leo"))
    result = subprocess.run([leo, "test"], cwd=program, capture_output=True, text=True)
    output = clean(result.stdout + result.stderr)
    print(f"===== {label}: leo test =====")
    for line in output.splitlines():
        if line.strip() and "No network specified" not in line and "No endpoint specified" not in line:
            print(line)
    found = SUMMARY.findall(output)
    if not found:
        print(f"{label}: FAIL - leo test reported no tests run (exit code {result.returncode})")
        return False
    ran, passed, failed = (int(x) for x in found[-1])
    if result.returncode != 0 or failed != 0 or passed != ran or ran != expected:
        print(f"{label}: FAIL - {ran} run, {passed} passed, {failed} failed, {expected} expected"
              f" (exit code {result.returncode})")
        return False
    print(f"{label}: PASS - {ran} tests run, {passed} passed, 0 failed")
    return True


def check_admin_lines(name: str, text: str) -> bool:
    """True when the program holds the admin check exactly once per admin function."""
    want = ADMIN_FUNCTIONS[name]
    lines, checks = text.count(ADMIN_LINE), text.count(ADMIN_CHECK)
    if lines != want or checks != want or ADMIN_LINE_TEST in text:
        print(f"{name}: FAIL - expected the admin check in {want} functions, found {lines} caller"
              f" lines and {checks} checks")
        return False
    return True


def run_deployed(leo: str, name: str) -> bool:
    with tempfile.TemporaryDirectory(prefix="kalux-leo-") as tmp:
        tmp_path = Path(tmp)
        program = copy_programs(tmp_path) / name
        if not check_admin_lines(name, (program / "src" / "main.leo").read_text()):
            return False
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
        return leo_test(leo, f"{name} (as deployed)", program)


def run_admin(leo: str, name: str) -> bool:
    with tempfile.TemporaryDirectory(prefix="kalux-leo-") as tmp:
        program = copy_programs(Path(tmp)) / name
        main = program / "src" / "main.leo"
        text = main.read_text()
        if not check_admin_lines(name, text):
            return False
        main.write_text(text.replace(ADMIN_LINE, ADMIN_LINE_TEST))
        tests = program / "tests"
        for old in tests.glob("*.leo"):
            old.unlink()
        for src in sorted((program / "admin_tests").glob("*.leo")):
            shutil.copy(src, tests / src.name)
        return leo_test(leo, f"{name} (admin functions)", program)


def run_one(leo: str, name: str) -> bool:
    ok = run_deployed(leo, name)
    if (ROOT / name / "admin_tests").is_dir():
        ok = run_admin(leo, name) and ok
    elif ADMIN_FUNCTIONS[name]:
        print(f"{name}: FAIL - it has admin functions and no admin_tests/")
        ok = False
    return ok


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--leo", default="leo", help="path to the leo binary (default: leo on PATH)")
    parser.add_argument("--release", action="store_true",
                        help="also fail while the admin address is the development account's")
    parser.add_argument("programs", nargs="*", default=PROGRAMS)
    args = parser.parse_args()
    unknown = [name for name in args.programs if name not in PROGRAMS]
    if unknown:
        print(f"unknown programs: {unknown}; known: {PROGRAMS}")
        return 1
    version = subprocess.run([args.leo, "--version"], capture_output=True, text=True).stdout.strip()
    if not version.startswith("leo 4.4.6"):
        print(f"expected leo 4.4.6, found: {version or 'nothing'}")
        return 1
    try:
        admins = {name: admin_address(name) for name in PROGRAMS}
    except RuntimeError as error:
        print(error)
        return 1
    if len(set(admins.values())) != 1:
        print(f"the programs name different admin addresses: {admins}")
        return 1
    admin = next(iter(admins.values()))
    if admin == DEV_ADDRESS:
        print("admin address: the development account's (a placeholder; not for deploying)")
        if args.release:
            print("FAIL - --release: choose the admin address first (programs/README.md, Before deploying)")
            return 1
    else:
        print(f"admin address: {admin} (the tests run with the development account's in its place)")
    results = {name: run_one(args.leo, name) for name in args.programs}
    for name, ok in results.items():
        print(f"{name}: {'PASS' if ok else 'FAIL'}")
    return 0 if all(results.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
