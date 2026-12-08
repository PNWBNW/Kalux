#!/usr/bin/env python3
"""Fail the build when a package reaches past its layer (CLAUDE.md, rules K-02, K-07, K-08, K-09, K-10).

The layers, lowest first: crypto, then vault and core, then chain, then wallet, then the app.
  - crypto, vault and core never touch the network: no fetch or fetchLater (called or only
    named), XMLHttpRequest, WebSocket, sendBeacon, EventSource, new Image, new Audio, new Worker,
    new SharedWorker, WebTransport or RTCPeerConnection, and no module imported from a web
    address (import("https://..."), import "//..."). This reads words, not values: a global
    reached through an alias or a computed key is not seen.
  - A package never imports one above it (MAY_NOT_IMPORT): by its @kalux/ name, or by a
    relative path, which is followed to the package it lands in; no package reaches into the
    app. from "x", import "x", import("x") and require("x") are read, in any quote, with or
    without a space before the quote; in crypto,
    vault and core an import() or require() names its module as written, never computed.
  - Only vault opens IndexedDB. localStorage and sessionStorage are used only in the files
    listed in ALLOWED_STORAGE (small display preferences, never account data).
  - Only wallet imports the Shield adapter packages.
  - Nothing imports from Hewn: no "@pnw/" import and no path that leaves the repository.
  - Program and function names are written out only in @kalux/chain's table files (K-09). The
    names are read from chain's tables each run (program_names.ts, program_table.ts,
    function_table.ts), so the list cannot drift. Outside those files, in app/ and every package:
      - no program name and no "credits.aleo" anywhere in code, and no "<id>.aleo" in a string
        (a host such as "explorer.aleo.org" is not an id);
      - no string that is a function name with an underscore ("send_many"), or that holds one
        ("transition/claim_reserved", `${base}/send_many`);
      - no string that is a function name used as one (`function: "register"`, `fn: "post"`,
        compared with a `.function`). Function names include short words ("send", "post",
        "close"), which stay free for other uses;
      - none of these split across strings joined with + ("kalux_" + "jobs_v1") or hidden by
        escapes ("send\\x5fmany").
    The typed call helper of chain's bindings, `call("register", ...)`, may name a function:
    TypeScript checks its argument against the table. The app's tests are read too and take the
    names from chain's exports; chain's and the wallet's own tests are not (chain's test its
    tables and the wallet's test its checks, so they must name what they test).

Comments are taken out by reading the source as tokens (strings, template literals, regular
expressions, comments), so a "//" inside a string does not hide the rest of its line. A "/*" or a
quote that is not closed is read as text (JSX text such as "app/src/*"). For the layer, network,
storage and Hewn rules, a line-based strip of comment lines is kept as a floor: what either
reading sees as code is checked. Self-tests of both readings run on every check.
Test files (*.test.ts, *.test.tsx) are read too, except for the network, storage and IndexedDB
rules.
Standard library only. Run from the repository root: python3 -I scripts/check_boundaries.py
"""
import posixpath
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NETWORK = re.compile(
    r"\b(?:fetch\s*\(|XMLHttpRequest\b|new\s+WebSocket\b|navigator\.sendBeacon\b|EventSource\b|new\s+Image\b"
    r"|WebTransport\b|RTCPeerConnection\b|new\s+(?:Audio|Worker|SharedWorker)\b|fetchLater\s*\()"
)
# fetch named at all, not only called (const get = fetch): read on the text with strings blanked,
# so the word in a string (the passphrase word list) is not code.
BARE_FETCH = re.compile(r"\bfetch(?:Later)?\b")
# A module named in from "x", import "x", import("x") or require("x"), in any of the three quotes,
# with or without a space before it (import{a}from"x" is valid TypeScript).
IMPORT = re.compile(r"""(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s*)["'`]([^"'`]+)["'`]""")
# A module that is a web address: loading it reaches the network.
URL_MODULE = re.compile(r"^(?:https?:|wss?:|//)", re.I)
# import(...) or require(...) in crypto, vault and core must name its module as written, so the
# rules above can read it. Read on the text with strings blanked, so words in a string are not code.
LOAD_CALL = re.compile(r"(?<![\w$.])(?:import|require)\s*\(")
LITERAL_ARGUMENT = re.compile(r"""\s*(?:"[^"\n]*"|'[^'\n]*'|`[^`$\n]*`)\s*[),]""")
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
CHAIN_BINDINGS = tuple(CHAIN_SRC + "programs/" + f for f in ("names.ts", "letters.ts", "jobs.ts", "listings.ts", "requests.ts", "cards.ts"))
CHAIN_BINDINGS += tuple(CHAIN_SRC + "programs/" + f for f in ("reviews.ts", "credentials.ts"))
CHAIN_BINDINGS += tuple(CHAIN_SRC + "programs/" + f for f in ("marks.ts", "opportunities.ts"))
TYPED_CALL = re.compile(r"""\bcall\(\s*$""")
ALEO_ID = re.compile(r"(?<![\w.-])[A-Za-z0-9_]+\.aleo(?![\w.-])")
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
    strings  each string or template literal: (offset of its opening quote, its text as written,
             whether it is plain text with no ${...} in it, offset after its closing quote)

    A quote that is not closed on its own line is taken as text, not a string: in a .tsx file
    that is JSX text such as "don't". It is a careful reading, not a full parser: it is right
    for the code this repository writes and errs towards reading more as code.
    """

    def __init__(self, text: str):
        self.text = text
        self.code: list[str] = []
        self.masked: list[str] = []
        self.strings: list[tuple[int, str, bool, int]] = []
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
                if j < 0:
                    # Not closed: text, as an unclosed quote is (JSX text such as "app/src/*").
                    self._put(c)
                    self._note(c)
                    i += 1
                    continue
                j += 2
                blank = re.sub(r"[^\n]", " ", t[i:j])
                self._put(blank)
                i = j
                continue
            if c in "'\"":
                j = i + 1
                while j < n and t[j] != c and t[j] != "\n":
                    j += 2 if t[j] == "\\" else 1
                if j < n and t[j] == c:
                    self.strings.append((i, t[i + 1 : j], True, j + 1))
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
        if j < n:
            self._put("`")
            j += 1
        self.strings.append((i, "".join(text), plain, j))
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


def top_level_entries(body: str) -> list[tuple[str, int]]:
    """The keys of an object literal's body (masked text), at its own level only, each with the
    offset in the body where its value starts."""
    entries, depth, at_key = [], 0, True
    for m in re.finditer(r"[{}\[\]()]|,|(?P<key>[A-Za-z_$][\w$]*)\s*:\s*", body):
        tok = m.group(0)
        if m.group("key") is None and tok in "{[(":
            depth += 1
        elif m.group("key") is None and tok in "}])":
            depth -= 1
        elif tok == ",":
            at_key = depth == 0
        elif m.group("key") is not None and depth == 0 and at_key:
            entries.append((m.group("key"), m.end()))
            at_key = False
    return entries


def top_level_keys(body: str) -> list[str]:
    return [key for key, _ in top_level_entries(body)]


def word(name: str) -> re.Pattern[str]:
    """A name standing on its own: not part of a longer identifier."""
    return re.compile(rf"(?<![\w$]){re.escape(name)}(?![\w$])")


def occurrences(name: str, text: str) -> int:
    return len(word(name).findall(text))


ESCAPE = re.compile(r"\\(?:x([0-9A-Fa-f]{2})|u\{([0-9A-Fa-f]{1,6})\}|u([0-9A-Fa-f]{4})|(\r\n|[\s\S]))")
SIMPLE_ESCAPES = {"n": "\n", "t": "\t", "r": "\r", "b": "\b", "f": "\f", "v": "\v", "0": "\0", "\n": "", "\r\n": ""}


def unescape(text: str) -> str:
    """A string's text with its escapes read as JavaScript reads them ("\\x5f" is "_")."""

    def one(m: re.Match[str]) -> str:
        code = m.group(1) or m.group(2) or m.group(3)
        if code:
            point = int(code, 16)
            return chr(point) if point <= 0x10FFFF else m.group(0)
        return SIMPLE_ESCAPES.get(m.group(4), m.group(4))

    return ESCAPE.sub(one, text) if "\\" in text else text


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
        self.programs = [s for at, s, plain, _ in names.strings if m.end() <= at < end and plain]

        table = self._source("program_table.ts")
        m = re.search(r"\bCREDITS_PROGRAM_ID\s*=\s*", table.masked_text)
        found = [s for at, s, plain, _ in table.strings if m and at == m.end() and plain]
        if not found:
            raise ValueError("no CREDITS_PROGRAM_ID in program_table.ts")
        self.credits = found[0]

        functions = self._source("function_table.ts")
        text = functions.masked_text
        m = re.search(r"\bexport const FUNCTIONS\s*=\s*\{", text)
        if not m:
            raise ValueError("no FUNCTIONS in function_table.ts")
        entries = braced(text, m.end() - 1)
        seen = set()
        for program, at in top_level_entries(entries):
            if program not in self.programs:
                raise ValueError(f"FUNCTIONS names {program}, which is not in PROGRAM_NAMES")
            seen.add(program)
            if entries[at : at + 1] == "{":
                self.functions.update(top_level_keys(braced(entries, at)))
                continue
            ref = re.match(r"[A-Za-z_$][\w$]*", entries[at:])
            if not ref:
                raise ValueError(f"the FUNCTIONS entry for {program} is neither an object nor a const")
            d = re.search(rf"\bconst {re.escape(ref.group(0))}\s*=\s*\{{", text)
            if not d:
                raise ValueError(f"no const {ref.group(0)} in function_table.ts")
            self.functions.update(top_level_keys(braced(text, d.end() - 1)))
        missing = [p for p in self.programs if p not in seen]
        if missing:
            raise ValueError(f"FUNCTIONS has no entry this check can read for {', '.join(missing)}")

    def strays(self, rel: str, src: Source) -> list[str]:
        """Each program id, .aleo id or function name written out in a file's code."""
        found: list[tuple[int, str]] = []

        def report(at: int, what: str) -> None:
            found.append((src.line_of(at), what))

        for program in self.programs:
            for m in word(program).finditer(src.code_text):
                report(m.start(), f"names the program {program}")
        for m in re.finditer(re.escape(self.credits), src.code_text):
            report(m.start(), f"writes out {self.credits}")
        program_ids = [*self.programs, self.credits]
        long_functions = sorted(f for f in self.functions if "_" in f)
        for at, raw, plain, end in src.strings:
            text = unescape(raw)
            if text != raw:
                for name in program_ids:
                    if occurrences(name, text) > occurrences(name, raw):
                        report(at, f'writes out "{name}" with escapes')
            for m in ALEO_ID.finditer(text):
                if m.group(0) != self.credits:
                    report(at, f"writes out the program id {m.group(0)}")
            for name in long_functions:
                if text != name and occurrences(name, text):
                    report(at, f'writes out "{name}", a function name in chain\'s table, inside a longer string')
            if not (plain and text in self.functions):
                continue
            before = src.masked_text[max(0, at - 40) : at]
            if rel in CHAIN_BINDINGS and TYPED_CALL.search(before):
                continue
            if "_" not in text and not self._as_function(src, at, end):
                continue
            report(at, f'writes out "{text}", a function name in chain\'s table')
        for run in self._joined_runs(src):
            parts = [unescape(raw) for _, raw, _, _ in run]
            joined = "".join(parts)
            at, end = run[0][0], run[-1][3]
            for name in [*program_ids, *long_functions]:
                if occurrences(name, joined) > sum(occurrences(name, p) for p in parts):
                    report(at, f'splits "{name}" across strings joined with +')
            if joined in self.functions and "_" not in joined and self._as_function(src, at, end):
                report(at, f'splits "{joined}", a function name in chain\'s table, across strings joined with +')
        return [f"line {line}: {what}" for line, what in sorted(found, key=lambda f: f[0])]

    @staticmethod
    def _joined_runs(src: Source) -> list[list[tuple[int, str, bool, int]]]:
        """Runs of two or more plain strings with only a + between each and the next."""
        runs: list[list[tuple[int, str, bool, int]]] = []
        run: list[tuple[int, str, bool, int]] = []
        for s in sorted(src.strings):
            if run and s[2] and re.fullmatch(r"\s*\+\s*", src.masked_text[run[-1][3] : s[0]]):
                run.append(s)
                continue
            if len(run) > 1:
                runs.append(run)
            run = [s] if s[2] else []
        if len(run) > 1:
            runs.append(run)
        return runs

    @staticmethod
    def _as_function(src: Source, at: int, end: int) -> bool:
        """Whether the string from `at` to `end` is used as a function of a call: given to a key
        named function or fn, or compared with a `.function`."""
        before = src.masked_text[max(0, at - 40) : at]
        after = src.masked_text[end : end + 60]
        return bool(FUNCTION_BEFORE.search(before) or FUNCTION_AFTER.match(after))


