#!/usr/bin/env python3
"""Run the Leo tests of every Kalux program, and fail unless every test ran and passed.

Each program is tested in up to two passes, each in a new temporary copy of programs/ (the
programs point at each other with relative paths, so they are copied together, without build
output). In both passes the constructor's `@admin(address = "...")` is set, in the copy only, to
DEV_ADDRESS, the public address of the development account `leo test` signs with and deploys
from, so the tests run whatever admin address is committed.

kalux_names_v1's `register` refuses every name until the admin opens registration
(`open_registration`), and in `leo test` no admin function can be reached (below). So in every
copy but one, the one line GATE_LINE in kalux_names_v1 reads its unset value as open
(GATE_OPEN), and the tests that register names run. The one exception is kalux_names_v1's own
admin pass: there the gate is as committed, and admin_tests/ checks that `register` is refused
until `open_registration` runs. The runner fails unless it finds GATE_LINE exactly once.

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

  3. A hello called directly, if the program has hello_tests/ (kalux_letters_v1): `hello`
     refuses any caller but the signer (`assert_eq(std::ctx::caller(), signer);`, HELLO_LINE), and
     every call in `leo test` comes from a test program, so as deployed every hello is refused
     (tests/ checks that, through programs in the middle too). In this pass the copy lets the test
     programs in hello_tests/ call as well (HELLO_STAND_IN), so they stand in for the signing
     account, and only hello_tests/ runs; any other program in the middle is still refused. A
     file there with OTHER_SIGNER_PRIVATE_KEY gets a throwaway key, as in pass 1. The runner
     fails unless it finds HELLO_LINE exactly once.
  4. Run directly, for kalux_letters_v1: `leo run` (no proof, no network) on the committed program,
     with no line changed: `hello` called directly must give two records naming the development
     account, which signs, as `from`; and kalux_party_claim's `claim`, a third-party program that
     calls `hello` with bytes of its own, must be refused by the caller check.
  5. The markers' and holders' functions, if the program has marker_tests/ (kalux_marks_v1):
     `mark` and `unmark` read their caller in one line (MARKER_LINE) and require it to be the
     signer (MARKER_CHECK), and `accept_mark` requires its caller to be the signer (HOLDER_CHECK),
     so as deployed every call from a test program is refused. In this pass the copy changes
     those lines only: MARKER_LINE reads the signer when the caller is one of the test programs
     of marker_tests/ (so this test program's calls are the development account's, the admin's),
     MARKER_CHECK also lets kalux_party_marks and kalux_party_marks_two through (two marker
     accounts that are not the admin), and HOLDER_CHECK also lets the test programs and those two
     through (holder accounts). The admin check reads the signer in kalux_names_v1's copy, as in
     pass 2, so the tests can call `reserve_for`; in the program itself it reads the signer only
     when the caller is one of the test programs (ADMIN_LINE_MARKER), so the tests can add and
     retire markers, and an admin call sent through kalux_party_marks keeps that program as its
     caller and must be refused by the admin check, with a marker in place. Only
     marker_tests/ runs; a file there with OTHER_SIGNER_PRIVATE_KEY gets a throwaway key, as in
     pass 1. The runner fails unless it finds MARKER_LINE and MARKER_CHECK exactly
     MARKER_FUNCTIONS[program] times and HOLDER_CHECK exactly once. kalux_marks_v1's admin pass
     also swaps kalux_names_v1's admin line, so its admin tests can call names' admin functions.
  6. Run directly, for kalux_marks_v1: `leo run` (no proof, no network, no on-chain part) on the
     committed program, with no line changed: `mark`, `unmark` and `accept_mark` called directly
     by the development account must pass their circuits, and the same three called through
     kalux_party_marks must be refused by the caller check (HELLO_REFUSED); `drop_mark`, which
     takes any caller, must pass through kalux_party_marks, so the party itself is not what
     refuses.
  7. A mark at its expiry, if the program has expiry_tests/ (kalux_marks_v1): a test is one
     transaction at one height, so no test can wait for a mark to expire. This pass is pass 5
     with one more line changed in the copy: DAY_LINE becomes DAY_ZERO, a day of 0 blocks, so
     every mark expires at the height it is made (`expires_at` equals `marked_at`). Only
     expiry_tests/ runs: what `mark`, `accept_mark`, `unmark` and `drop_mark` do with a mark at
     its `expires_at`. The runner fails unless it finds DAY_LINE exactly once.
  8. For a program in DIRECT_FUNCTIONS (kalux_reviews_v1), whose functions a person signs each
     take only a direct call (`assert_eq(std::ctx::caller(), std::ctx::signer());`, DIRECT_LINE):
     as deployed (tests/, signer_tests/); called directly (direct_tests/), against a copy in which
     that line also lets the folder's test programs and DIRECT_ACCOUNTS[program] call
     (DIRECT_STAND_IN); its admin functions the same way (admin_tests/), with the admin check also
     reading the signer; and `leo run` of DIRECT_RUN's function on the committed program, directly
     (it must work) and through a program in the middle (refused by the caller check). The runner
     fails unless it finds DIRECT_LINE exactly DIRECT_FUNCTIONS[program] times. `leo run` also
     prints what a call hands to its on-chain code, which `leo test` cannot read: for each call in
     DIRECT_PUBLIC the runner fails unless those arguments are the ones written there and the
     record's private value named there is not among them.
  9. Called by the signer, if the program has direct_tests/ (kalux_credentials_v1): `issue` and
     `revoke` refuse any caller but the signer (`assert_eq(issuer, std::ctx::signer());`,
     SIGNER_LINE, once in each), so as deployed every call from `leo test` is refused (tests/
     checks that). In this pass the copy lets the test programs of direct_tests/ and
     SIGNER_STAND_INS call as well (SIGNER_STAND_IN), so they stand in for two signing accounts,
     and only direct_tests/ runs; SIGNER_MIDDLE, a program in the middle, is never let through.
     Then `leo run` on the committed program, no line changed: `issue` and `revoke` called
     directly must pass their circuit with the signer as `issuer`, and SIGNER_MIDDLE's `issue`
     and `revoke` must be refused by the caller check. The runner fails unless it finds
     SIGNER_LINE exactly SIGNER_LINES times.
  10. An opportunity posted directly, for kalux_opportunities_v1: `post` and `update` refuse any
     caller but the signer (POSTER_LINE, once in each), so as deployed every post from a test
     program is refused (tests/ checks that, through kalux_party_opportunities too). In a pass of
     its own the copy lets the test programs of direct_tests/ and kalux_party_opportunities call
     as well (POSTER_STAND_IN): they stand in for two signing accounts, and only direct_tests/
     runs; a file there with OTHER_SIGNER_PRIVATE_KEY gets a throwaway key, as in pass 1. The
     admin pass (2) gets the same stand-in for the test programs of admin_tests/, since its tests
     post before the admin acts, and there kalux_names_v1's admin check reads the signer too, so
     a test can reserve a name. Then `leo run` on the committed program, no line changed: `post`
     and `update` called directly must run and name the development account, which signs, as the
     poster; and the same calls through kalux_party_opportunities must be refused by the caller
     check. The runner fails unless it finds POSTER_LINE exactly POSTER_FUNCTIONS times.
     One file of its admin_tests/ has OTHER_SIGNER_PRIVATE_KEY and gets a throwaway key in the
     admin pass, where the admin check reads the signer: a signer who is not the owner must be
     refused there, beside the same calls signed by the owner, which work.
  11. Time passed, for kalux_opportunities_v1: every call of a test lands at one block height, so
     no test can wait for an opportunity to expire or for a released name's hold to end. Each file
     of time_tests/ (exactly the files TIME_TESTS names) runs alone against a copy with the
     stand-in of pass 10 and the one line TIME_TESTS gives for it changed: for the expiry file,
     kalux_opportunities_v1's day has no blocks, so an opportunity expires at the height it was
     posted at; for the moved-name file, kalux_names_v1's release hold is 0 blocks, so the second
     account can register a name the first just released. The runner fails unless it finds each
     of those lines exactly once.

For each pass it runs `leo test` and reads the summary line ("N tests run: P passed, F failed").
A pass fails unless F is 0, P is N, and N is the number of @test functions in the files it ran,
so a test that silently stops running fails the run too.

It fails unless every @admin annotation names ADMIN_ADDRESS, the admin address Joshua gave
on 2026-12-04, so a change that puts DEV_ADDRESS (or any other address) back fails CI. --release
is accepted for the commands already written down; the check runs without it too.

It fails unless the folders of programs/ that hold a program.json are exactly PROGRAMS, so a new
program nobody added to the list is not skipped in silence.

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
PROGRAMS += ["kalux_listings_v1", "kalux_requests_v1", "kalux_cards_v1"]
PROGRAMS += ["kalux_opportunities_v1"]
PROGRAMS += ["kalux_marks_v1"]
PROGRAMS += ["kalux_reviews_v1"]
PROGRAMS += ["kalux_credentials_v1"]
PLACEHOLDER = "OTHER_SIGNER_PRIVATE_KEY"
# The public address of the development account `leo test` uses by default. Public: it is printed
# in Leo's own documentation, so it must never administer a deployed program.
DEV_ADDRESS = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px"
# The admin address of every Kalux program (Joshua's, given 2026-12-04; a public address). Every
# @admin annotation must name it.
ADMIN_ADDRESS = "aleo1z0hm7szzffq864307fvz3hc69xnyaqzy7dftdjcrf0lgnsc5my8sjuwd5z"
# kalux_names_v1's registration gate, and what it becomes in the copies that need names registered.
GATE_PROGRAM = "kalux_names_v1"
GATE_LINE = "assert(registration_open.get_or_use(0u8, false));"
GATE_OPEN = "assert(registration_open.get_or_use(0u8, true));"
ADMIN_ANNOTATION = re.compile(r'@admin\(address = "(aleo1[a-z0-9]+)"\)')
ADMIN_LINE = "let admin_caller: address = std::ctx::caller();"
ADMIN_LINE_TEST = "let admin_caller: address = std::ctx::signer();"
ADMIN_CHECK = "assert_eq(admin_caller, std::ctx::program_owner());"
# How many admin functions each program has; each holds ADMIN_LINE and ADMIN_CHECK once.
ADMIN_FUNCTIONS = {"kalux_names_v1": 6, "kalux_letters_v1": 0, "kalux_jobs_v1": 3}
ADMIN_FUNCTIONS |= {"kalux_listings_v1": 3, "kalux_requests_v1": 2, "kalux_cards_v1": 0}
ADMIN_FUNCTIONS |= {"kalux_opportunities_v1": 3}
ADMIN_FUNCTIONS |= {"kalux_marks_v1": 2}
ADMIN_FUNCTIONS |= {"kalux_reviews_v1": 3}
ADMIN_FUNCTIONS |= {"kalux_credentials_v1": 0}
# kalux_letters_v1's `hello` takes only a direct call from the signer; in pass 3 the copy also
# lets the test programs of hello_tests/ call (each `{program}` below is one of them).
HELLO_PROGRAM = "kalux_letters_v1"
HELLO_LINE = "assert_eq(std::ctx::caller(), signer);"
HELLO_STAND_IN = "assert(std::ctx::caller() == signer{programs});"
# kalux_marks_v1's marker and holder checks, and what pass 5 makes of them in the copy.
MARKER_FUNCTIONS = {"kalux_marks_v1": 2}
MARKER_LINE = "let marker_caller: address = std::ctx::caller();"
MARKER_LINE_TEST = "let marker_caller: address = ({tests}) ? std::ctx::signer() : std::ctx::caller();"
MARKER_CHECK = "assert_eq(marker_caller, std::ctx::signer());"
MARKER_STAND_IN = "assert(marker_caller == std::ctx::signer(){programs});"
HOLDER_CHECK = "assert_eq(holder, std::ctx::signer());"
HOLDER_STAND_IN = "assert(holder == std::ctx::signer(){programs});"
MARKER_PARTIES = ["kalux_party_marks", "kalux_party_marks_two"]
# Passes 5 and 7 read the admin's caller as the signer only for a call a test program makes itself.
ADMIN_LINE_MARKER = "let admin_caller: address = ({tests}) ? std::ctx::signer() : std::ctx::caller();"
# kalux_marks_v1's day in blocks, and the day of pass 7, in which a mark expires where it is made.
DAY_LINE = "const BLOCKS_PER_DAY: u32 = 28_800u32;"
DAY_ZERO = "const BLOCKS_PER_DAY: u32 = 0u32;"
TEST_PROGRAM = re.compile(r"^program (test_[a-z0-9_]+)\.aleo \{", re.M)
# Pass 4: who `leo run` signs as (the development account), and what it must print.
HELLO_RUN_TO = "aleo1ncruukxn5w0rk5hk657y8pheajyhzz2e757p08sc9cn2ygts0yzqjzs37e"
# The instruction the caller check compiles to; pass 4 requires the refusal to name it.
HELLO_REFUSED = "assert.eq self.caller self.signer"
# kalux_opportunities_v1's `post` and `update` take only a direct call from the signer; in pass 10
# and in its admin pass the copy also lets the pass's test programs and POSTER_PARTY call.
POSTER_PROGRAM = "kalux_opportunities_v1"
POSTER_LINE = "assert_eq(std::ctx::caller(), std::ctx::signer());"
POSTER_FUNCTIONS = 2
POSTER_STAND_IN = "assert(std::ctx::caller() == std::ctx::signer(){programs});"
POSTER_PARTY = "kalux_party_opportunities"
# Pass 11: each file of kalux_opportunities_v1's time_tests/, the program whose one line changes
# in its copy, that line as committed, and what it becomes.
TIME_TESTS = {
    "test_opportunities_expiry.leo": (
        POSTER_PROGRAM, "const BLOCKS_PER_DAY: u32 = 28_800u32;", "const BLOCKS_PER_DAY: u32 = 0u32;"),
    "test_opportunities_moved.leo": (
        GATE_PROGRAM, "const RELEASE_HOLD_BLOCKS: u32 = 365u32 * BLOCKS_PER_DAY;",
        "const RELEASE_HOLD_BLOCKS: u32 = 0u32;"),
}
# Programs whose functions a person signs take only a direct call from the signer: each such
# function holds DIRECT_LINE once, DIRECT_FUNCTIONS[program] in all. In the direct-call passes the
# copy lets the test programs of the folder being run, and the second accounts DIRECT_ACCOUNTS
# names, call as well (DIRECT_STAND_IN); any other program in the middle is still refused.
DIRECT_LINE = "assert_eq(std::ctx::caller(), std::ctx::signer());"
DIRECT_STAND_IN = "assert(std::ctx::caller() == std::ctx::signer(){programs});"
DIRECT_FUNCTIONS = {"kalux_reviews_v1": 6}
DIRECT_ACCOUNTS = {"kalux_reviews_v1": ["kalux_party_reviews"]}
# The direct `leo run` of each such program: a function, its arguments, the program in the middle
# that must be refused with the same arguments, and the lines the direct run must print.
DIRECT_RUN = {
    "kalux_reviews_v1": (
        "offer", [HELLO_RUN_TO, "1field", "403200u32", "[5field, 6field]"], "testing/kalux_relay_reviews",
        [f"owner: {HELLO_RUN_TO}.private,", f"business: {DEV_ADDRESS}.private,", f"owner: {DEV_ADDRESS}.private,"],
    ),
}
# What the calls that spend a record hand to their on-chain code, read from `leo run`: a function,
# its arguments (a record the development account owns first), a pattern its on-chain arguments
# must match, and a private value of the record that must not be among them. The records here
# carry a deadline of 403,201, which is no whole day; the group is any record's public nonce.
PUBLIC_NONCE = "1964693783992528309762663055627346911845307046230220948124293081173223104111group"
PUBLIC_OFFER = (f"{{ owner: {DEV_ADDRESS}.private, business: {HELLO_RUN_TO}.private, offer_id: 5field.private,"
                f" accept_by: 403201u32.private, about: [5field.private, 6field.private],"
                f" _nonce: {PUBLIC_NONCE}.public, _version: 1u8.public }}")
PUBLIC_TICKET = (f"{{ owner: {DEV_ADDRESS}.private, business: {HELLO_RUN_TO}.private, offer_id: 5field.private,"
                 f" job: 9field.private, accept_by: 403201u32.private,"
                 f" _nonce: {PUBLIC_NONCE}.public, _version: 1u8.public }}")
PUBLIC_TEXT = "{ length: 10u16, words: [" + ", ".join(["7field"] * 32) + "] }"
DIRECT_PUBLIC = {
    "kalux_reviews_v1": [
        ("accept", [PUBLIC_OFFER, "77field", "1200u32"], r"arguments: \[\s*1200u32\s*\]\s*\}", "403201"),
        ("review", [PUBLIC_TICKET, "4u8", "5u8", PUBLIC_TEXT, "1300u32"],
         rf"arguments: \[\s*1300u32,\s*9field,\s*{HELLO_RUN_TO},\s*4u8,\s*5u8,\s*\{{\s*length: 10u16,", "403201"),
    ],
}
ANSI = re.compile(r"\x1b\[[0-9;]*m")
KEYLIKE = re.compile(r"APrivateKey1[1-9A-HJ-NP-Za-km-z]+")
SUMMARY = re.compile(r"(\d+) tests? run: (\d+) passed, (\d+) failed")
TEST_FN = re.compile(r"^\s*@test\b", re.M)

# kalux_credentials_v1's `issue` and `revoke` take only a direct call from the signer (pass 9).
SIGNER_PROGRAM = "kalux_credentials_v1"
SIGNER_LINE = "assert_eq(issuer, std::ctx::signer());"
SIGNER_LINES = 2
SIGNER_STAND_IN = "assert(issuer == std::ctx::signer(){programs});"
# Programs in testing/ that stand in for a second signing account in pass 9, beside the test
# programs; and the program in the middle, which must never be one of them.
SIGNER_STAND_INS = ["kalux_party_issuer"]
SIGNER_MIDDLE = "kalux_party_credentials"
# What pass 9 runs with `leo run`, directly and through SIGNER_MIDDLE.
SIGNER_RUNS = [("issue", ["5field"]), ("revoke", ["5field", "3u8"])]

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

def copy_programs(tmp_path: Path, gate_open: bool = True) -> Path:
    """A copy of programs/ whose @admin annotations all name DEV_ADDRESS, and, with `gate_open`,
    whose kalux_names_v1 treats registration as open (GATE_LINE becomes GATE_OPEN)."""
    copy = tmp_path / "programs"
    shutil.copytree(ROOT, copy, ignore=shutil.ignore_patterns("build", "outputs", "__pycache__"))
    for name in PROGRAMS:
        main = copy / name / "src" / "main.leo"
        text = ADMIN_ANNOTATION.sub(f'@admin(address = "{DEV_ADDRESS}")', main.read_text())
        if name == GATE_PROGRAM:
            found = text.count(GATE_LINE)
            if found != 1 or GATE_OPEN in text:
                raise RuntimeError(f"{name}: expected the registration gate line once, found it {found} times")
            if gate_open:
                text = text.replace(GATE_LINE, GATE_OPEN)
        main.write_text(text)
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
        if name == HELLO_PROGRAM and not hello_line_once(name, (program / "src" / "main.leo").read_text()):
            return False
        if name in MARKER_FUNCTIONS and not check_marker_lines(name, (program / "src" / "main.leo").read_text()):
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
        # kalux_names_v1's own admin tests open registration themselves, so its gate stays shut.
        program = copy_programs(Path(tmp), gate_open=name != GATE_PROGRAM) / name
        main = program / "src" / "main.leo"
        text = main.read_text()
        if not check_admin_lines(name, text):
            return False
        main.write_text(text.replace(ADMIN_LINE, ADMIN_LINE_TEST))
        if name == POSTER_PROGRAM:
            # Its admin tests post before the admin acts, and two of them need a name reserved.
            if not poster_stand_in(name, main, program / "admin_tests"):
                return False
            names = program.parent / GATE_PROGRAM / "src" / "main.leo"
            names.write_text(names.read_text().replace(ADMIN_LINE, ADMIN_LINE_TEST))
        if name in MARKER_FUNCTIONS and not names_admin_by_signer(program.parent):
            return False
        tests = program / "tests"
        for old in tests.glob("*.leo"):
            old.unlink()
        for src in sorted((program / "admin_tests").glob("*.leo")):
            shutil.copy(src, tests / src.name)
        if name == POSTER_PROGRAM:
            # One of its files runs as a throwaway signer, whom the admin check must refuse: the
            # files are written again, with that key where a file has the placeholder.
            fill_signer(leo, program / "admin_tests", tests, Path(tmp))
        return leo_test(leo, f"{name} (admin functions)", program)

def hello_line_once(name: str, text: str) -> bool:
    """True when kalux_letters_v1 holds HELLO_LINE exactly once (and no stand-in)."""
    found = text.count(HELLO_LINE)
    if found != 1 or "assert(std::ctx::caller() == signer" in text:
        print(f"{name}: FAIL - expected the hello caller check once, found it {found} times")
        return False
    return True

def fill_signer(leo: str, folder: Path, dest: Path, tmp_path: Path) -> None:
    """Copies each .leo file of `folder` into `dest`, with a throwaway key where a file has the placeholder."""
    key = None
    for src in sorted(folder.glob("*.leo")):
        text = src.read_text()
        if PLACEHOLDER in text:
            if key is None:
                key = make_key(leo, tmp_path / f"account-{folder.name}")
            text = text.replace(PLACEHOLDER, key)
        (dest / src.name).write_text(text)

def run_hello(leo: str, name: str) -> bool:
    with tempfile.TemporaryDirectory(prefix="kalux-leo-") as tmp:
        tmp_path = Path(tmp)
        program = copy_programs(tmp_path) / name
        main = program / "src" / "main.leo"
        text = main.read_text()
        if not hello_line_once(name, text):
            return False
        hello_tests = program / "hello_tests"
        names = sorted({m for p in hello_tests.glob("*.leo") for m in TEST_PROGRAM.findall(p.read_text())})
        if not names:
            print(f"{name}: FAIL - hello_tests/ names no test program")
            return False
        allowed = "".join(f" || std::ctx::caller() == {n}.aleo" for n in names)
        main.write_text(text.replace(HELLO_LINE, HELLO_STAND_IN.format(programs=allowed)))
        tests = program / "tests"
        for old in tests.glob("*.leo"):
            old.unlink()
        fill_signer(leo, hello_tests, tests, tmp_path)
        return leo_test(leo, f"{name} (hello called directly)", program)

def leo_run(leo: str, folder: Path, args: list[str]) -> tuple[int, str]:
    result = subprocess.run([leo, "run", *args, "--offline"], cwd=folder, capture_output=True, text=True)
    return result.returncode, clean(result.stdout + result.stderr)

def run_direct(leo: str, name: str) -> bool:
    """Pass 4: the committed `hello`, unchanged, run directly and through a third-party program."""
    with tempfile.TemporaryDirectory(prefix="kalux-leo-") as tmp:
        copy = copy_programs(Path(tmp))
        program = copy / name
        if not hello_line_once(name, (program / "src" / "main.leo").read_text()):
            return False
        print(f"===== {name}: leo run =====")
        body = "[" + ", ".join(["1field"] * 256) + "]"
        code, out = leo_run(leo, program, ["hello", HELLO_RUN_TO, "[1field, 0field]", "10u16", body])
        froms = re.findall(r"^\s*from: (aleo1[a-z0-9]+)\.private,$", out, re.M)
        owners = re.findall(r"^\s*owner: (aleo1[a-z0-9]+)\.private,$", out, re.M)
        direct = code == 0 and froms == [DEV_ADDRESS, DEV_ADDRESS] and owners == [HELLO_RUN_TO, DEV_ADDRESS]
        print(f"hello called directly by the signer: {'two records, from the signer' if direct else 'FAIL'}"
              f" (exit code {code}, from {froms}, owners {owners})")
        code, out = leo_run(leo, copy / "testing" / "kalux_party_claim", ["claim", "5u64"])
        refused = code != 0 and HELLO_REFUSED in out and "from:" not in out
        print(f"hello called by a third-party program: {'refused by the caller check' if refused else 'FAIL'}"
              f" (exit code {code})")
        if not refused:
            print("\n".join(out.splitlines()[-6:]))
        ok = direct and refused
        print(f"{name} (run directly): {'PASS' if ok else 'FAIL'}")
        return ok

def direct_lines_once(name: str, text: str) -> bool:
    """True when the program holds DIRECT_LINE exactly DIRECT_FUNCTIONS[name] times (and no stand-in)."""
    want, found = DIRECT_FUNCTIONS[name], text.count(DIRECT_LINE)
    if found != want or "assert(std::ctx::caller() == std::ctx::signer()" in text:
        print(f"{name}: FAIL - expected the direct-call check in {want} functions, found it {found} times")
        return False
    return True

def run_stand_in(leo: str, name: str, folder: str, admin: bool) -> bool:
    """`leo test` on `folder` (direct_tests/ or admin_tests/) against a copy in which DIRECT_LINE
    also lets that folder's test programs and DIRECT_ACCOUNTS[name] call, and, with `admin`, the
    admin check reads the signer (as in run_admin). A file with OTHER_SIGNER_PRIVATE_KEY gets a
    throwaway key."""
    with tempfile.TemporaryDirectory(prefix="kalux-leo-") as tmp:
        tmp_path = Path(tmp)
        program = copy_programs(tmp_path) / name
        main = program / "src" / "main.leo"
        text = main.read_text()
        if not check_admin_lines(name, text) or not direct_lines_once(name, text):
            return False
        source = program / folder
        names = sorted({m for p in source.glob("*.leo") for m in TEST_PROGRAM.findall(p.read_text())})
        if not names:
            print(f"{name}: FAIL - {folder}/ names no test program")
            return False
        allowed = "".join(f" || std::ctx::caller() == {n}.aleo" for n in names + DIRECT_ACCOUNTS[name])
        text = text.replace(DIRECT_LINE, DIRECT_STAND_IN.format(programs=allowed))
        if admin:
            text = text.replace(ADMIN_LINE, ADMIN_LINE_TEST)
        main.write_text(text)
        tests = program / "tests"
        for old in tests.glob("*.leo"):
            old.unlink()
        fill_signer(leo, source, tests, tmp_path)
        what = "admin functions, called directly" if admin else "called directly"
        return leo_test(leo, f"{name} ({what})", program)

def run_direct_leo(leo: str, name: str) -> bool:
    """The committed program, unchanged, run with `leo run`: DIRECT_RUN's function called directly
    by the development account works, and the same call through a program in the middle is
    refused by the direct-call check."""
    function, args, middle, expect = DIRECT_RUN[name]
    with tempfile.TemporaryDirectory(prefix="kalux-leo-") as tmp:
        copy = copy_programs(Path(tmp))
        if not direct_lines_once(name, (copy / name / "src" / "main.leo").read_text()):
            return False
        print(f"===== {name}: leo run =====")
        code, out = leo_run(leo, copy / name, [function, *args])
        direct = code == 0 and all(line in out for line in expect)
        print(f"{function} called directly by the signer: {'works' if direct else 'FAIL'} (exit code {code})")
        if not direct:
            print("\n".join(out.splitlines()[-12:]))
        code, out = leo_run(leo, copy / middle, [function, *args])
        refused = code != 0 and HELLO_REFUSED in out
        print(f"{function} through a program in the middle: {'refused by the caller check' if refused else 'FAIL'}"
              f" (exit code {code})")
        if not refused:
            print("\n".join(out.splitlines()[-6:]))
        ok = direct and refused
        for function, args, pattern, private in DIRECT_PUBLIC.get(name, []):
            ok = public_arguments(leo, copy / name, function, args, pattern, private) and ok
        print(f"{name} (run directly): {'PASS' if ok else 'FAIL'}")
        return ok

def public_arguments(leo: str, folder: Path, function: str, args: list[str], pattern: str, private: str) -> bool:
    """True when `leo run` of `function` works and the arguments it prints for the on-chain code
    match `pattern` and hold no `private`."""
    code, out = leo_run(leo, folder, [function, *args])
    marker = f"function_name: {function},"
    tail = out.split(marker, 1)[1] if marker in out else ""
    good = code == 0 and re.match(r"\s*" + pattern, tail) is not None and private not in tail
    print(f"{function}'s on-chain arguments: {'as written, nothing private among them' if good else 'FAIL'}"
          f" (exit code {code})")
    if not good:
        print("\n".join((tail or out).splitlines()[:12]))
    return good

def run_direct_program(leo: str, name: str) -> bool:
    """Every pass of a program in DIRECT_FUNCTIONS: as deployed (tests/ and signer_tests/, where
    every call the tests make through a program is refused), called directly (direct_tests/),
    the admin's functions called directly (admin_tests/, when it has admin functions), and `leo run`."""
    ok = direct_lines_once(name, (ROOT / name / "src" / "main.leo").read_text())
    ok = run_deployed(leo, name) and ok
    ok = run_stand_in(leo, name, "direct_tests", admin=False) and ok
    if ADMIN_FUNCTIONS[name]:
        ok = run_stand_in(leo, name, "admin_tests", admin=True) and ok
    return run_direct_leo(leo, name) and ok

