#!/usr/bin/env python3
"""Fail the build when a package reaches past its layer (CLAUDE.md, rules K-02, K-07, K-08, K-09, K-10).

The layers, lowest first: crypto, then vault and core, then chain, then wallet, then the app.
  - crypto, vault and core never touch the network: no fetch, XMLHttpRequest or WebSocket.
  - crypto, vault and core never import chain or wallet; chain never imports wallet.
  - Only vault opens IndexedDB. localStorage and sessionStorage are used only in the files
    listed in ALLOWED_STORAGE (small display preferences, never account data).
  - Only wallet imports the Shield adapter packages.
  - Nothing imports from Hewn: no "@pnw/" import and no path that leaves the repository.
  - Program and function names are written out only in @kalux/chain's table files (K-09). The
    names are read from chain's tables each run (program_names.ts, program_table.ts,
    function_table.ts), so the list cannot drift. Outside those files:
      - no program name, no ".aleo" id and no "credits.aleo", in app/ or any package;
      - in app/, chain's other files and wallet, no string that is a function name ("register");
        these layers can import chain and take every name from it;
      - in crypto, vault and core, which sit below chain and cannot import it, a function name
        with an underscore ("send_many"), or a function name used as one (`function: "post"`,
        compared with a `.function`). Their own words that happen to match a short function
        name, such as core's "send" and "close" for an application, are theirs.
    The typed call helper of chain's three bindings, `call("register", ...)`, may name a function:
    TypeScript checks its argument against the table. The app's tests are read too and take the
    names from chain's exports; the packages' own tests are not (chain's test its tables and
    the wallet's test its checks, so they must name what they test).

Comments are taken out by reading the source as tokens (strings, template literals, regular
expressions, comments), so a "//" inside a string does not hide the rest of its line.
Test files (*.test.ts, *.test.tsx) are read too, except for the network and storage rules.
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


# Chain's table files: the only place a program or function name is written out (K-09).
CHAIN_SRC = "packages/chain/src/"
CHAIN_TABLES = tuple(CHAIN_SRC + f for f in ("program_names.ts", "deployments.ts", "program_table.ts", "function_table.ts"))
# Chain's bindings, whose typed call helper `call("name", ...)` may name a function of its table.
CHAIN_BINDINGS = tuple(CHAIN_SRC + "programs/" + f for f in ("names.ts", "letters.ts", "jobs.ts"))
TYPED_CALL = re.compile(r"""\bcall\(\s*$""")
ALEO_ID = re.compile(r"[A-Za-z0-9_]+\.aleo\b")
FUNCTION_BEFORE = re.compile(r"(?:\b(?:function|fn)\s*:|\.function\s*[!=]==?)\s*$")
FUNCTION_AFTER = re.compile(r"\s*[!=]==?\s*[\w$.?]*\.function\b")

# A "/" after one of these starts a regular expression; after anything else it divides. "<" is
# left out: in a .tsx file "</" closes a tag.
REGEX_AFTER = set("(,=:[!&|?{};+-*%~^>")
REGEX_KEYWORDS = {"return", "typeof", "case", "do", "else", "in", "of", "new", "delete", "void", "throw", "yield", "await", "instanceof"}


class Source:
    """One file read as tokens.

    code     the text with every comment replaced by spaces; line breaks are kept, so offsets
             and line numbers match the file
    masked   the same, with the inside of every string and template literal blanked too
    strings  each string or template literal: (offset of its opening quote, its text, whether it
             is plain text with no ${...} in it)

    A quote that is not closed on its own line is taken as text, not a string: in a .tsx file
    that is JSX text such as "don't". It is a careful reading, not a full parser: it is right
    for the code this repository writes and errs towards reading more as code.
    """

    def __init__(self, text: str):
        self.text = text
        self.code: list[str] = []
        self.masked: list[str] = []
        self.strings: list[tuple[int, str, bool]] = []
        self.last = ""
        self.in_word = False
        self._code(0, nested=False)
        self.code_text = "".join(self.code)
        self.masked_text = "".join(self.masked)

    def line_of(self, offset: int) -> int:
        return self.text.count("\n", 0, offset) + 1

    def _put(self, piece: str, masked: str | None = None) -> None:
        self.code.append(piece)
        self.masked.append(piece if masked is None else masked)

    def _note(self, token: str) -> None:
        """Remembers the last thing of code read, to tell a regular expression from a division."""
        if token.isspace():
            self.in_word = False
            return
        word = token[:1].isalnum() or token[:1] in "_$"
        self.last = self.last + token if (word and self.in_word) else token
        self.in_word = word

    def _regex_may_start(self) -> bool:
        return self.last == "" or self.last in REGEX_AFTER or self.last in REGEX_KEYWORDS

    def _code(self, i: int, nested: bool) -> int:
        """Reads code from i. Nested inside a template's ${...}: stops at its closing brace and returns its offset."""
        t, n, depth = self.text, len(self.text), 0
        while i < n:
            c = t[i]
            nxt = t[i + 1] if i + 1 < n else ""
            if c == "/" and nxt == "/":
                j = t.find("\n", i)
                j = n if j < 0 else j
                self._put(" " * (j - i))
                i = j
                continue
            if c == "/" and nxt == "*":
                j = t.find("*/", i + 2)
                j = n if j < 0 else j + 2
                blank = re.sub(r"[^\n]", " ", t[i:j])
                self._put(blank)
                i = j
                continue
            if c in "'\"":
                j = i + 1
                while j < n and t[j] != c and t[j] != "\n":
                    j += 2 if t[j] == "\\" else 1
                if j < n and t[j] == c:
                    self.strings.append((i, t[i + 1 : j], True))
                    self._put(t[i : j + 1], c + re.sub(r"[^\n]", " ", t[i + 1 : j]) + c)
                    self._note("x")
                    self.in_word = False
                    i = j + 1
                    continue
                self._put(c)
                self._note(c)
                i += 1
                continue
            if c == "`":
                i = self._template(i)
                self._note("x")
                self.in_word = False
                continue
            if c == "/" and self._regex_may_start():
                j, in_class = i + 1, False
                while j < n and t[j] != "\n":
                    if t[j] == "\\":
                        j += 2
                        continue
                    if t[j] == "[":
                        in_class = True
                    elif t[j] == "]":
                        in_class = False
                    elif t[j] == "/" and not in_class:
                        break
                    j += 1
                if j < n and t[j] == "/":
                    j += 1
                    while j < n and t[j].isalpha():
                        j += 1
                    self._put(t[i:j])
                    self._note("x")
                    self.in_word = False
                    i = j
                    continue
            if nested:
                if c == "{":
                    depth += 1
                elif c == "}":
                    if depth == 0:
                        return i
                    depth -= 1
            self._put(c)
            self._note(c)
            i += 1
        return i

    def _template(self, i: int) -> int:
        """Reads a template literal opening at i; returns the offset after its closing backtick."""
        t, n = self.text, len(self.text)
        self._put("`")
        j, text, plain = i + 1, [], True
        while j < n:
            ch = t[j]
            if ch == "\\":
                piece = t[j : j + 2]
                text.append(piece)
                self._put(piece, re.sub(r"[^\n]", " ", piece))
                j += 2
                continue
            if ch == "`":
                break
            if ch == "$" and j + 1 < n and t[j + 1] == "{":
                plain = False
                text.append("${}")
                self._put("${")
                self.last, self.in_word = "{", False
                j = self._code(j + 2, nested=True)
                if j < n:
                    self._put("}")
                    j += 1
                continue
            text.append(ch)
            self._put(ch, ch if ch == "\n" else " ")
            j += 1
        self.strings.append((i, "".join(text), plain))
        if j < n:
            self._put("`")
            j += 1
        return j


def braced(text: str, open_at: int) -> str:
    """What is between the brace or bracket at open_at and the one that closes it."""
    pairs = {"{": "}", "[": "]", "(": ")"}
    depth = 0
    for k in range(open_at, len(text)):
        if text[k] in pairs:
            depth += 1
        elif text[k] in pairs.values():
            depth -= 1
            if depth == 0:
                return text[open_at + 1 : k]
    raise ValueError("unbalanced")


def top_level_keys(body: str) -> list[str]:
    """The keys of an object literal's body (masked text), at its own level only."""
    keys, depth, at_key = [], 0, True
    for m in re.finditer(r"[{}\[\]()]|,|[A-Za-z_$][\w$]*(?=\s*:)", body):
        tok = m.group(0)
        if tok in "{[(":
            depth += 1
        elif tok in "}])":
            depth -= 1
        elif tok == ",":
            at_key = depth == 0
        elif depth == 0 and at_key:
            keys.append(tok)
            at_key = False
    return keys


class ChainNames:
    """Program names, the credits program's id and function names, read from chain's tables."""

    def __init__(self) -> None:
        self.programs: list[str] = []
        self.credits = ""
        self.functions: set[str] = set()
        self.problems: list[str] = []
        try:
            self._read()
        except (OSError, ValueError) as err:
            self.problems.append(f"{CHAIN_SRC}: could not read the program and function tables ({err})")
        if not self.problems and not (self.programs and self.credits and self.functions):
            self.problems.append(f"{CHAIN_SRC}: the program and function tables read as empty; this check must be updated with them")

    @staticmethod
    def _source(name: str) -> Source:
        return Source((ROOT / CHAIN_SRC / name).read_text("utf-8"))

    def _read(self) -> None:
        names = self._source("program_names.ts")
        m = re.search(r"\bPROGRAM_NAMES\s*=\s*\[", names.masked_text)
        if not m:
            raise ValueError("no PROGRAM_NAMES in program_names.ts")
        end = m.end() + len(braced(names.masked_text, m.end() - 1))
        self.programs = [s for at, s, plain in names.strings if m.end() <= at < end and plain]

        table = self._source("program_table.ts")
        m = re.search(r"\bCREDITS_PROGRAM_ID\s*=\s*", table.masked_text)
        found = [s for at, s, plain in table.strings if m and at == m.end() and plain]
        if not found:
            raise ValueError("no CREDITS_PROGRAM_ID in program_table.ts")
        self.credits = found[0]

        functions = self._source("function_table.ts")
        text = functions.masked_text
        m = re.search(r"\bexport const FUNCTIONS\s*=\s*\{", text)
        if not m:
            raise ValueError("no FUNCTIONS in function_table.ts")
        entries = braced(text, m.end() - 1)
        for program, value in re.findall(r"([A-Za-z_]\w*)\s*:\s*([A-Za-z_]\w*|\{[^{}]*\})", entries):
            if program not in self.programs:
                raise ValueError(f"FUNCTIONS names {program}, which is not in PROGRAM_NAMES")
            if value.startswith("{"):
                self.functions.update(top_level_keys(value[1:-1]))
                continue
            d = re.search(rf"\bconst {value}\s*=\s*\{{", text)
            if not d:
                raise ValueError(f"no const {value} in function_table.ts")
            self.functions.update(top_level_keys(braced(text, d.end() - 1)))

    def strays(self, rel: str, src: Source) -> list[str]:
        """Each program id, .aleo id or function name written out in a file's code."""
        found: list[str] = []
        for program in self.programs:
            for m in re.finditer(rf"(?<![\w$]){re.escape(program)}(?![\w$])", src.code_text):
                found.append(f"line {src.line_of(m.start())}: names the program {program}")
        if self.credits:
            for m in re.finditer(re.escape(self.credits), src.code_text):
                found.append(f"line {src.line_of(m.start())}: writes out {self.credits}")
        for at, text, plain in src.strings:
            for m in ALEO_ID.finditer(text):
                if m.group(0) != self.credits:
                    found.append(f"line {src.line_of(at)}: writes out the program id {m.group(0)}")
            if not (plain and text in self.functions):
                continue
            before = src.masked_text[max(0, at - 40) : at]
            if rel in CHAIN_BINDINGS and TYPED_CALL.search(before):
                continue
            if rel.startswith(OFFLINE) and "_" not in text and not self._as_function(src, at, len(text) + 2):
                continue
            found.append(f'line {src.line_of(at)}: writes out "{text}", a function name in chain\'s table')
        return sorted(found, key=lambda f: int(f.split(":")[0].split()[1]))

    @staticmethod
    def _as_function(src: Source, at: int, length: int) -> bool:
        """Whether the string at `at` is used as a function of a call: given to a key named
        function or fn, or compared with a `.function`."""
        before = src.masked_text[max(0, at - 40) : at]
        after = src.masked_text[at + length : at + length + 60]
        return bool(FUNCTION_BEFORE.search(before) or FUNCTION_AFTER.match(after))


# Samples the K-09 scan must read right, run on every check so a change to the reader that
# breaks it fails here and not quietly. Each: (file, source, what it must report, by line).
SELF_TEST = (
    (
        "app/src/sample.ts",
        'const a = "x//y", b = "register"; // "send" in a comment\n'
        "const r = /https?:\\/\\//.test(a) ? \"send_many\" : '//';\n"
        "/* \"remove\" in a block comment */ const t = `post`;\n"
        "const w = 'it\\'s \"fine\"'; const u = `${a}//${\"update\"}`;\n",
        {1: "register", 2: "send_many", 3: "post", 4: "update"},
    ),
    (
        "app/src/sample.tsx",
        "export const X = () => <p>Don't {\"close\"}</p>;\n",
        {1: "close"},
    ),
    (
        "packages/core/src/sample.ts",
        'const a = { action: "send" }, b = { function: "send" };\nconst c = "claim_reserved";\nconst d = x.function === "close";\n',
        {1: "send", 2: "claim_reserved", 3: "close"},
    ),
)


def self_test(chain: "ChainNames") -> list[str]:
    """Runs SELF_TEST with the names read from chain's tables. Returns what went wrong."""
    problems = []
    if not chain.programs:
        return problems
    program, credits = chain.programs[0], chain.credits
    extra = f'const p = "{program}", c = "{credits}"; // {program}\n'
    for rel, text, expected in SELF_TEST:
        lines = text.count("\n")
        want = {line: [f'"{name}"'] for line, name in expected.items()}
        want[lines + 1] = [program, credits]
        got: dict[int, list[str]] = {}
        for stray in chain.strays(rel, Source(text + extra)):
            line = int(stray.split(":")[0].split()[1])
            got.setdefault(line, []).append(stray)
        for line in sorted(set(want) | set(got)):
            found = got.get(line, [])
            if len(found) != len(want.get(line, [])) or not all(any(w in f for f in found) for w in want.get(line, [])):
                problems.append(f"scripts/check_boundaries.py: the K-09 reader is wrong on {rel} line {line}: {found or 'nothing found'}")
    return problems


def is_test_code(rel: str) -> bool:
    return ".test." in rel or rel.endswith("/test_support.ts")


def source_files() -> list[str]:
    out = subprocess.run(
        ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "app", "packages"],
        cwd=ROOT, capture_output=True, check=True,
    )
    return [p for p in out.stdout.decode().split("\0") if p.endswith((".ts", ".tsx", ".mts", ".mjs"))]


def main() -> int:
    problems = []
    chain = ChainNames()
    problems.extend(chain.problems)
    problems.extend(self_test(chain))
    files = source_files()
    for rel in files:
        path = ROOT / rel
        if not path.is_file():
            continue
        text = path.read_text("utf-8", "replace")
        is_test = ".test." in rel
        src = Source(text)
        code = src.code_text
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
        if rel not in CHAIN_TABLES and not (rel.startswith("packages/") and is_test_code(rel)):
            for stray in chain.strays(rel, src):
                problems.append(f"{rel}: {stray} (K-09: take it from @kalux/chain's exports)")
    if problems:
        print("boundaries: FAIL", file=sys.stderr)
        for p in problems:
            print(f"  - {p}", file=sys.stderr)
        return 1
    print(
        f"boundaries: PASS - {len(files)} source files; K-09 names read from chain's tables: "
        f"{len(chain.programs)} programs, {len(chain.functions)} functions, {chain.credits}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