# Samples the K-09 scan must read right, run on every check so a change to the reader that
# breaks it fails here and not quietly. Each: (file, source, what it must report, by line).
# Chain's first program name and credits.aleo are added on two lines of their own after each.
SELF_TEST = (
    (
        "app/src/sample.ts",
        'const a = "x//y", b = { function: "register" }; // "send" in a comment\n'
        "const r = /https?:\\/\\//.test(a) ? \"send_many\" : '//';\n"
        "/* \"remove\" in a block comment */ const t = { fn: `post` };\n"
        "const w = 'it\\'s \"fine\"'; const u = `${a}//${\"send_page\"}`;\n"
        'const k = "send_" + "many", q = `${a}/claim_reserved`, e = "assert\\x5fperson";\n'
        'const plain = ["send", "post", "register", "https://www.aleo.org", "hello@x.aleo.team", "please send it"];\n',
        {1: "register", 2: "send_many", 3: "post", 4: "send_page", 5: ("send_many", "claim_reserved", "assert_person")},
    ),
    (
        "app/src/sample.tsx",
        'export const X = () => <p>Don\'t {go({ function: "close" })}</p>;\n'
        "export const Y = () => <p>Match any path with a/*</p>;\n",
        {1: "close"},
    ),
    (
        "packages/core/src/sample.ts",
        'const a = { action: "send" }, b = { function: "send" };\nconst c = "claim_reserved";\nconst d = x.function === "close";\n',
        {1: "send", 2: "claim_reserved", 3: "close"},
    ),
)