def signer_lines_ok(name: str, text: str) -> bool:
    """True when the program holds SIGNER_LINE exactly SIGNER_LINES times (and no stand-in)."""
    found = text.count(SIGNER_LINE)
    if found != SIGNER_LINES or "assert(issuer == std::ctx::signer()" in text:
        print(f"{name}: FAIL - expected the signer check {SIGNER_LINES} times, found it {found} times")
        return False
    return True

def run_signer(leo: str, name: str) -> bool:
    """Pass 9, first half: direct_tests/ against a copy whose signer check lets the stand-ins call."""
    with tempfile.TemporaryDirectory(prefix="kalux-leo-") as tmp:
        tmp_path = Path(tmp)
        program = copy_programs(tmp_path) / name
        main = program / "src" / "main.leo"
        text = main.read_text()
        if not signer_lines_ok(name, text):
            return False
        direct_tests = program / "direct_tests"
        names = sorted({m for p in direct_tests.glob("*.leo") for m in TEST_PROGRAM.findall(p.read_text())})
        if not names:
            print(f"{name}: FAIL - direct_tests/ names no test program")
            return False
        names += SIGNER_STAND_INS
        if SIGNER_MIDDLE in names:
            print(f"{name}: FAIL - {SIGNER_MIDDLE} must never stand in for a signer")
            return False
        allowed = "".join(f" || issuer == {n}.aleo" for n in names)
        main.write_text(text.replace(SIGNER_LINE, SIGNER_STAND_IN.format(programs=allowed)))
        tests = program / "tests"
        for old in tests.glob("*.leo"):
            old.unlink()
        fill_signer(leo, direct_tests, tests, tmp_path)
        return leo_test(leo, f"{name} (called by the signer)", program)

