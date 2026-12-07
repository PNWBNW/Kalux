#!/usr/bin/env python3
"""Measure every Kalux program against the network's deployment limits, and fail over any of them.

For each program, in a temporary copy of programs/ (the programs point at each other with
relative paths, so they are copied together, without build output), as committed:

  1. `leo build` writes the compiled program, build/<name>/<name>.aleo. Its length in bytes is the
     program size. The functions and records are read from it (`function <name>:` and
     `record <name>:` at the start of a line).
  2. `leo synthesize <name>.aleo --local` makes the proving and verifying key of every function and
     the translation key of every record, as a deployment carries them, and writes each circuit's
     counts as JSON. The runner fails unless it finds exactly one key per function and one per
     record, so a function that was skipped can never pass as small.

Then, per program, it sums the constraints and the variables of every function and every record
translation, and checks the sums and the size against the limits below. A program is measured
alone, one after the other, kalux_letters_v1 first (the largest), and nothing is sent to the
network: Leo is given an endpoint that cannot answer, and `--local` builds every import from
programs/.

Testnet passed ConsensusVersion::V23 at height 22,079,000 on 2026-11-30 (the block's own
timestamp; it read 22,303,664 on 2026-12-07; v4.13.1 stops at V22). Every snarkVM release that
knows V23 (v5.0.0-rc.1, commit d861c382, 2026-11-25; v5.0.0, commit 33ed5c81, 2026-12-01, which
snarkOS v5.0.0 pins; v5.1.0-rc.1, commit 4cd94986, 2026-12-04, which schedules V24 on testnet at
height 22,366,000, about 2026-12-08 at 2.2 seconds a block) has the four limits below. Which of them the validators run cannot be read from the explorer. The lines quoted are
v5.0.0's; v5.1.0-rc.1's are the same text one line lower in console/network/src/lib.rs.

  - Constraints: console/network/src/lib.rs:202
      `const MAX_DEPLOYMENT_CONSTRAINTS_V2: u64 = 1 << 22; // 4,194,304 constraints`
    enforced from V19 in synthesizer/process/src/stack/deploy.rs:257-275 on
    `deployment.num_combined_constraints()`, the sum over every function's verifying key and
    every record's translation key (ledger/block/src/transaction/deployment/mod.rs:258).
  - Variables: console/network/src/lib.rs:199
      `const MAX_DEPLOYMENT_VARIABLES_V2: u64 = 1 << 22; // 4,194,304 variables`
    enforced in the same place on `deployment.num_combined_variables()` (deployment/mod.rs:219),
    the sum of each key's `num_variables`. That is the number written at the end of each
    verifying key's bytes (synthesizer/snark/src/verifying_key/bytes.rs:59), the same number
    `leo synthesize` reports as "Variables" (checked on kalux_cards_v1's two keys, 2026-12-07).
  - Program size: console/network/src/lib.rs:271-275
      `const MAX_PROGRAM_SIZE ... (ConsensusVersion::V16, 2_048_000), // 2048 kB`
    checked by synthesizer/program/src/lib.rs:1257-1271 (`check_program_size`) on the length of
    the program's text, called from synthesizer/src/vm/verify.rs:458.
  - Deployment transaction size: console/network/src/lib.rs:321-325
      `const MAX_TRANSACTION_SIZE ... (ConsensusVersion::V16, 2_304_000), // 2304 kB`
    The runner cannot build a deployment transaction without a key, so it estimates one with
    snarkVM's own formula for this limit (lib.rs:318-319):
      C + program size + (673 + 58) * (functions + records), with C = 2,367 bytes.

The counts come from the snarkVM inside Leo 4.4.6 (4.12.0). The network checks the counts carried
in the verifying keys a deployment holds, which the deploying Leo makes the same way; a newer
snarkVM could count a circuit differently, so measure again with the Leo that will deploy.

A sum at 90% of a limit or more is marked "near" and does not fail.

Usage:
  python3 -I programs/measure.py --leo <path to leo 4.4.6>
      [--json FILE] [--markdown FILE] [--write-readme | --check-readme] [program ...]
  python3 -I programs/measure.py --self-test      (no Leo; the checks themselves, with must-fail cases)

--markdown appends the tables to FILE (CI passes $GITHUB_STEP_SUMMARY). --write-readme replaces
the measured section of programs/README.md, between its two `measure.py` marker lines.
--check-readme fails when that section's table rows and list lines differ from this measurement
(the date, the Leo version and the run time are not compared), so the README cannot keep counts a
program change made stale.
"""

