#!/usr/bin/env python3
"""Fail the build when a document is out of its folder, or a link or path to one is not true.

Documents live in docs/<type>/ (docs/README.md is the index). Only README.md and CLAUDE.md stay
at the repository root, and a README stays beside the code it describes. Reads every markdown
file git tracks, and every new one it doesn't ignore (a name ending in .md or .markdown, in either
case, so NOTES.MD is one too), and fails when:
  (a) a markdown file other than README.md or CLAUDE.md sits at the repository root;
  (b) a markdown file other than README.md sits directly in docs/ (it belongs in docs/<type>/);
  (c) a relative link in a markdown file points at a file or folder that is not there:
      [text](path), [name]: path, and href="path" or src="path" in HTML. A link to a web
      address, a mail address or a place in the same page (#...) is not read; what follows "#"
      or "?" in a path is dropped. A path that starts with "/" is taken from the repository root;
  (d) a path ending in .md, written between backticks in a markdown file, is not there. A path
      with a folder in it is taken from the repository root (`docs/plan/PLAN.md`), or from the
      file's own folder when it starts with ./ or ../ ; a bare name (`PLAN.md`) must be at the
      root or be the name of exactly one file in the tree. A line reference after the path
      (`README.md:24-25`) is dropped, "*" stands for any name within one folder and "**" for any
      folders, and so does a placeholder in angle brackets (`app/src/<feature>/README.md`).

"There" means among the files git tracks or would take, so a link to an ignored file fails here
as it would on a fresh checkout.

Not read by (d), because the path is not one of this repository's:
  - a name in NOT_OURS (SKILL.md is a file of the tools that work here, not of this tree);
  - a path marked as another repository's, the way the reading notes on Hewn mark them
    (`H:docs/ZPASS.md`, `P:CLAUDE.md:85`, `H/docs/...`);
  - in the notes on another repository (OTHER_REPOSITORY: docs/reference/), a path that is not
    found here is taken as that repository's, unless it starts with one of this repository's own
    docs/<type>/ folders, which is always ours.
Code fences are not read at all: they show commands, output and other trees. A link inside
backticks is text, not a link.

Standard library only. Run from the repository root: python3 -I scripts/check_docs.py
The checks test themselves on every run, with cases that must fail; --self-test runs only those.
"""
import posixpath
import re
import subprocess
import sys
import urllib.parse
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ROOT_DOCUMENTS = {"README.md", "CLAUDE.md"}
MARKDOWN = (".md", ".markdown")
NOT_OURS = {"SKILL.md"}
OTHER_REPOSITORY = ("docs/reference/",)
OTHER_REPOSITORY_MARK = re.compile(r"^[A-Z][:/]")

FENCE = re.compile(r"^ {0,3}(`{3,}|~{3,})")
CODE_SPAN = re.compile(r"(?<!`)(`+)(?!`)(.+?)(?<!`)\1(?!`)", re.S)
INLINE_LINK = re.compile(r"\]\(\s*<?([^)\s>]+)>?(?:\s+(?:\"[^\"]*\"|'[^']*'))?\s*\)")
REFERENCE_LINK = re.compile(r"^ {0,3}\[[^\]\n]+\]:\s*<?(\S+?)>?(?:\s|$)", re.M)
HTML_LINK = re.compile(r"""\b(?:href|src)\s*=\s*["']([^"']+)["']""", re.I)
NOT_A_PATH = re.compile(r"^(?:[a-z][a-z0-9+.-]*:|#|//)", re.I)
MD_PATH = re.compile(r"^([\w@.<>*/-]+\.md)(?::\d+(?:-\d+)?)?(?:#[\w-]*)?$")


def tracked_files() -> list[str]:
    """The tracked files and the new ones git doesn't ignore, less those deleted and not yet staged."""
    out = subprocess.run(
        ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
        cwd=ROOT,
        capture_output=True,
        check=True,
    ).stdout.decode("utf-8", "surrogateescape")
    return sorted(name for name in out.split("\0") if name and (ROOT / name).is_file())


def is_markdown(name: str) -> bool:
    """Whether the file is a markdown document, whatever the case of its ending."""
    return name.lower().endswith(MARKDOWN)


def blank(text: str) -> str:
    """The same text with everything but its line breaks made spaces, so positions keep their lines."""
    return re.sub(r"[^\n]", " ", text)


def without_fences(text: str) -> str:
    """The text with every fenced code block blanked. A fence left open runs to the end."""
    lines = text.split("\n")
    fence = None
    for index, line in enumerate(lines):
        mark = FENCE.match(line)
        if fence is None:
            if mark:
                fence = mark.group(1)
                lines[index] = blank(line)
        else:
            closes = mark and mark.group(1)[0] == fence[0] and len(mark.group(1)) >= len(fence) and not line.strip(" `~")
            lines[index] = blank(line)
            if closes:
                fence = None
    return "\n".join(lines)