def run_signer_direct(leo: str, name: str) -> bool:
    """Pass 9, second half: the committed caller check, unchanged, run directly and through
    SIGNER_MIDDLE with `leo run` (the circuit only; no on-chain code runs)."""
    with tempfile.TemporaryDirectory(prefix="kalux-leo-") as tmp:
        copy = copy_programs(Path(tmp))
        program = copy / name
        if not signer_lines_ok(name, (program / "src" / "main.leo").read_text()):
            return False
        print(f"===== {name}: leo run =====")
        ok = True
        for function, inputs in SIGNER_RUNS:
            code, out = leo_run(leo, program, [function, *inputs])
            issuers = re.findall(r"^\s*issuer: (aleo1[a-z0-9]+),?$", out, re.M)
            direct = code == 0 and issuers == [DEV_ADDRESS]
            print(f"{function} called directly by the signer: {'accepted, issuer is the signer' if direct else 'FAIL'}"
                  f" (exit code {code}, issuer {issuers})")
            code, out = leo_run(leo, copy / "testing" / SIGNER_MIDDLE, [function, *inputs])
            refused = code != 0 and HELLO_REFUSED in out
            print(f"{function} called through {SIGNER_MIDDLE}: {'refused by the caller check' if refused else 'FAIL'}"
                  f" (exit code {code})")
            if not refused:
                print("\n".join(out.splitlines()[-6:]))
            ok = ok and direct and refused
        print(f"{name} (run directly): {'PASS' if ok else 'FAIL'}")
        return ok