from __future__ import annotations

import argparse
import datetime
import json
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
README = ROOT / "README.md"

# kalux_letters_v1 first: it is the one nearest the constraint limit.
PROGRAMS = ["kalux_letters_v1", "kalux_names_v1", "kalux_jobs_v1", "kalux_listings_v1"]
PROGRAMS += ["kalux_requests_v1", "kalux_cards_v1", "kalux_opportunities_v1", "kalux_marks_v1"]
PROGRAMS += ["kalux_credentials_v1", "kalux_reviews_v1"]

# snarkVM v5.0.0, console/network/src/lib.rs (see the module comment for each line and its use).
MAX_DEPLOYMENT_CONSTRAINTS = 1 << 22  # 4,194,304; lib.rs:202, MAX_DEPLOYMENT_CONSTRAINTS_V2
MAX_DEPLOYMENT_VARIABLES = 1 << 22  # 4,194,304; lib.rs:199, MAX_DEPLOYMENT_VARIABLES_V2
MAX_PROGRAM_SIZE = 2_048_000  # bytes; lib.rs:274, MAX_PROGRAM_SIZE from ConsensusVersion::V16
MAX_TRANSACTION_SIZE = 2_304_000  # bytes; lib.rs:324, MAX_TRANSACTION_SIZE from ConsensusVersion::V16
# lib.rs:318-319: MAX_TRANSACTION_SIZE = C + MAX_PROGRAM_SIZE + (673 + 58) * (MAX_FUNCTIONS + MAX_RECORDS),
# "C = fixed size components (Up to 2367 bytes)". 673 is a verifying key's size, 58 a certificate's.
TX_FIXED_BYTES = 2_367
TX_BYTES_PER_KEY = 673 + 58

NEAR = 0.9  # a sum at 90% of its limit or more is marked "near"

# An endpoint that cannot answer: the measurement reads nothing from any network.
NO_ENDPOINT = "http://127.0.0.1:9"

MARK_BEGIN = "<!-- measure.py: begin (generated by `python3 -I programs/measure.py --write-readme`; do not edit by hand) -->"
MARK_END = "<!-- measure.py: end -->"


def declared(aleo_text: str) -> tuple[list[str], list[str]]:
    """The functions and the records the compiled program declares, in order."""
    functions = re.findall(r"^function ([A-Za-z0-9_]+):", aleo_text, flags=re.M)
    records = re.findall(r"^record ([A-Za-z0-9_]+):", aleo_text, flags=re.M)
    return functions, records


def evaluate(name: str, program_bytes: int, functions: list[str], records: list[str],
             keys: list[dict]) -> dict:
    """Sum one program's keys and check them against every limit.

    `keys` is the "functions" list of `leo synthesize --json-output`: one entry per function and
    per record translation, each {"name", "circuit_info": {"num_constraints", "num_variables"}}.
    Returns the measurement, with `errors` (each fails the run) and `near` (each is reported).
    """
    errors: list[str] = []
    near: list[str] = []
    seen: dict[str, dict] = {}
    for key in keys:
        key_name = key.get("name")
        info = key.get("circuit_info") or {}
        constraints, variables = info.get("num_constraints"), info.get("num_variables")
        if not isinstance(key_name, str) or not isinstance(constraints, int) or not isinstance(variables, int):
            errors.append(f"{name}: a key without a name or counts: {key!r}")
            continue
        if key_name in seen:
            errors.append(f"{name}: two keys named {key_name}")
            continue
        seen[key_name] = {"name": key_name, "constraints": constraints, "variables": variables}
    expected = functions + records
    if len(set(expected)) != len(expected):
        errors.append(f"{name}: a function and a record share a name, so their keys cannot be told apart")
    missing = [item for item in expected if item not in seen]
    unknown = [item for item in seen if item not in expected]
    if not functions:
        errors.append(f"{name}: the compiled program declares no function")
    if missing:
        errors.append(f"{name}: no key for {missing} (every function and every record must be synthesized)")
    if unknown:
        errors.append(f"{name}: keys for {unknown}, which the compiled program does not declare")
    function_rows = [seen[item] for item in functions if item in seen]
    record_rows = [seen[item] for item in records if item in seen]
    constraints = sum(row["constraints"] for row in function_rows + record_rows)
    variables = sum(row["variables"] for row in function_rows + record_rows)
    tx_estimate = TX_FIXED_BYTES + program_bytes + TX_BYTES_PER_KEY * (len(functions) + len(records))
    for label, value, limit in (
        ("constraints", constraints, MAX_DEPLOYMENT_CONSTRAINTS),
        ("variables", variables, MAX_DEPLOYMENT_VARIABLES),
        ("program size in bytes", program_bytes, MAX_PROGRAM_SIZE),
        ("deployment transaction in bytes (estimated)", tx_estimate, MAX_TRANSACTION_SIZE),
    ):
        if value > limit:
            errors.append(f"{name}: {label} {value:,} is over the limit of {limit:,} by {value - limit:,}")
        elif value >= NEAR * limit:
            near.append(f"{name}: {label} {value:,} is {100 * value / limit:.1f}% of the limit of {limit:,}"
                        f" ({limit - value:,} to spare)")
    return {
        "program": name,
        "program_bytes": program_bytes,
        "transaction_bytes_estimate": tx_estimate,
        "functions": function_rows,
        "records": record_rows,
        "constraints": constraints,
        "variables": variables,
        "errors": errors,
        "near": near,
    }