# Samples for the layer rules: (file, source, a piece of each problem it must report).
LAYER_SELF_TEST = (
    (
        "packages/core/src/sample.tsx",
        "export const X = () => <p>Match any path with a/*</p>;\n"
        'export const Y = () => <a>https://example.org</a>; fetch("/x");\n'
        'import { z } from "@kalux/wallet";\nlocalStorage.setItem("a", "b");\nindexedDB.open("x");\n',
        ("reaches the network", "imports @kalux/wallet", "localStorage", "opens IndexedDB"),
    ),
    # A relative import is followed to the package it lands in, bare and template-quoted ones too.
    (
        "packages/crypto/src/sample.ts",
        'import { read } from "../../chain/src/explorer";\nimport "../../wallet/src/index";\n'
        "export { v } from '../../vault/src/vault';\nconst a = await import(`../../core/src/index`);\n"
        'import "@kalux/core";\nimport x from "../../../app/src/page";\nimport y from "../../../../outside/hewn_free";\n',
        (
            "imports ../../chain/src/explorer (in packages/chain), which is above its layer",
            "imports ../../wallet/src/index (in packages/wallet), which is above its layer",
            "imports ../../vault/src/vault (in packages/vault), which is above its layer",
            "imports ../../core/src/index (in packages/core), which is above its layer",
            "imports @kalux/core, which is above its layer",
            "imports ../../../app/src/page (in app), which is above its layer",
            "imports ../../../../outside/hewn_free, which leaves the repository",
        ),
    ),
    (
        "packages/chain/src/programs/sample.ts",
        'import { put } from "../../../wallet/src/executor";\nimport "../../../vault/src/vault";\n',
        ("(in packages/wallet), which is above its layer", "(in packages/vault), which is above its layer"),
    ),
    # The network, however it is reached.
    ('packages/vault/src/sample.ts', 'const s = new EventSource("/x");\n', ("reaches the network",)),
    ('packages/core/src/sample.ts', 'const i = new Image();\ni.src = "/x";\n', ("reaches the network",)),
    ('packages/crypto/src/sample.ts', 'const m = await import("https://example.org/m.js");\n', ("reaches the network",)),
    ('packages/crypto/src/sample.ts', "const m = await import(`//example.org/m.js`);\n", ("reaches the network",)),
    ('packages/core/src/sample.ts', 'import "https://example.org/m.js";\n', ("reaches the network",)),
    ('packages/core/src/sample.ts', 'const w = new WebTransport("/x");\n', ("reaches the network",)),
    ('packages/core/src/sample.ts', 'const get = fetch;\nget("/x");\n', ("reaches the network",)),
    ('packages/vault/src/sample.ts', 'new Audio("/x").play();\n', ("reaches the network",)),
    ('packages/vault/src/sample.ts', 'const w = new Worker(new URL("./w.js", import.meta.url));\n', ("reaches the network",)),
    ('packages/crypto/src/sample.ts', 'fetchLater("/x");\n', ("reaches the network",)),
    # No space before the quote: still an import.
    (
        "packages/crypto/src/sample.ts",
        'import{a}from"../../chain/src/x";\nimport"../../wallet/src/i";\nimport"https://example.org/m.js";\n',
        (
            "imports ../../chain/src/x (in packages/chain), which is above its layer",
            "imports ../../wallet/src/i (in packages/wallet), which is above its layer",
            "reaches the network, importing https://example.org/m.js",
        ),
    ),
    # A module named by a computed value cannot be followed, so crypto, vault and core never load one.
    (
        "packages/vault/src/sample.ts",
        "const m = await import(where);\nconst n = require(`${base}/x`);\n",
        ("line 1 loads a module by a computed name", "line 2 loads a module by a computed name"),
    ),
)