def check_marker_lines(name: str, text: str) -> bool:
    """True when the program holds MARKER_LINE and MARKER_CHECK once per marker function, and
    HOLDER_CHECK once (no stand-in)."""
    want = MARKER_FUNCTIONS[name]
    lines, checks, holder = text.count(MARKER_LINE), text.count(MARKER_CHECK), text.count(HOLDER_CHECK)
    if lines != want or checks != want or holder != 1 or "? std::ctx::signer()" in text:
        print(f"{name}: FAIL - expected the marker check in {want} functions and the holder check once,"
              f" found {lines} caller lines, {checks} checks and {holder} holder checks")
        return False
    return True


def names_admin_by_signer(copy: Path) -> bool:
    """In a copy of programs/, makes kalux_names_v1's admin check read the signer (as pass 2 does
    for the program under test), so a test of another program can call `reserve_for`."""
    main = copy / GATE_PROGRAM / "src" / "main.leo"
    text = main.read_text()
    if not check_admin_lines(GATE_PROGRAM, text):
        return False
    main.write_text(text.replace(ADMIN_LINE, ADMIN_LINE_TEST))
    return True


def run_marker(leo: str, name: str, expiry: bool = False) -> bool:
    """Pass 5: marker_tests/ against a copy whose marker, holder and admin checks let the test
    programs and the two parties stand in for accounts (module docstring). With `expiry`, pass 7:
    expiry_tests/ against the same copy with a day of 0 blocks."""
    folder, label = ("expiry_tests", "a mark at its expiry") if expiry else ("marker_tests", "markers and holders")
    with tempfile.TemporaryDirectory(prefix="kalux-leo-") as tmp:
        tmp_path = Path(tmp)
        copy = copy_programs(tmp_path)
        program = copy / name
        main = program / "src" / "main.leo"
        text = main.read_text()
        if not check_admin_lines(name, text) or not check_marker_lines(name, text):
            return False
        marker_tests = program / folder
        tests = sorted({m for p in marker_tests.glob("*.leo") for m in TEST_PROGRAM.findall(p.read_text())})
        if not tests:
            print(f"{name}: FAIL - {folder}/ names no test program")
            return False
        is_test = " || ".join(f"std::ctx::caller() == {n}.aleo" for n in tests)
        parties = "".join(f" || marker_caller == {n}.aleo" for n in MARKER_PARTIES)
        holders = "".join(f" || holder == {n}.aleo" for n in tests + MARKER_PARTIES)
        text = text.replace(ADMIN_LINE, ADMIN_LINE_MARKER.format(tests=is_test))
        text = text.replace(MARKER_LINE, MARKER_LINE_TEST.format(tests=is_test))
        text = text.replace(MARKER_CHECK, MARKER_STAND_IN.format(programs=parties))
        text = text.replace(HOLDER_CHECK, HOLDER_STAND_IN.format(programs=holders))
        if expiry:
            found = text.count(DAY_LINE)
            if found != 1 or DAY_ZERO in text:
                print(f"{name}: FAIL - expected the day's length in one line, found it {found} times")
                return False
            text = text.replace(DAY_LINE, DAY_ZERO)
        main.write_text(text)
        if not names_admin_by_signer(copy):
            return False
        for old in (program / "tests").glob("*.leo"):
            old.unlink()
        fill_signer(leo, marker_tests, program / "tests", tmp_path)
        return leo_test(leo, f"{name} ({label})", program)


