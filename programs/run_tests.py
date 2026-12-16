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
     reading the signer only when the caller is one of that folder's test programs
     (ADMIN_LINE_MARKER), so an admin call through kalux_party_reviews keeps that program as its
     caller and must be refused by the admin check; and `leo run` of DIRECT_RUN's function on the
     committed program, directly (it must work) and through a program in the middle (refused by
     the caller check). The runner
     fails unless it finds DIRECT_LINE exactly DIRECT_FUNCTIONS[program] times. `leo run` also
     prints what a call hands to its on-chain code, which `leo test` cannot read: for each call in
     DIRECT_PUBLIC the runner fails unless those arguments are the ones written there and none of
     the records' private values named there is among them.
     For kalux_reviews_v1 (docs/architecture/HANDOFF.md, part 13), four more things. First,
     programs/tags.py, which reproduces the program's domain tags from their bytes. Second, the
     extension pass (extension_tests/), whose copy is the direct-call copy with EXTENSION_LINES
     also changed, each found exactly once in `offer`: the business is the signer, and an offer
     to oneself is let through, so one signer offers, extends and accepts (a test is one
     transaction by one signer, and a record input must belong to the signer). Third, `leo run`
     on the committed program, no line changed, of every case in RUN_CASES, with hand-written
     records: a case that must run must make the records named and print the values written
     (part 3's vectors among them); a case that must be refused must be refused by the
     instruction named, which the runner finds at the index Leo reports in the built program and
     writes out by input name (`assert.neq onward offer.business`), or by the network because a
     record is not the signer's, or, through kalux_relay_reviews, by the caller check of the
     function named. And from the built program it reads PUBLIC_SHAPE: `offer` hands its on-chain
     code nothing, `extend` has none, each acceptance hands exactly `valid_until`, no input of
     the four is public but `valid_until`, they make 2, 2, 3 and 3 records, and no function calls
     another program. Fourth, the retire pass (admin_retire_tests/, exactly the files
     RETIRE_LINES names): the admin pass's copy with RETIRE_LINES' line, the admin check of
     `add_partner`, removed there only (found exactly once in that function), so a signer who is
     not the owner can add an id and only `retire_partner`'s admin check can refuse that signer
     retiring it, beside the same two calls signed by the owner, which work.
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
ADMIN_FUNCTIONS |= {"kalux_reviews_v1": 5}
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
DIRECT_FUNCTIONS = {"kalux_reviews_v1": 8}
DIRECT_ACCOUNTS = {"kalux_reviews_v1": ["kalux_party_reviews"]}
# The direct `leo run` of each such program: a function, its arguments, the program in the middle
# that must be refused with the same arguments, and the lines the direct run must print.
DIRECT_RUN = {
    "kalux_reviews_v1": (
        "offer", [HELLO_RUN_TO, "1field", "403200u32", "[5field, 6field]", "1u8", "7field", "1u16", "0field"],
        "testing/kalux_relay_reviews",
        [f"owner: {HELLO_RUN_TO}.private,", f"business: {DEV_ADDRESS}.private,", f"owner: {DEV_ADDRESS}.private,",
         "kind: 1u8.private,", "terms: 7field.private,", "partner: 1u16.private,", "ext: 0field.private,"],
    ),
}
# What the calls that spend a record hand to their on-chain code, read from `leo run`: a function,
# its arguments (the records the development account owns first), a pattern its on-chain arguments
# must match, and private values of the records that must not be among them. The records here
# carry deadlines of 403,201 and 806,401, which are no whole day; the group is any record's public
# nonce. In the offer, the slip and the ticket the business is HELLO_RUN_TO; the development
# account, which signs, is the acceptor and names itself as the onward account.
PUBLIC_NONCE = "1964693783992528309762663055627346911845307046230220948124293081173223104111group"
RECORD_TAIL = f"_nonce: {PUBLIC_NONCE}.public, _version: 1u8.public }}"


def offer_record(owner: str = DEV_ADDRESS, business: str = HELLO_RUN_TO, offer_id: str = "5field",
                 accept_by: int = 403201, kind: int = 1, terms: str = "7field", partner: int = 1,
                 ext: str = "0field") -> str:
    """A JobOffer written out for `leo run`, as the network would hand it to its owner."""
    return (f"{{ owner: {owner}.private, business: {business}.private, offer_id: {offer_id}.private,"
            f" accept_by: {accept_by}u32.private, about: [5field.private, 6field.private],"
            f" kind: {kind}u8.private, terms: {terms}.private, partner: {partner}u16.private,"
            f" ext: {ext}.private, {RECORD_TAIL}")


def copy_record(owner: str = DEV_ADDRESS, to: str = HELLO_RUN_TO, offer_id: str = "5field",
                accept_by: int = 403201, partner: int = 1) -> str:
    """An OfferCopy written out for `leo run`."""
    return (f"{{ owner: {owner}.private, to: {to}.private, offer_id: {offer_id}.private,"
            f" accept_by: {accept_by}u32.private, about: [5field.private, 6field.private],"
            f" kind: 1u8.private, terms: 7field.private, partner: {partner}u16.private,"
            f" ext: 0field.private, {RECORD_TAIL}")


def slip_record(owner: str = DEV_ADDRESS, business: str = HELLO_RUN_TO, offer_id: str = "5field",
                accept_by: int = 806401) -> str:
    """An Extension (a slip) written out for `leo run`."""
    return (f"{{ owner: {owner}.private, business: {business}.private, offer_id: {offer_id}.private,"
            f" accept_by: {accept_by}u32.private, {RECORD_TAIL}")


def ticket_record(accept_by: int = 403201) -> str:
    """A ReviewTicket written out for `leo run`."""
    return (f"{{ owner: {DEV_ADDRESS}.private, business: {HELLO_RUN_TO}.private, offer_id: 5field.private,"
            f" job: 9field.private, accept_by: {accept_by}u32.private, {RECORD_TAIL}")


PUBLIC_TEXT = "{ length: 10u16, words: [" + ", ".join(["7field"] * 32) + "] }"
DIRECT_PUBLIC = {
    "kalux_reviews_v1": [
        ("accept", [offer_record(), "77field", DEV_ADDRESS, "1200u32"], r"arguments: \[\s*1200u32\s*\]\s*\}",
         ["403201", "77field", "5field"]),
        ("accept_extended", [offer_record(), slip_record(), "77field", DEV_ADDRESS, "1200u32"],
         r"arguments: \[\s*1200u32\s*\]\s*\}", ["403201", "806401", "77field", "5field"]),
        ("review", [ticket_record(), "4u8", "5u8", PUBLIC_TEXT, "1300u32"],
         rf"arguments: \[\s*1300u32,\s*9field,\s*{HELLO_RUN_TO},\s*4u8,\s*5u8,\s*\{{\s*length: 10u16,",
         ["403201"]),
    ],
}
# The extension pass (docs/architecture/HANDOFF.md, part 13, "How these are run"): in `leo test` a
# test is one transaction signed by one account, a record input must belong to the signer, and the
# business is a test program, so no test could spend its OfferCopy. In this pass the direct-call
# copy also changes, in EXTENSION_LINES' function only, each line named there, found exactly once
# in that function: the business is the signer, and an offer to oneself is let through. The signer
# is then business and acceptor, and one test offers, extends and accepts. None means the line
# goes.
EXTENSION_LINES = {
    "kalux_reviews_v1": ("offer", [
        ("let business: address = std::ctx::caller();", "let business: address = std::ctx::signer();"),
        ("assert_neq(to, business);", None),
    ]),
}
# The retire pass: the file it runs, and the function whose lines change (None: the line goes).
# `retire_partner` needs an id `add_partner` added, and only the owner can add one, so in this
# copy `add_partner` has no admin check: a signer who is not the owner adds an id, and only
# `retire_partner`'s admin check can refuse that signer retiring it.
RETIRE_LINES = {
    "kalux_reviews_v1": ("admin_retire_tests", ["test_reviews_retire_other.leo"],
                         "add_partner", [(ADMIN_CHECK, None)]),
}
# The public shape of the hand-off's functions, read from the built program: for each, the
# arguments handed to its on-chain code by input name (None: it has no on-chain code), the inputs
# that may be public, and how many records it makes. The record count is a property of the
# function, so it is the same whatever the partner id; RUN_CASES runs each with partner 0 and 1.
PUBLIC_SHAPE = {
    "kalux_reviews_v1": {
        "offer": ([], [], 2),
        "extend": (None, [], 2),
        "accept": (["valid_until"], ["valid_until"], 3),
        "accept_extended": (["valid_until"], ["valid_until"], 3),
    },
}
# Part 3's vectors (Leo 4.4.6): the offer id of the development account's offer to HELLO_RUN_TO,
# nonce 1, about [5, 6], kind 1, terms 7, partner 1, ext 0, and of the same with kind 3 and
# partner 0; the job id and the hand-off values of offer id 42 and salt 11.
OFFER_ID_VECTOR = "4789406928350222026576190517900899091729473532562865541202801203123680007546field"
OFFER_ID_VECTOR_3 = "6214954155848722596794230187838650348808838216177528721872684698236008541910field"
JOB_ID_VECTOR = "1007147596968686612292308277191498622892254344920810329600999833975213885214field"
HANDOFF_VECTOR_1 = "1504842731326826015442021835462365573717257937773414786561182812262553851474field"
HANDOFF_VECTOR_2 = "5525852553302835511858454873586227058816930020962469411524814897197025870503field"
MAX_ACCEPT_BY = 4284455295
NOBODY = "aleo1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3ljyzc"
RELAY = "testing/kalux_relay_reviews"
# The programs whose domain tags programs/tags.py reproduces; it runs before their tests.
TAGS_PROGRAMS = ["kalux_reviews_v1"]


def offer_args(to: str = HELLO_RUN_TO, nonce: str = "1field", accept_by: int = 28800, kind: int = 1,
               terms: str = "7field", partner: int = 1, ext: str = "0field") -> list[str]:
    """The eight inputs of `offer`, about [5, 6]."""
    return [to, nonce, f"{accept_by}u32", "[5field, 6field]", f"{kind}u8", terms, f"{partner}u16", ext]


def runs(records: int, **members: object) -> tuple:
    """A case that must run, make `records` records and print each member with the value given
    (a value, or the list of values in the order the records print them)."""
    return ("runs", records, members)


def refused_by(expression: str) -> tuple:
    """A case the reviews program's circuit must refuse at an instruction that reads `expression`
    once its registers are written out by input name (instruction_text)."""
    return ("instruction", expression)


def not_signers(record: str) -> tuple:
    """A case the network refuses before the circuit runs: the record input is not the signer's."""
    return ("signer", record)


# The middle program's refusal: the reviews function's own first line, the caller check.
BY_CALLER = ("caller", "assert.eq self.caller self.signer")
WIDE = "452312848583266388373324160190187140051835877600158453279131187530910662656field"
TOP = "7237005577332262213973186563042994240829374041602535252466099000494570602496field"
# `leo run` on the committed program (no line changed) with hand-written records, the
# development account signing: (label, folder, function, arguments, what must happen).
# docs/architecture/HANDOFF.md, part 3, "What was tried", and part 13.
RUN_CASES = {
    "kalux_reviews_v1": [
        # The offer id: part 3's vector, and the deadline does not enter it.
        ("offer, the vector", "", "offer", offer_args(), runs(2, offer_id=[OFFER_ID_VECTOR] * 2)),
        ("offer, the vector at 864,000", "", "offer", offer_args(accept_by=864000),
         runs(2, offer_id=[OFFER_ID_VECTOR] * 2)),
        ("offer, the vector at 12,345", "", "offer", offer_args(accept_by=12345),
         runs(2, offer_id=[OFFER_ID_VECTOR] * 2)),
        ("offer, the vector at MAX_ACCEPT_BY", "", "offer", offer_args(accept_by=MAX_ACCEPT_BY),
         runs(2, offer_id=[OFFER_ID_VECTOR] * 2)),
        ("offer, kind 3 and partner 0", "", "offer", offer_args(kind=3, partner=0),
         runs(2, offer_id=[OFFER_ID_VECTOR_3] * 2, partner=["0u16"] * 2)),
        ("offer, partner 65535, on no list", "", "offer", offer_args(partner=65535), runs(2)),
        ("offer, kind 0", "", "offer", offer_args(kind=0), refused_by("assert.eq and(gte(kind, 1u8), lte(kind, 3u8)) true")),
        ("offer, kind 4", "", "offer", offer_args(kind=4), refused_by("assert.eq and(gte(kind, 1u8), lte(kind, 3u8)) true")),
        ("offer, terms 0", "", "offer", offer_args(terms="0field"), refused_by("assert.neq terms 0field")),
        ("offer, ext 1", "", "offer", offer_args(ext="1field"), refused_by("assert.eq ext 0field")),
        ("offer, to the zero address", "", "offer", offer_args(to=NOBODY), refused_by("assert.neq to NOBODY")),
        ("offer, to oneself", "", "offer", offer_args(to=DEV_ADDRESS), refused_by("assert.neq to self.caller")),
        ("offer, past MAX_ACCEPT_BY", "", "offer", offer_args(accept_by=MAX_ACCEPT_BY + 1),
         refused_by("assert.eq lte(accept_by, 4284455295u32) true")),
        ("offer, nonce 0", "", "offer", offer_args(nonce="0field"), refused_by("assert.neq nonce 0field")),
        ("offer, nonce wider than 31 bytes", "", "offer", offer_args(nonce=WIDE),
         refused_by("assert.eq not(serialize.bits.raw(nonce, (field))[248u32]) true")),
        # The highest bit a field below the modulus can set with no bit from 248 to 251: 2^252.
        ("offer, nonce with bit 252 set", "", "offer", offer_args(nonce=TOP),
         refused_by("assert.eq not(serialize.bits.raw(nonce, (field))[252u32]) true")),
        ("offer, through a program in the middle", RELAY, "offer", offer_args(), BY_CALLER),
        # accept: the job id and the hand-off value of part 3, three records whatever the partner.
        ("accept, offer id 42, salt 11, partner 1", "", "accept",
         [offer_record(offer_id="42field"), "11field", DEV_ADDRESS, "1200u32"],
         runs(3, job=[JOB_ID_VECTOR] * 2, handoff=[HANDOFF_VECTOR_1] * 2, accept_by=["403201u32"] * 3,
              onward=[DEV_ADDRESS])),
        ("accept, partner 2", "", "accept", [offer_record(offer_id="42field", partner=2), "11field", DEV_ADDRESS, "1200u32"],
         runs(3, job=[JOB_ID_VECTOR] * 2, handoff=[HANDOFF_VECTOR_2] * 2)),
        ("accept, partner 0", "", "accept", [offer_record(partner=0), "11field", DEV_ADDRESS, "1200u32"],
         runs(3, partner=["0u16"] * 2)),
        ("accept, onward the zero address", "", "accept", [offer_record(), "11field", NOBODY, "1200u32"],
         refused_by("assert.neq onward NOBODY")),
        ("accept, onward the business", "", "accept", [offer_record(), "11field", HELLO_RUN_TO, "1200u32"],
         refused_by("assert.neq onward offer.business")),
        ("accept, valid_until at the deadline", "", "accept", [offer_record(), "11field", DEV_ADDRESS, "403201u32"], runs(3)),
        ("accept, valid_until past the deadline", "", "accept", [offer_record(), "11field", DEV_ADDRESS, "403202u32"],
         refused_by("assert.eq lte(valid_until, offer.accept_by) true")),
        ("accept, someone else's JobOffer", "", "accept",
         [offer_record(owner=HELLO_RUN_TO), "11field", DEV_ADDRESS, "1200u32"], not_signers("JobOffer")),
        ("accept, through a program in the middle", RELAY, "accept", [offer_record(), "11field", DEV_ADDRESS, "1200u32"], BY_CALLER),
        # accept_extended: the same values with a slip, which every record's deadline then follows.
        ("accept_extended, offer id 42, salt 11, partner 1", "", "accept_extended",
         [offer_record(offer_id="42field"), slip_record(offer_id="42field"), "11field", DEV_ADDRESS, "500000u32"],
         runs(3, job=[JOB_ID_VECTOR] * 2, handoff=[HANDOFF_VECTOR_1] * 2, accept_by=["806401u32"] * 3)),
        ("accept_extended, partner 0", "", "accept_extended",
         [offer_record(partner=0), slip_record(), "11field", DEV_ADDRESS, "1200u32"], runs(3, partner=["0u16"] * 2)),
        ("accept_extended, a slip for another offer", "", "accept_extended",
         [offer_record(), slip_record(offer_id="6field"), "11field", DEV_ADDRESS, "1200u32"],
         refused_by("assert.eq slip.offer_id offer.offer_id")),
        ("accept_extended, a slip from another business", "", "accept_extended",
         [offer_record(), slip_record(business=DEV_ADDRESS), "11field", DEV_ADDRESS, "1200u32"],
         refused_by("assert.eq slip.business offer.business")),
        ("accept_extended, a slip one block later", "", "accept_extended",
         [offer_record(), slip_record(accept_by=403202), "11field", DEV_ADDRESS, "1200u32"], runs(3)),
        ("accept_extended, a slip at the same deadline", "", "accept_extended",
         [offer_record(), slip_record(accept_by=403201), "11field", DEV_ADDRESS, "1200u32"],
         refused_by("assert.eq gt(slip.accept_by, offer.accept_by) true")),
        ("accept_extended, a slip earlier", "", "accept_extended",
         [offer_record(), slip_record(accept_by=403200), "11field", DEV_ADDRESS, "1200u32"],
         refused_by("assert.eq gt(slip.accept_by, offer.accept_by) true")),
        ("accept_extended, valid_until at the slip", "", "accept_extended",
         [offer_record(), slip_record(), "11field", DEV_ADDRESS, "806401u32"], runs(3)),
        ("accept_extended, valid_until past the slip", "", "accept_extended",
         [offer_record(), slip_record(), "11field", DEV_ADDRESS, "806402u32"],
         refused_by("assert.eq lte(valid_until, slip.accept_by) true")),
        ("accept_extended, onward the zero address", "", "accept_extended",
         [offer_record(), slip_record(), "11field", NOBODY, "1200u32"], refused_by("assert.neq onward NOBODY")),
        ("accept_extended, onward the business", "", "accept_extended",
         [offer_record(), slip_record(), "11field", HELLO_RUN_TO, "1200u32"], refused_by("assert.neq onward offer.business")),
        ("accept_extended, someone else's JobOffer", "", "accept_extended",
         [offer_record(owner=HELLO_RUN_TO), slip_record(), "11field", DEV_ADDRESS, "1200u32"], not_signers("JobOffer")),
        ("accept_extended, someone else's slip", "", "accept_extended",
         [offer_record(), slip_record(owner=HELLO_RUN_TO), "11field", DEV_ADDRESS, "1200u32"], not_signers("Extension")),
        ("accept_extended, through a program in the middle", RELAY, "accept_extended",
         [offer_record(), slip_record(), "11field", DEV_ADDRESS, "1200u32"], BY_CALLER),
        # extend: no on-chain code, two records whatever the partner.
        ("extend", "", "extend", [copy_record(), "806400u32"],
         runs(2, accept_by=["806400u32"] * 2, owner=[HELLO_RUN_TO, DEV_ADDRESS], business=[DEV_ADDRESS])),
        ("extend, partner 0", "", "extend", [copy_record(partner=0), "806400u32"], runs(2)),
        ("extend, to MAX_ACCEPT_BY", "", "extend", [copy_record(), f"{MAX_ACCEPT_BY}u32"], runs(2)),
        ("extend, one block later", "", "extend", [copy_record(), "403202u32"], runs(2)),
        ("extend, to the same height", "", "extend", [copy_record(), "403201u32"],
         refused_by("assert.eq gt(accept_by, copy.accept_by) true")),
        ("extend, earlier", "", "extend", [copy_record(), "403200u32"],
         refused_by("assert.eq gt(accept_by, copy.accept_by) true")),
        ("extend, past MAX_ACCEPT_BY", "", "extend", [copy_record(), f"{MAX_ACCEPT_BY + 1}u32"],
         refused_by("assert.eq lte(accept_by, 4284455295u32) true")),
        ("extend, someone else's OfferCopy", "", "extend", [copy_record(owner=HELLO_RUN_TO, to=DEV_ADDRESS), "806400u32"],
         not_signers("OfferCopy")),
        ("extend, through a program in the middle", RELAY, "extend", [copy_record(), "806400u32"], BY_CALLER),
        # Two copies of one offer (one offer id), at 57,600, 864,000 and 12,345: each is accepted
        # to its own deadline; a slip later than a copy is taken with it, any other is refused.
        ("a copy at 57,600, accepted to its deadline", "", "accept",
         [offer_record(accept_by=57600), "11field", DEV_ADDRESS, "57600u32"], runs(3, accept_by=["57600u32"] * 3)),
        ("a copy at 864,000, accepted to its deadline", "", "accept",
         [offer_record(accept_by=864000), "11field", DEV_ADDRESS, "864000u32"], runs(3, accept_by=["864000u32"] * 3)),
        ("a copy at 12,345, accepted to its deadline", "", "accept",
         [offer_record(accept_by=12345), "11field", DEV_ADDRESS, "12345u32"], runs(3, accept_by=["12345u32"] * 3)),
        ("a slip at 1,152,000 with the copy at 57,600", "", "accept_extended",
         [offer_record(accept_by=57600), slip_record(accept_by=1152000), "11field", DEV_ADDRESS, "1152000u32"],
         runs(3, accept_by=["1152000u32"] * 3)),
        ("a slip at 1,152,000 with the copy at 864,000", "", "accept_extended",
         [offer_record(accept_by=864000), slip_record(accept_by=1152000), "11field", DEV_ADDRESS, "1152000u32"],
         runs(3, accept_by=["1152000u32"] * 3)),
        ("a slip at 864,000 with the copy at 864,000", "", "accept_extended",
         [offer_record(accept_by=864000), slip_record(accept_by=864000), "11field", DEV_ADDRESS, "1200u32"],
         refused_by("assert.eq gt(slip.accept_by, offer.accept_by) true")),
        ("a slip at 576,000 with the copy at 864,000", "", "accept_extended",
         [offer_record(accept_by=864000), slip_record(accept_by=576000), "11field", DEV_ADDRESS, "1200u32"],
         refused_by("assert.eq gt(slip.accept_by, offer.accept_by) true")),
        ("a slip at 576,000 with the copy at 57,600", "", "accept_extended",
         [offer_record(accept_by=57600), slip_record(accept_by=576000), "11field", DEV_ADDRESS, "576000u32"],
         runs(3, accept_by=["576000u32"] * 3)),
        # The review window at its edge: a ticket at MAX_ACCEPT_BY, the last height there is.
        ("review, a ticket at MAX_ACCEPT_BY, valid_until 4,294,967,295", "", "review",
         [ticket_record(accept_by=MAX_ACCEPT_BY), "4u8", "5u8", PUBLIC_TEXT, "4294967295u32"], runs(1)),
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

def run_stand_in(leo: str, name: str, folder: str, admin: bool, extension: bool = False,
                 retire: bool = False) -> bool:
    """`leo test` on `folder` (direct_tests/, admin_tests/, extension_tests/ or
    admin_retire_tests/) against a copy in which DIRECT_LINE also lets that folder's test programs
    and DIRECT_ACCOUNTS[name] call; with `admin`, the admin check reads the signer when the caller
    is one of that folder's test programs (ADMIN_LINE_MARKER), and the caller otherwise; with
    `extension`, the lines of EXTENSION_LINES change too; with `retire`, those of RETIRE_LINES. A
    file with OTHER_SIGNER_PRIVATE_KEY gets a throwaway key."""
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
            is_test = " || ".join(f"std::ctx::caller() == {n}.aleo" for n in names)
            text = text.replace(ADMIN_LINE, ADMIN_LINE_MARKER.format(tests=is_test))
        if extension:
            text = extension_copy(name, text)
            if text is None:
                return False
        if retire:
            _, files, function, lines = RETIRE_LINES[name]
            held = sorted(p.name for p in source.glob("*.leo"))
            if held != sorted(files):
                print(f"{name}: FAIL - {folder}/ holds {held}; expected exactly {sorted(files)}")
                return False
            text = function_copy(name, text, function, lines)
            if text is None:
                return False
        main.write_text(text)
        tests = program / "tests"
        for old in tests.glob("*.leo"):
            old.unlink()
        fill_signer(leo, source, tests, tmp_path)
        what = ("the retire pass" if retire else "admin functions, called directly" if admin
                else "the extension pass" if extension else "called directly")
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
        ok = run_cases(leo, name, copy) and ok
        print(f"{name} (run directly): {'PASS' if ok else 'FAIL'}")
        return ok

def public_arguments(leo: str, folder: Path, function: str, args: list[str], pattern: str,
                     private: list[str]) -> bool:
    """True when `leo run` of `function` works and the arguments it prints for the on-chain code
    match `pattern` and hold none of `private`."""
    code, out = leo_run(leo, folder, [function, *args])
    marker = f"function_name: {function},"
    tail = out.split(marker, 1)[1] if marker in out else ""
    good = (code == 0 and re.match(r"\s*" + pattern, tail) is not None
            and not any(value in tail for value in private))
    print(f"{function}'s on-chain arguments: {'as written, nothing private among them' if good else 'FAIL'}"
          f" (exit code {code})")
    if not good:
        print("\n".join((tail or out).splitlines()[:12]))
    return good

def leo_inputs(text: str, function: str) -> list[str]:
    """The names of a function's inputs, in order, read from its Leo source."""
    found = re.search(rf"^\s*fn {function}\((.*?)\)\s*(?:->|\{{)", text, re.M | re.S)
    if not found:
        raise RuntimeError(f"no fn {function} in the Leo source")
    names = []
    for part in found.group(1).split(","):
        part = re.sub(r"^(private|public)\s+", "", part.strip())
        if part:
            names.append(part.split(":")[0].strip())
    return names


def built_function(aleo: str, function: str) -> tuple[list[str], list[str], list[str]]:
    """A function of the built program: its input lines, its instructions (what snarkVM counts
    when it names an instruction's index) and its output lines."""
    found = re.search(rf"^function {function}:\n(.*?)(?=^\S|\Z)", aleo, re.M | re.S)
    if not found:
        raise RuntimeError(f"no function {function} in the built program")
    lines = [line.strip() for line in found.group(1).splitlines() if line.strip()]
    inputs = [line for line in lines if line.startswith("input ")]
    outputs = [line for line in lines if line.startswith("output ")]
    body = [line for line in lines if not line.startswith(("input ", "output "))]
    return inputs, body, outputs


def instruction_text(instruction: str, names: list[str], body: list[str]) -> str:
    """An instruction with each register written out: an input by its Leo name, a register made by
    an earlier instruction as that instruction (`gte(kind, 1u8)`), the zero address as NOBODY."""
    made = {}
    for line in body:
        found = re.match(r"^(\S+) (.*?) into r(\d+)\b", line)
        if found:
            made[int(found.group(3))] = (found.group(1), found.group(2).split(" "))

    def register(number: int) -> str:
        if number < len(names):
            return names[number]
        if number in made:
            op, args = made[number]
            return f"{op}({', '.join(operand(a) for a in args)})"
        return f"r{number}"

    def operand(text: str) -> str:
        return re.sub(r"\br(\d+)\b", lambda m: register(int(m.group(1))), text).replace(NOBODY, "NOBODY")

    op, _, rest = instruction.rstrip(";").partition(" ")
    return " ".join([op, *(operand(a) for a in rest.split(" "))])


def leo_outputs(out: str) -> str:
    """What `leo run` printed after its outputs heading, or nothing when it printed none."""
    return out.split("Outputs", 1)[1] if "Outputs" in out else ""


def run_case(leo: str, name: str, copy: Path, aleo: str, source: str, case: tuple) -> bool:
    """One case of RUN_CASES: `leo run` and the check of what happened (module docstring, pass 8)."""
    label, folder, function, args, want = case
    code, out = leo_run(leo, copy / (folder or name), [function, *args])
    outputs = leo_outputs(out)
    if want[0] == "runs":
        _, records, members = want
        owners = re.findall(r"^\s*owner: (aleo1[a-z0-9]+)\.private,$", outputs, re.M)
        good = code == 0 and len(owners) == records
        what = f"runs, {len(owners)} records"
        for member, value in members.items():
            seen = re.findall(rf"^\s*{member}: ([^\s,]+?)\.private,?$", outputs, re.M)
            if member == "owner":
                seen = owners
            good = good and seen == (value if isinstance(value, list) else [value])
            what += f", {member} as written" if seen == value else f", {member} {seen}"
    else:
        failed = re.findall(r"Instruction \((.*?;)\) at index (\d+) failed", out)
        good = code != 0 and not outputs
        names = leo_inputs(source, function)
        inputs, body, _ = built_function(aleo, function)
        if want[0] == "instruction":
            last = failed[-1] if failed else ("", "-1")
            index = int(last[1])
            at = body[index] if 0 <= index < len(body) else ""
            text = instruction_text(at, names, body) if at == last[0] else f"{last[0]} (not at index {index})"
            good = good and len(failed) == 1 and text == want[1]
            what = f"refused by `{text}`"
        elif want[0] == "signer":
            line = f"Input record '{name}.aleo/{want[1]}' must belong to the signer"
            good = good and line in out and not failed
            what = "refused: the record must belong to the signer" if line in out else "not refused by the network"
        else:
            outer = failed[0] if failed else ("", "-1")
            inner = failed[-1] if failed else ("", "-1")
            good = (good and len(failed) == 2 and outer[0].startswith(f"call {name}.aleo/{function} ")
                    and inner == (want[1] + ";", "0") and body[0] == want[1] + ";")
            what = f"refused by the caller check of {function}" if good else f"refused by {failed}"
    print(f"{'ok  ' if good else 'FAIL'} {label}: {what}")
    if not good:
        print("\n".join(out.splitlines()[-8:]))
    return good


def run_cases(leo: str, name: str, copy: Path) -> bool:
    """RUN_CASES on the committed program (module docstring, pass 8)."""
    source = (copy / name / "src" / "main.leo").read_text()
    leo_run(leo, copy / name, ["offer", *offer_args()])
    aleo = (copy / name / "build" / name / f"{name}.aleo").read_text()
    ok = True
    for case in RUN_CASES.get(name, []):
        ok = run_case(leo, name, copy, aleo, source, case) and ok
    return public_shape(name, aleo, source) and ok


def public_shape(name: str, aleo: str, source: str) -> bool:
    """PUBLIC_SHAPE, read from the built program, and no call into another program anywhere in it."""
    ok = True
    for function, (onchain, public, records) in PUBLIC_SHAPE.get(name, {}).items():
        names = leo_inputs(source, function)
        inputs, body, outputs = built_function(aleo, function)
        kinds = [re.search(r"\.(private|public|record);$", line) for line in inputs]
        pubs = [names[i] for i, kind in enumerate(kinds) if kind and kind.group(1) == "public"]
        every = len(names) == len(inputs) and all(kinds)
        made = sum(1 for line in outputs if line.endswith(".record;"))
        asyncs = [line for line in body if line.startswith("async ")]
        finalize = re.search(rf"^finalize {function}:", aleo, re.M) is not None
        if onchain is None:
            handed, chain_ok = None, not asyncs and not finalize
        else:
            found = re.match(rf"^async {function} (.*?) ?into r\d+;$", asyncs[0]) if len(asyncs) == 1 else None
            regs = found.group(1).split() if found and found.group(1) else []
            handed = [names[int(r[1:])] if re.fullmatch(r"r\d+", r) and int(r[1:]) < len(names) else r for r in regs]
            chain_ok = found is not None and finalize and handed == onchain
        good = every and pubs == public and made == records and chain_ok
        if handed is None:
            where = "on-chain code found" if asyncs or finalize else "no on-chain code"
        else:
            where = f"on-chain arguments {handed}"
        print(f"{'ok  ' if good else 'FAIL'} {function}: {where}, public inputs {pubs}, {made} records made")
        ok = ok and good
    calls = re.findall(r"^\s*call (\S+\.aleo/\S+)", aleo, re.M)
    print(f"{'ok  ' if not calls else 'FAIL'} no function calls another program{'' if not calls else f': {calls}'}")
    return ok and not calls


def run_tags() -> bool:
    """programs/tags.py: the domain tags reproduced from their bytes and found in main.leo."""
    result = subprocess.run([sys.executable, "-I", str(ROOT / "tags.py")], capture_output=True, text=True)
    print("===== tags.py =====")
    print((result.stdout + result.stderr).rstrip())
    return result.returncode == 0


def extension_copy(name: str, text: str) -> str | None:
    """The program's text with EXTENSION_LINES[name] changed in its function only, or None when a
    line is not found exactly once there."""
    function, lines = EXTENSION_LINES[name]
    return function_copy(name, text, function, lines)


def function_copy(name: str, text: str, function: str, lines: list) -> str | None:
    """The program's text with each (line, what it becomes) of `lines` changed in `function` only,
    or None when a line is not found exactly once there (None as what it becomes: the line goes)."""
    start = text.find(f"\n    fn {function}(")
    end = text.find("\n    fn ", start + 1)
    if start < 0 or end < 0:
        print(f"{name}: FAIL - no fn {function}")
        return None
    part = text[start:end]
    for line, becomes in lines:
        found = len(re.findall(rf"^ *{re.escape(line)}\n", part, re.M))
        if found != 1:
            print(f"{name}: FAIL - expected `{line}` once in {function}, found it {found} times")
            return None
        part = re.sub(rf"^( *){re.escape(line)}\n", (lambda m, b=becomes: "" if b is None else f"{m.group(1)}{b}\n"),
                      part, flags=re.M)
    return text[:start] + part + text[end:]


def run_direct_program(leo: str, name: str) -> bool:
    """Every pass of a program in DIRECT_FUNCTIONS: as deployed (tests/ and signer_tests/, where
    every call the tests make through a program is refused), called directly (direct_tests/),
    the admin's functions called directly (admin_tests/, when it has admin functions), and `leo run`."""
    ok = direct_lines_once(name, (ROOT / name / "src" / "main.leo").read_text())
    if name in TAGS_PROGRAMS:
        ok = run_tags() and ok
    ok = run_deployed(leo, name) and ok
    ok = run_stand_in(leo, name, "direct_tests", admin=False) and ok
    if ADMIN_FUNCTIONS[name]:
        ok = run_stand_in(leo, name, "admin_tests", admin=True) and ok
    if name in EXTENSION_LINES:
        ok = run_stand_in(leo, name, "extension_tests", admin=False, extension=True) and ok
    if name in RETIRE_LINES:
        ok = run_stand_in(leo, name, RETIRE_LINES[name][0], admin=True, retire=True) and ok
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