# Samples the layer rules must pass without a word: imports within a package, or down a layer.
LAYER_CLEAN_SELF_TEST = (
    (
        "packages/crypto/src/sample.ts",
        'import { a } from "./bytes";\nimport "./side";\nexport { b } from "./hybrid";\n'
        'import { sha3_256 } from "@noble/hashes/sha3.js";\nconst words = "an Image of the sea, from \"./x\"";\n'
        'const later = await import("./later");\nconst note = "they require (at least) one";\n',
    ),
    (
        "packages/chain/src/programs/sample.ts",
        'import { read } from "../explorer";\nimport { toBase64Url } from "@kalux/crypto";\n'
        'import { CURRENCY } from "../../../core/src/currency";\nimport { x } from "../../../../scripts/deploy/cli";\n',
    ),
    ("app/src/sample.ts", 'import { send } from "../../packages/wallet/src/executor";\nimport { y } from "./other";\n'),
    # The word in a string is not a call (the vault's passphrase word list holds it).
    ("packages/vault/src/sample.ts", 'export const WORDS = "fee feed fetch fever".split(" ");\n'),
)


def self_test(chain: "ChainNames") -> list[str]:
    """Runs SELF_TEST with the names read from chain's tables. Returns what went wrong."""
    problems = []
    if not chain.programs:
        return problems
    program, credits = chain.programs[0], chain.credits
    escaped = program.replace("_", "\\x5f", 1)
    split_at = credits.index(".")
    extra = (
        f'const p = "{program}", c = "{credits}"; // {program}\n'
        f'const s = "{program[:3]}" + "{program[3:]}", e = "{escaped}", '
        f'd = "{credits[:split_at]}" + "{credits[split_at:]}";\n'
    )
    for rel, text, expected in SELF_TEST:
        lines = text.count("\n")
        want = {line: [f'"{n}"' for n in ((names,) if isinstance(names, str) else names)] for line, names in expected.items()}
        want[lines + 1] = [program, credits]
        want[lines + 2] = [program, program, credits]
        got: dict[int, list[str]] = {}
        for stray in chain.strays(rel, Source(text + extra)):
            line = int(stray.split(":")[0].split()[1])
            got.setdefault(line, []).append(stray)
        for line in sorted(set(want) | set(got)):
            found = got.get(line, [])
            left = list(found)
            for w in want.get(line, []):
                match = next((f for f in left if w in f), None)
                if match is not None:
                    left.remove(match)
            if left or len(found) != len(want.get(line, [])):
                problems.append(f"scripts/check_boundaries.py: the K-09 reader is wrong on {rel} line {line}: {found or 'nothing found'}")
    for rel, text, pieces in LAYER_SELF_TEST:
        got_layer = layer_problems(rel, text, Source(text))
        for piece in pieces:
            if not any(piece in p for p in got_layer):
                problems.append(f"scripts/check_boundaries.py: the layer rules miss {piece!r} in {rel}: {got_layer or 'nothing found'}")
    for rel, text in LAYER_CLEAN_SELF_TEST:
        for p in layer_problems(rel, text, Source(text)):
            problems.append(f"scripts/check_boundaries.py: the layer rules report a clean sample: {p}")
    return problems