def run_marks_direct(leo: str, name: str) -> bool:
    """Pass 6: kalux_marks_v1's committed caller checks, run directly and through a program."""
    with tempfile.TemporaryDirectory(prefix="kalux-leo-") as tmp:
        copy = copy_programs(Path(tmp))
        program = copy / name
        if not check_marker_lines(name, (program / "src" / "main.leo").read_text()):
            return False
        party = copy / "testing" / MARKER_PARTIES[0]
        domain = "[" + ", ".join(["568219563017521155689319463241212769field"] + ["0field"] * 8) + "]"
        calls = {
            "mark": ["1field", HELLO_RUN_TO, "1u8", "15u16", domain, "7field", "365u16"],
            "unmark": ["1field"],
            "accept_mark": ["1u8", "15u16", domain, "7field"],
        }
        print(f"===== {name}: leo run =====")
        ok = True
        for fn, args in calls.items():
            code, out = leo_run(leo, program, [fn, *args])
            direct = code == 0 and f"function_name: {fn}," in out
            code, out = leo_run(leo, party, [fn, *args])
            refused = code != 0 and HELLO_REFUSED in out
            print(f"{fn} called directly by the signer: {'passes its circuit' if direct else 'FAIL'};"
                  f" through {MARKER_PARTIES[0]}: {'refused by the caller check' if refused else 'FAIL'}")
            ok = ok and direct and refused
        code, out = leo_run(leo, party, ["drop_mark"])
        print(f"drop_mark through {MARKER_PARTIES[0]}: {'passes its circuit' if code == 0 else 'FAIL'}")
        ok = ok and code == 0
        print(f"{name} (run directly): {'PASS' if ok else 'FAIL'}")
        return ok