def percent(value: int, limit: int) -> str:
    return f"{100 * value / limit:.1f}%"


def markdown(results: list[dict], meta: dict) -> str:
    lines = [
        f"Measured {meta['date']} with `programs/measure.py` ({meta['leo']}; `leo build` and"
        f" `leo synthesize`, the programs as committed). Limits from snarkVM v5.0.0, the same in"
        f" every release that knows V23 (v5.0.0-rc.1 to v5.1.0-rc.1); where each is written is in"
        f" \"The limits\" above, in programs/README.md. Run time: {meta['seconds']:,.0f} seconds for"
        f" {len(results)} programs.",
        "",
        "| Program | Program size (bytes) | Deployment, estimated (bytes) | Functions, records | Constraints | Of 4,194,304 | Variables | Of 4,194,304 |",
        "|---|---|---|---|---|---|---|---|",
    ]
    for result in results:
        lines.append(
            f"| `{result['program']}` | {result['program_bytes']:,} | {result['transaction_bytes_estimate']:,}"
            f" | {len(result['functions'])}, {len(result['records'])} | {result['constraints']:,}"
            f" | {percent(result['constraints'], MAX_DEPLOYMENT_CONSTRAINTS)} | {result['variables']:,}"
            f" | {percent(result['variables'], MAX_DEPLOYMENT_VARIABLES)} |"
        )
    lines += [
        "",
        f"The program size limit is {MAX_PROGRAM_SIZE:,} bytes, the deployment transaction limit"
        f" {MAX_TRANSACTION_SIZE:,} bytes; the largest program here is"
        f" {max(r['program_bytes'] for r in results):,} bytes"
        f" ({percent(max(r['program_bytes'] for r in results), MAX_PROGRAM_SIZE)} of its limit).",
    ]
    near = [line for result in results for line in result["near"]]
    over = [line for result in results for line in result["errors"]]
    if over:
        lines += ["", "**Over a limit:**", ""] + [f"- {line}" for line in over]
    if near:
        lines += ["", "**Within 10% of a limit:**", ""] + [f"- {line}" for line in near]
    lines += [
        "",
        "Constraints and variables of every key a deployment carries (a function's, or a record's"
        " translation key):",
        "",
        "| Program | Key | Kind | Constraints | Variables |",
        "|---|---|---|---|---|",
    ]
    for result in results:
        for kind, rows in (("function", result["functions"]), ("record", result["records"])):
            for row in rows:
                lines.append(f"| `{result['program']}` | `{row['name']}` | {kind} | {row['constraints']:,}"
                             f" | {row['variables']:,} |")
    return "\n".join(lines) + "\n"


def run(command: list[str], cwd: Path) -> tuple[int, str]:
    result = subprocess.run(command, cwd=cwd, capture_output=True, text=True)
    return result.returncode, (result.stdout + result.stderr)