def code_spans(text: str) -> tuple[list[tuple[int, str]], str]:
    """Every `code span` outside fences as (line, text), and the text with the spans blanked.

    A span does not cross a blank line: backticks are paired within a paragraph.
    """
    spans: list[tuple[int, str]] = []
    out: list[str] = []
    offset = 0
    for block in re.split(r"(\n[ \t]*\n)", text):
        def take(match: re.Match, start: int = offset) -> str:
            line = text.count("\n", 0, start + match.start()) + 1
            spans.append((line, " ".join(match.group(2).split())))
            return blank(match.group(0))

        out.append(CODE_SPAN.sub(take, block))
        offset += len(block)
    return spans, "".join(out)


def pattern_of(path: str) -> re.Pattern:
    """A path with *, ** or <placeholder> in it, as a pattern over whole paths."""
    parts = re.split(r"(\*\*/?|\*|<[^<>/]*>)", path)
    built = ""
    for part in parts:
        if part in ("**", "**/"):
            built += r"(?:[^/]+/)*" if part.endswith("/") else r".*"
        elif part == "*" or (part.startswith("<") and part.endswith(">")):
            built += r"[^/]+"
        else:
            built += re.escape(part)
    return re.compile(built)


def check(files: list[str]) -> list[str]:
    """Every problem in the repository, given the paths of its files."""
    return check_tree(files, lambda name: (ROOT / name).read_text(encoding="utf-8"))


def check_tree(files: list[str], read) -> list[str]:
    problems: list[str] = []
    known = set(files)
    folders = {""}
    by_name: dict[str, list[str]] = {}
    for name in files:
        by_name.setdefault(posixpath.basename(name), []).append(name)
        folder = posixpath.dirname(name)
        while folder and folder not in folders:
            folders.add(folder)
            folder = posixpath.dirname(folder)
    own_types = tuple(f + "/" for f in folders if posixpath.dirname(f) == "docs")

    def there(path: str) -> bool:
        return path in known or path in folders

    def resolve(base: str, path: str) -> str | None:
        """The path from the repository root, or None when it leaves the repository."""
        full = posixpath.normpath(posixpath.join(base, path))
        if full == ".":
            return ""
        return None if full == ".." or full.startswith("../") else full

    for name in files:
        if not is_markdown(name):
            continue
        folder = posixpath.dirname(name)
        if folder == "" and name not in ROOT_DOCUMENTS:
            problems.append(f"{name}: a document at the repository root; only README.md and CLAUDE.md stay there, the rest live in docs/<type>/")
        if folder == "docs" and name != "docs/README.md":
            problems.append(f"{name}: a document directly in docs/; it belongs in a folder for its type, docs/<type>/")
        try:
            text = read(name)
        except UnicodeDecodeError:
            problems.append(f"{name}: not UTF-8 text")
            continue
        spans, prose = code_spans(without_fences(text))

        # (c) relative links
        for regex in (INLINE_LINK, REFERENCE_LINK, HTML_LINK):
            for match in regex.finditer(prose):
                target = match.group(1)
                if NOT_A_PATH.match(target):
                    continue
                path = urllib.parse.unquote(re.split(r"[#?]", target, maxsplit=1)[0])
                if not path:
                    continue
                full = resolve("", path.lstrip("/")) if path.startswith("/") else resolve(folder, path)
                if full is None or not there(full):
                    line = prose.count("\n", 0, match.start(1)) + 1
                    problems.append(f"{name}:{line}: the link to {target} points at nothing in the repository")

        # (d) backticked paths ending in .md
        notes = name.startswith(OTHER_REPOSITORY)
        for line, span in spans:
            match = MD_PATH.match(span)
            if not match:
                continue
            path = match.group(1)
            if OTHER_REPOSITORY_MARK.match(path) or posixpath.basename(path) in NOT_OURS:
                continue
            if path.startswith(("./", "../")):
                full = resolve(folder, path)
                found = full is not None and there(full)
            elif re.search(r"[*<>]", path):
                wanted = pattern_of(path)
                found = any(wanted.fullmatch(other) for other in known)
            elif "/" in path:
                found = there(path)
            else:
                found = there(path) or len(by_name.get(path, [])) == 1
            if found or (notes and not path.startswith(own_types)):
                continue
            if "/" not in path and len(by_name.get(path, [])) > 1:
                problems.append(f"{name}:{line}: `{path}` names {len(by_name[path])} files; write the path from the repository root")
            else:
                problems.append(f"{name}:{line}: `{path}` is not in the repository")
    return problems