def poster_lines(name: str, text: str) -> bool:
    """True when kalux_opportunities_v1 holds POSTER_LINE once in `post` and once in `update` (and no stand-in)."""
    found = text.count(POSTER_LINE)
    if found != POSTER_FUNCTIONS or "assert(std::ctx::caller() == std::ctx::signer()" in text:
        print(f"{name}: FAIL - expected the poster's caller check {POSTER_FUNCTIONS} times, found it {found} times")
        return False
    return True


def poster_stand_in(name: str, main: Path, folder: Path) -> bool:
    """Lets the test programs of `folder`, and POSTER_PARTY, call `post` and `update` in the copy `main`."""
    text = main.read_text()
    if not poster_lines(name, text):
        return False
    names = sorted({m for p in folder.glob("*.leo") for m in TEST_PROGRAM.findall(p.read_text())})
    if not names:
        print(f"{name}: FAIL - {folder.name}/ names no test program")
        return False
    allowed = "".join(f" || std::ctx::caller() == {n}.aleo" for n in [*names, POSTER_PARTY])
    main.write_text(text.replace(POSTER_LINE, POSTER_STAND_IN.format(programs=allowed)))
    return True


def run_poster(leo: str, name: str) -> bool:
    """Pass 10, first half: direct_tests/, with its test programs standing in for the signing account."""
    with tempfile.TemporaryDirectory(prefix="kalux-leo-") as tmp:
        tmp_path = Path(tmp)
        program = copy_programs(tmp_path) / name
        if not check_admin_lines(name, (program / "src" / "main.leo").read_text()):
            return False
        direct_tests = program / "direct_tests"
        if not poster_stand_in(name, program / "src" / "main.leo", direct_tests):
            return False
        tests = program / "tests"
        for old in tests.glob("*.leo"):
            old.unlink()
        fill_signer(leo, direct_tests, tests, tmp_path)
        return leo_test(leo, f"{name} (posted directly)", program)