def measure_one(leo: str, copy: Path, name: str) -> dict:
    folder = copy / name
    network = ["--network", "testnet", "--endpoint", NO_ENDPOINT]
    code, output = run([leo, "build", *network], folder)
    built = folder / "build" / name / f"{name}.aleo"
    if code != 0 or not built.is_file():
        return {"program": name, "errors": [f"{name}: leo build failed (exit {code})\n{output[-4000:]}"], "near": []}
    text = built.read_bytes()
    functions, records = declared(text.decode("utf-8"))
    out = copy / f"{name}.synthesize.json"
    code, output = run([leo, "synthesize", f"{name}.aleo", "--local", *network, f"--json-output={out}"], folder)
    if code != 0 or not out.is_file():
        return {"program": name, "errors": [f"{name}: leo synthesize failed (exit {code})\n{output[-4000:]}"], "near": []}
    data = json.loads(out.read_text())
    if data.get("program") != f"{name}.aleo" or not isinstance(data.get("functions"), list):
        return {"program": name, "errors": [f"{name}: leo synthesize wrote an unexpected file: {str(data)[:400]}"], "near": []}
    return evaluate(name, len(text), functions, records, data["functions"])


def readme_section(text: str) -> tuple[str, str, str]:
    """The README split at its marker lines: what is before, between and after them."""
    if text.count(MARK_BEGIN) != 1 or text.count(MARK_END) != 1 or text.index(MARK_BEGIN) > text.index(MARK_END):
        raise SystemExit("programs/README.md must hold each measure.py marker line exactly once, begin before end")
    head, rest = text.split(MARK_BEGIN)
    between, tail = rest.split(MARK_END)
    return head, between, tail


def write_readme(section: str) -> None:
    head, _, tail = readme_section(README.read_text())
    README.write_text(head + MARK_BEGIN + "\n\n" + section + "\n" + MARK_END + tail)


def compared_lines(section: str) -> list[str]:
    """The lines --check-readme compares: every table row and every list line, in order.

    The opening sentence (date, Leo version, run time) changes on every run and is left out."""
    return [line.rstrip() for line in section.splitlines() if line.startswith(("|", "- "))]


def readme_differences(section: str, readme_text: str) -> list[str]:
    """How the README's generated section differs from a fresh one; empty when it is current."""
    _, between, _ = readme_section(readme_text)
    fresh, written = compared_lines(section), compared_lines(between)
    if fresh == written:
        return []
    differences = [f"in the README, not measured now: {line}" for line in written if line not in fresh]
    differences += [f"measured now, not in the README: {line}" for line in fresh if line not in written]
    return differences or ["the same lines in another order"]