def is_test_code(rel: str) -> bool:
    return ".test." in rel or rel.endswith("/test_support.ts")


def source_files() -> list[str]:
    out = subprocess.run(
        ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "app", "packages"],
        cwd=ROOT, capture_output=True, check=True,
    )
    return [p for p in out.stdout.decode().split("\0") if p.endswith((".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"))]


def landing(rel: str, target: str) -> str | None:
    """The repository path a relative import in rel lands on, or None when it leaves the repository."""
    path = posixpath.normpath(posixpath.join(posixpath.dirname(rel), target))
    return None if path == ".." or path.startswith("../") else path


def relative_problems(rel: str, target: str) -> list[str]:
    """The layer rule for a relative import: what MAY_NOT_IMPORT says of the package it lands in,
    and no package reaches up into the app. A path that leaves the repository is refused (K-10)."""
    path = landing(rel, target)
    if path is None:
        return [f"{rel}: imports {target}, which leaves the repository (nothing is imported from outside it, K-10)"]
    m = re.match(r"(packages/[^/]+/|app/)", path)
    if not m or rel.startswith(m.group(1)):
        return []
    lands = m.group(1).rstrip("/")
    above = rel.startswith("packages/") and lands == "app"
    for layer, banned in MAY_NOT_IMPORT.items():
        if rel.startswith(layer) and "@kalux/" + lands.removeprefix("packages/") in banned:
            above = True
    return [f"{rel}: imports {target} (in {lands}), which is above its layer"] if above else []