def run_poster_committed(leo: str, name: str) -> bool:
    """Pass 10, second half: the committed `post` and `update`, unchanged, run directly and through a program."""
    with tempfile.TemporaryDirectory(prefix="kalux-leo-") as tmp:
        copy = copy_programs(Path(tmp))
        if not poster_lines(name, (copy / name / "src" / "main.leo").read_text()):
            return False
        print(f"===== {name}: leo run =====")
        facts = "{ kind: 1u8, direction: 1u8, place: 1u8, value_type: 0u8, currency: 0u8, value_min: 0u64, value_max: 0u64 }"
        kem = "{ alg: 1u8, length: 1184u16, words: [" + ", ".join(["5field"] * 51) + "] }"
        body = "{ length: 9u16, words: [" + ", ".join(["1field"] * 48) + "] }"
        update = ["1field", facts, "[2field, 0field]", kem, "5u8", body, "4294967295u32"]
        post = ["1field", "146820244811142296272462689field", "7u8", *update[1:]]
        ok = True
        for function, args in (("post", post), ("update", update)):
            code, out = leo_run(leo, copy / name, [function, *args])
            direct = (code == 0 and f"function_name: {function}," in out
                      and f"poster: {DEV_ADDRESS}," in out and HELLO_REFUSED not in out)
            print(f"{function} called directly by the signer: {'runs, the signer is the poster' if direct else 'FAIL'}"
                  f" (exit code {code})")
            code, out = leo_run(leo, copy / "testing" / POSTER_PARTY, [function, *args])
            refused = code != 0 and HELLO_REFUSED in out and "function_name:" not in out
            print(f"{function} called by a program in the middle: {'refused by the caller check' if refused else 'FAIL'}"
                  f" (exit code {code})")
            if not direct or not refused:
                print("\n".join(out.splitlines()[-6:]))
            ok = ok and direct and refused
        print(f"{name} (run directly): {'PASS' if ok else 'FAIL'}")
        return ok