def self_test() -> list[str]:
    """The checks against small made-up trees: each line must be reported, or must not be."""
    failures: list[str] = []

    def run(tree: dict[str, str]) -> list[str]:
        return check_tree(sorted(tree), lambda name: tree[name])

    def expect(label: str, tree: dict[str, str], *wanted: str) -> None:
        got = run(tree)
        if len(got) != len(wanted) or any(not any(w in g for g in got) for w in wanted):
            failures.append(f"self-test: {label}: expected {list(wanted) or 'no problem'}, got {got}")

    base = {
        "README.md": "[plan](docs/plan/PLAN.md) and `CLAUDE.md`\n",
        "CLAUDE.md": "`docs/plan/PLAN.md`, `docs/<type>/README.md`\n",
        "docs/README.md": "[`PLAN.md`](plan/PLAN.md) [dive](reference/dive/) [up](../README.md#top)\n",
        "docs/plan/PLAN.md": "`PLAN.md` `../README.md` `packages/*/README.md` <a href=\"../../README.md\">home</a>\n",
        "docs/plan/README.md": "",
        "docs/reference/dive/notes.md": "`docs/THEIRS.md`, `H:docs/X.md:1-2`, `SKILL.md`, `notes.md`\n",
        "packages/core/README.md": "[x](https://example.com/a.md) [y](#here) [z](mailto:a@b.c) `src/a.ts`\n",
    }
    expect("a true tree", base)
    expect("a document at the root", {**base, "PLAN.md": ""}, "PLAN.md: a document at the repository root")
    expect("a document directly in docs/", {**base, "docs/NOTES.md": ""}, "docs/NOTES.md: a document directly in docs/")
    expect("a document at the root under another spelling of the ending",
           {**base, "HANDOFF.MD": "", "notes.markdown": "", "readme.md": ""},
           "HANDOFF.MD: a document at the repository root", "notes.markdown: a document at the repository root",
           "readme.md: a document at the repository root")
    expect("a document directly in docs/ under another spelling of the ending, and its links read",
           {**base, "docs/Notes.Md": "[gone](plan/GONE.md)"},
           "docs/Notes.Md: a document directly in docs/", "docs/Notes.Md:1: the link to plan/GONE.md")
    expect("a link to a moved file", {**base, "packages/core/README.md": "\n[plan](../../PLAN.md)\n"},
           "packages/core/README.md:2: the link to ../../PLAN.md")
    expect("a link out of the repository", {**base, "README.md": "[out](../other/README.md)"}, "the link to ../other/README.md")
    expect("a link in HTML", {**base, "README.md": '<a href="docs/PRODUCT.md">Product</a>'}, "the link to docs/PRODUCT.md")
    expect("a reference link", {**base, "README.md": "[plan]\n\n[plan]: PLAN.md\n"}, "README.md:3: the link to PLAN.md")
    expect("a link to a folder that is not there", {**base, "README.md": "[d](docs/dive/)"}, "the link to docs/dive/")
    expect("a link from the root with /", {**base, "docs/plan/PLAN.md": "[ok](/docs/README.md) [no](/docs/NO.md)"}, "the link to /docs/NO.md")
    expect("a link inside backticks or a fence is text", {**base, "README.md": "`[a](NO.md)`\n\n```\n[b](NO.md) `NO.md`\n```\n"})
    expect("a path that is not there", {**base, "README.md": "as `docs/PLAN.md` says\n"}, "README.md:1: `docs/PLAN.md` is not in the repository")
    expect("a path with a line reference", {**base, "README.md": "`docs/plan/PLAN.md:3-4` `docs/PLAN.md:3`"}, "`docs/PLAN.md` is not")
    expect("a bare name nowhere", {**base, "README.md": "`HANDOFF.md`"}, "`HANDOFF.md` is not in the repository")
    expect("a bare name of two files, neither at the root",
           {**base, "docs/product/notes.md": "", "CLAUDE.md": "`notes.md`"}, "`notes.md` names 2 files")
    expect("a relative path from the file's folder", {**base, "docs/plan/PLAN.md": "`../README.md` `../../docs/NO.md`"}, "`../../docs/NO.md` is not")
    expect("a pattern that matches nothing", {**base, "README.md": "`programs/*/README.md` `docs/<type>/NO.md`"},
           "`programs/*/README.md` is not", "`docs/<type>/NO.md` is not")
    expect("one * does not cross a folder", {**base, "README.md": "`docs/*/notes.md` `docs/**/notes.md`"}, "`docs/*/notes.md` is not")
    expect("in notes on another repository, our own docs folders are still ours",
           {**base, "docs/reference/dive/notes.md": "`docs/plan/GONE.md` `docs/THEIRS.md` `packages/x/README.md`"},
           "`docs/plan/GONE.md` is not in the repository")
    expect("outside those notes, another repository's path is not excused",
           {**base, "docs/plan/PLAN.md": "`docs/THEIRS.md`"}, "`docs/THEIRS.md` is not")
    expect("a path across two lines of a paragraph is still read",
           {**base, "README.md": "see `a b`, then\n`docs/NO.md` and ``x ` y`` and `docs/plan/PLAN.md`\n"}, "README.md:2: `docs/NO.md`")
    return failures


def main() -> int:
    problems = self_test()
    if "--self-test" in sys.argv[1:]:
        if problems:
            print("documents: FAIL (the checks themselves)", file=sys.stderr)
            for problem in problems:
                print(f"  - {problem}", file=sys.stderr)
            return 1
        print("documents: PASS - the checks catch what they must and pass what they should")
        return 0
    files = tracked_files()
    problems.extend(check(files))
    if problems:
        print("documents: FAIL", file=sys.stderr)
        for problem in problems:
            print(f"  - {problem}", file=sys.stderr)
        return 1
    count = sum(1 for name in files if is_markdown(name))
    print(
        f"documents: PASS - {count} markdown files, each in its folder; every relative link and every"
        " backticked path ending in .md points at a file that is there"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