def self_test() -> int:
    """The checks, without Leo: each must-pass case passes and each must-fail case fails."""
    def key(name: str, constraints: int, variables: int) -> dict:
        return {"name": name, "circuit_info": {"num_constraints": constraints, "num_variables": variables}}

    aleo = "program p.aleo;\n\nrecord R:\n    owner as address.private;\n\nfunction f:\n    input r0 as u8.public;\n\nfunction g:\n"
    functions, records = declared(aleo)
    cases = [
        ("declared reads functions and records", (functions, records) == (["f", "g"], ["R"])),
    ]
    good = evaluate("p", 1_000, functions, records, [key("f", 10, 12), key("g", 20, 22), key("R", 5, 6)])
    cases += [
        ("a program within every limit passes", good["errors"] == [] and good["near"] == []),
        ("constraints are summed over functions and records", good["constraints"] == 35),
        ("variables are summed over functions and records", good["variables"] == 40),
        ("the transaction estimate follows snarkVM's formula", good["transaction_bytes_estimate"] == 2_367 + 1_000 + 731 * 3),
    ]
    half = MAX_DEPLOYMENT_CONSTRAINTS // 2
    exact = evaluate("p", 1_000, functions, [], [key("f", half, half), key("g", half, half)])
    cases.append(("exactly at the limits passes, marked near", exact["errors"] == [] and len(exact["near"]) == 2))
    must_fail = {
        "one constraint over": evaluate("p", 1_000, functions, [], [key("f", half, 10), key("g", half + 1, 10)]),
        "one variable over": evaluate("p", 1_000, functions, [], [key("f", 10, half), key("g", 10, half + 1)]),
        "a record's translation key pushes it over": evaluate(
            "p", 1_000, functions, records, [key("f", half, 1), key("g", half, 1), key("R", 1, 1)]),
        "one byte over the program size": evaluate("p", MAX_PROGRAM_SIZE + 1, functions, [], [key("f", 1, 1), key("g", 1, 1)]),
        "a function with no key": evaluate("p", 1_000, functions, [], [key("f", 1, 1)]),
        "a record with no key": evaluate("p", 1_000, functions, records, [key("f", 1, 1), key("g", 1, 1)]),
        "a key for something not declared": evaluate("p", 1_000, functions, [], [key("f", 1, 1), key("g", 1, 1), key("h", 1, 1)]),
        "the same key twice": evaluate("p", 1_000, functions, [], [key("f", 1, 1), key("g", 1, 1), key("g", 1, 1)]),
        "a key without counts": evaluate("p", 1_000, functions, [], [key("f", 1, 1), {"name": "g", "circuit_info": {}}]),
        "no function at all": evaluate("p", 1_000, [], [], []),
    }
    cases += [(f"fails: {label}", bool(result["errors"])) for label, result in must_fail.items()]
    first_near = -(-9 * MAX_DEPLOYMENT_CONSTRAINTS // 10)  # the smallest count at 90% or more
    near = evaluate("p", 1_000, functions, [], [key("f", first_near, 1), key("g", 0, 1)])
    cases.append(("90% of a limit is marked near and passes", near["errors"] == [] and len(near["near"]) == 1))
    under = evaluate("p", 1_000, functions, [], [key("f", first_near - 1, 1), key("g", 0, 1)])
    cases.append(("just under 90% is not marked near", under["near"] == []))
    section = markdown([good], {"date": "2026-01-01", "leo": "leo x", "seconds": 1.0})
    readme = f"# Programs\n\n{MARK_BEGIN}\n\n{section}\n{MARK_END}\n\nAfter.\n"
    cases.append(("a README written from this measurement matches it", readme_differences(section, readme) == []))
    later = markdown([good], {"date": "2026-02-02", "leo": "leo y", "seconds": 99.0})
    cases.append(("another date, Leo version or run time still matches", readme_differences(later, readme) == []))
    stale = evaluate("p", 1_000, functions, records, [key("f", 11, 12), key("g", 20, 22), key("R", 5, 6)])
    stale_section = markdown([stale], {"date": "2026-01-01", "leo": "leo x", "seconds": 1.0})
    cases.append(("fails: one constraint count changed since the README was written",
                  bool(readme_differences(stale_section, readme))))
    nearer = markdown([exact], {"date": "2026-01-01", "leo": "leo x", "seconds": 1.0})
    cases.append(("fails: a program now near a limit that the README does not list",
                  bool(readme_differences(nearer, readme))))
    dropped = readme.replace(section.splitlines()[-1] + "\n", "")
    cases.append(("fails: a row missing from the README", bool(readme_differences(section, dropped))))
    for label, broken in (("no end marker", readme.replace(MARK_END, "")),
                          ("two begin markers", MARK_BEGIN + "\n" + readme)):
        try:
            readme_differences(section, broken)
            cases.append((f"fails: a README with {label}", False))
        except SystemExit:
            cases.append((f"fails: a README with {label}", True))
    failed = [label for label, ok in cases if not ok]
    for label, ok in cases:
        print(f"{'ok  ' if ok else 'FAIL'} {label}")
    print(f"{len(cases) - len(failed)} of {len(cases)} self-test cases passed")
    return 1 if failed else 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--leo", default="leo", help="path to the leo binary (default: leo on PATH)")
    parser.add_argument("--json", type=Path, help="write the measurement as JSON to this file")
    parser.add_argument("--markdown", type=Path, help="append the tables as Markdown to this file")
    parser.add_argument("--write-readme", action="store_true", help="replace the measured section of programs/README.md")
    parser.add_argument("--check-readme", action="store_true",
                        help="fail when the measured section of programs/README.md differs from this measurement")
    parser.add_argument("--self-test", action="store_true", help="test the checks without Leo, and exit")
    parser.add_argument("programs", nargs="*", default=PROGRAMS)
    args = parser.parse_args()
    if args.self_test:
        return self_test()
    unknown = [name for name in args.programs if name not in PROGRAMS]
    if unknown:
        print(f"unknown programs: {unknown}; known: {PROGRAMS}")
        return 2
    # Every program folder must be in PROGRAMS, so a new program is never left unmeasured.
    found = {path.parent.name for path in ROOT.glob("*/program.json") if path.parent.name != "testing"}
    if found != set(PROGRAMS):
        print(f"FAIL - program folders not in PROGRAMS: {sorted(found - set(PROGRAMS))};"
              f" in PROGRAMS but no folder: {sorted(set(PROGRAMS) - found)}")
        return 1
    if (args.write_readme or args.check_readme) and args.programs != PROGRAMS:
        print("--write-readme and --check-readme measure every program; give no program names with them")
        return 2
    if args.write_readme and args.check_readme:
        print("give --write-readme or --check-readme, not both")
        return 2
    if args.check_readme:
        readme_section(README.read_text())  # fail on broken markers before the long run, not after it
    version = subprocess.run([args.leo, "--version"], capture_output=True, text=True).stdout.strip()
    print(f"{version}; limits: {MAX_DEPLOYMENT_CONSTRAINTS:,} constraints, {MAX_DEPLOYMENT_VARIABLES:,} variables,"
          f" {MAX_PROGRAM_SIZE:,} program bytes, {MAX_TRANSACTION_SIZE:,} transaction bytes (snarkVM v5.0.0)")
    started = time.monotonic()
    results: list[dict] = []
    with tempfile.TemporaryDirectory(prefix="kalux-measure-") as tmp:
        copy = Path(tmp) / "programs"
        shutil.copytree(ROOT, copy, ignore=shutil.ignore_patterns("build", "outputs", "__pycache__"))
        for name in args.programs:
            began = time.monotonic()
            result = measure_one(args.leo, copy, name)
            result["seconds"] = round(time.monotonic() - began, 1)
            results.append(result)
            if "constraints" in result:
                print(f"{name}: {result['program_bytes']:,} bytes, {len(result['functions'])} functions,"
                      f" {len(result['records'])} records, {result['constraints']:,} constraints"
                      f" ({percent(result['constraints'], MAX_DEPLOYMENT_CONSTRAINTS)}),"
                      f" {result['variables']:,} variables ({percent(result['variables'], MAX_DEPLOYMENT_VARIABLES)}),"
                      f" {result['seconds']} s", flush=True)
                for row in result["functions"] + result["records"]:
                    print(f"    {row['name']}: {row['constraints']:,} constraints, {row['variables']:,} variables")
            for line in result["near"]:
                print(f"NEAR - {line}")
            for line in result["errors"]:
                print(f"FAIL - {line}")
    meta = {
        "date": datetime.datetime.now(datetime.timezone.utc).date().isoformat(),
        "leo": version,
        "seconds": time.monotonic() - started,
        "limits": {
            "constraints": MAX_DEPLOYMENT_CONSTRAINTS,
            "variables": MAX_DEPLOYMENT_VARIABLES,
            "program_bytes": MAX_PROGRAM_SIZE,
            "transaction_bytes": MAX_TRANSACTION_SIZE,
            "source": "snarkVM v5.0.0, console/network/src/lib.rs",
        },
    }
    failed = [line for result in results for line in result["errors"]]
    measured = [result for result in results if "constraints" in result]
    if args.json:
        args.json.write_text(json.dumps({**meta, "programs": results}, indent=2) + "\n")
    if measured:
        section = markdown(measured, meta)
        if args.markdown:
            with args.markdown.open("a") as handle:
                handle.write("## Program sizes against the deployment limits\n\n" + section)
        if args.write_readme and not failed:
            write_readme(section)
        if args.check_readme and not failed:
            differences = readme_differences(section, README.read_text())
            for line in differences:
                print(f"FAIL - programs/README.md is out of date: {line}")
            if differences:
                print("Run `python3 -I programs/measure.py --leo <leo> --write-readme` and commit the result.")
                failed.append("programs/README.md is out of date")
    print(f"{len(measured)} of {len(results)} programs measured in {meta['seconds']:,.0f} s;"
          f" {len(failed)} over a limit, not measured or out of date in the README")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