def run_time(leo: str, name: str) -> bool:
    """Pass 11: each file of time_tests/ alone, against a copy with the one line TIME_TESTS gives for it changed."""
    found = sorted(p.name for p in (ROOT / name / "time_tests").glob("*.leo"))
    if found != sorted(TIME_TESTS):
        print(f"{name}: FAIL - time_tests/ holds {found}; expected exactly {sorted(TIME_TESTS)}")
        return False
    ok = True
    for file, (changed, line, becomes) in TIME_TESTS.items():
        with tempfile.TemporaryDirectory(prefix="kalux-leo-") as tmp:
            tmp_path = Path(tmp)
            copy = copy_programs(tmp_path)
            program = copy / name
            time_tests = program / "time_tests"
            for other in time_tests.glob("*.leo"):
                if other.name != file:
                    other.unlink()
            if not poster_stand_in(name, program / "src" / "main.leo", time_tests):
                return False
            main = copy / changed / "src" / "main.leo"
            text = main.read_text()
            if text.count(line) != 1 or becomes in text:
                print(f"{name}: FAIL - expected `{line}` once in {changed}, found it {text.count(line)} times")
                return False
            main.write_text(text.replace(line, becomes))
            tests = program / "tests"
            for old in tests.glob("*.leo"):
                old.unlink()
            fill_signer(leo, time_tests, tests, tmp_path)
            ok = leo_test(leo, f"{name} (time passed: {file})", program) and ok
    return ok


def run_one(leo: str, name: str) -> bool:
    if name in DIRECT_FUNCTIONS:
        return run_direct_program(leo, name)
    ok = run_deployed(leo, name)
    if (ROOT / name / "hello_tests").is_dir():
        ok = run_hello(leo, name) and ok
    elif name == HELLO_PROGRAM:
        print(f"{name}: FAIL - it has hello and no hello_tests/")
        ok = False
    if name == HELLO_PROGRAM:
        ok = run_direct(leo, name) and ok
    if name == POSTER_PROGRAM:
        ok = run_poster(leo, name) and ok
        ok = run_poster_committed(leo, name) and ok
        ok = run_time(leo, name) and ok
    if name == SIGNER_PROGRAM:
        ok = run_signer(leo, name) and ok
        ok = run_signer_direct(leo, name) and ok
    if (ROOT / name / "admin_tests").is_dir():
        ok = run_admin(leo, name) and ok
    elif ADMIN_FUNCTIONS[name]:
        print(f"{name}: FAIL - it has admin functions and no admin_tests/")
        ok = False
    if name in MARKER_FUNCTIONS:
        ok = run_marker(leo, name) and ok
        ok = run_marker(leo, name, expiry=True) and ok
        ok = run_marks_direct(leo, name) and ok
    return ok

def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--leo", default="leo", help="path to the leo binary (default: leo on PATH)")
    parser.add_argument("--release", action="store_true",
                        help="accepted for the commands already written; the admin address is always checked")
    parser.add_argument("programs", nargs="*", default=PROGRAMS)
    args = parser.parse_args()
    unknown = [name for name in args.programs if name not in PROGRAMS]
    if unknown:
        print(f"unknown programs: {unknown}; known: {PROGRAMS}")
        return 1
    # Every program folder must be in PROGRAMS, so a new one is never skipped without a word.
    # testing/ does not match: its programs sit one level deeper.
    found = {p.parent.name for p in ROOT.glob("*/program.json")}
    if found != set(PROGRAMS):
        print(f"FAIL - program folders not in PROGRAMS: {sorted(found - set(PROGRAMS))};"
              f" in PROGRAMS but no folder: {sorted(set(PROGRAMS) - found)}")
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
    if admin != ADMIN_ADDRESS:
        which = "the development account's, whose key is public" if admin == DEV_ADDRESS else "not the admin's"
        print(f"FAIL - the @admin annotations name {admin} ({which}); they must name {ADMIN_ADDRESS}"
              " (programs/README.md, Before deploying)")
        return 1
    print(f"admin address: {admin} (the tests run with the development account's in its place)")
    try:
        results = {name: run_one(args.leo, name) for name in args.programs}
    except RuntimeError as error:
        print(f"FAIL - {error}")
        return 1
    for name, ok in results.items():
        print(f"{name}: {'PASS' if ok else 'FAIL'}")
    return 0 if all(results.values()) else 1

if __name__ == "__main__":
    sys.exit(main())