def layer_problems(rel: str, text: str, src: Source) -> list[str]:
    """The layer, network, storage and Hewn rules for one file."""
    problems = []
    is_test = ".test." in rel
    # The token reader, with a line-based strip of comment lines as a floor beneath it: whatever
    # either reading sees as code is checked.
    legacy = "\n".join(line for line in text.splitlines() if not line.lstrip().startswith(("//", "*", "/*")))
    code = src.code_text + "\n" + legacy
    if rel.startswith(OFFLINE) and not is_test and (NETWORK.search(code) or BARE_FETCH.search(src.masked_text)):
        problems.append(f"{rel}: reaches the network (crypto, vault and core never do)")
    for target in dict.fromkeys(IMPORT.findall(code)):
        if target.startswith("@pnw/") or "/pnw/" in target or "/hewn/" in target:
            problems.append(f"{rel}: imports from Hewn ({target}); Kalux stands alone")
        for layer, banned in MAY_NOT_IMPORT.items():
            if rel.startswith(layer) and any(target == b or target.startswith(b + "/") for b in banned):
                problems.append(f"{rel}: imports {target}, which is above its layer")
        if ADAPTER.match(target) and not rel.startswith("packages/wallet/"):
            problems.append(f"{rel}: imports the wallet adapter ({target}); only packages/wallet may")
        if target.startswith(("./", "../")):
            problems.extend(relative_problems(rel, target))
        if rel.startswith(OFFLINE) and not is_test and URL_MODULE.match(target):
            problems.append(f"{rel}: reaches the network, importing {target} (crypto, vault and core never do)")
    if rel.startswith(OFFLINE) and not is_test:
        for m in LOAD_CALL.finditer(src.masked_text):
            if not LITERAL_ARGUMENT.match(src.masked_text, m.end()):
                line = src.line_of(m.start())
                problems.append(f"{rel}: line {line} loads a module by a computed name, which this check cannot follow")
    if STORAGE.search(code) and rel not in ALLOWED_STORAGE and not is_test:
        problems.append(f"{rel}: uses localStorage or sessionStorage (add it to ALLOWED_STORAGE with what it keeps, or use the vault)")
    if INDEXED_DB.search(code) and not rel.startswith("packages/vault/") and not is_test:
        problems.append(f"{rel}: opens IndexedDB; only packages/vault may")
    return problems


# Packages whose own tests must name the programs and functions they test: chain's test its
# tables against the programs, the wallet's test its checks of a write.
NAMES_IN_TESTS = ("packages/chain/", "packages/wallet/")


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
        src = Source(text)
        problems.extend(layer_problems(rel, text, src))
        if rel not in CHAIN_TABLES and not (rel.startswith(NAMES_IN_TESTS) and is_test_code(rel)):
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
