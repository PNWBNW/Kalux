# CLAUDE.md — Kalux

Read this file, then the **Now** table at the top of `docs/plan/PLAN.md`. That is all a session
needs to start; everything else is one hop from here.

## What this is

**Kalux**: a marketplace on Aleo where people and businesses find each other (work, customers,
services), private by default. Joshua Day builds it. It is the sibling of
[Hewn](https://github.com/PNWBNW/hewn), his bookkeeping and payroll app, and **it stands alone**
(Joshua, 2026-12-03): Kalux never imports, links or calls anything of Hewn's. Hewn is a reference
to read; code taken from it is copied in and changed to Kalux's own names. One day Hewn will use
Kalux, never the reverse.

Nothing is live. No program is deployed.

## Where to look

Documents live in `docs/<type>/` (index: `docs/README.md`); only `README.md` and `CLAUDE.md` stay
at the root.

| For | Read |
|---|---|
| What is being worked on, what is next, what waits on Joshua | `docs/plan/PLAN.md` (the only place for this) |
| How the code is laid out and why; names, tags, programs, storage | `docs/architecture/ARCHITECTURE.md` |
| How an accepted offer is handed to a partner app (Hewn is the first) | `docs/architecture/HANDOFF.md` |
| What the product is | `docs/product/PRODUCT.md`, `docs/product/PRIVACY_MODEL.md` |
| How it looks and reads | `docs/design/DESIGN.md`, `docs/design/COMPONENTS.md`, `docs/design/LANDING_PAGE.md`, `brand/README.md` |
| How Hewn does the same things (reference only) | `docs/reference/HEWN_CONCEPTS.md`, `docs/reference/hewn-dive/` |
| The licence | `docs/policy/LICENSING.md` |

## Rules

**Privacy**
- K-01 Anything tied to a person is private unless that person publishes it. Enforce it in the
  program or the vault, never only on the screen.
- K-02 No server, no database. Plaintext lives in the browser session only.
- K-03 Public mappings on Aleo hold only what is meant to be public, plus hashes, commitments and
  block heights. No running totals a person's activity could be read from.
- K-04 A page never claims a protection that isn't built. Until it is, the page says "being built".

**Keys and storage**
- K-05 Never commit or print a private key, view key, seed phrase or `.env` file.
- K-06 `scripts/check_secrets.py` runs in CI; a key that reaches the tree is treated as leaked.
- K-07 Account data lives only in the encrypted vault (`packages/vault`, IndexedDB). localStorage
  holds display preferences at most, in files `scripts/check_boundaries.py` lists.

**Boundaries**
- K-08 Layers, lowest first: `crypto`, then `vault` and `core`, then `chain`, then `wallet`, then
  `app`. A package never imports one above it. `crypto`, `vault` and `core` never touch the network.
- K-09 Every on-chain write is signed in the person's Shield wallet through `packages/wallet`,
  after the pinned-edition check. Program and function names come from `packages/chain`'s program
  table, never written out elsewhere. Nothing takes a pasted private key.
- K-10 Nothing imports from Hewn. Kalux has its own programs, its own domain tags
  (`KALUX::…::v1`), its own storage names and its own web origin. Kalux publishes its hand-off
  format; other apps may read it; Kalux reads, links and calls nothing of theirs.

**Leo programs**
- K-11 A deployed program is never edited in place. Kalux's programs live in `programs/`, each with
  tests that include inputs that must fail.
- K-12 Deploying is Joshua's: it takes his admin key, which is never in a chat, a file or a log.
  Say so before starting any new program.

**Dependencies**
- K-13 pnpm only, exact versions, nothing published less than 7 days ago
  (`pnpm-workspace.yaml`), and `pnpm audit` clean at moderate. A new dependency needs a reason in
  the pull request.

## Working agreement

- Joshua mostly works from his phone: lead with the result, keep reports short.
- Until he says otherwise (2026-12-03), sessions may push branches and merge pull requests here
  as the build needs. Every change still goes through a pull request with CI green.
- One slice, one pull request. When a slice lands, its row in `docs/plan/PLAN.md` changes in the
  same pull request. There is no separate progress log: the pull request is the record.
- Commit messages and pull request descriptions are plain text: what changed and why. No
  `claude.ai` link, no model name.
- Never copy another product's screens, text or layout. Samples on a page are labelled "Sample".
- If the code contradicts this file or `docs/plan/PLAN.md`, stop and ask.
