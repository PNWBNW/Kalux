# Kalux documents

Every document is in a folder for its type. Only `README.md` and `CLAUDE.md` stay at the
repository root, and a README stays beside the code it describes (`app/src/**/README.md`,
`packages/*/README.md`, `programs/**/README.md`, `brand/README.md`, `scripts/deploy/README.md`).
`scripts/check_docs.py` keeps it so in CI: no document at the root or directly in `docs/`, no link
or path to a document that is not there.

## `plan/`: what is being built

| Document | What it covers |
|---|---|
| [`PLAN.md`](plan/PLAN.md) | What is being worked on, what is next, what waits on Joshua, the open decisions |

## `product/`: what Kalux is

| Document | What it covers |
|---|---|
| [`PRODUCT.md`](product/PRODUCT.md) | What Kalux is, the three kinds of user and their doors, listings, the card, fees, hosting, open decisions |
| [`PRIVACY_MODEL.md`](product/PRIVACY_MODEL.md) | What is public, selective and private; how messages are locked; where zero-knowledge proofs come in |

## `architecture/`: how it is built

| Document | What it covers |
|---|---|
| [`ARCHITECTURE.md`](architecture/ARCHITECTURE.md) | How the code is laid out, Kalux's own names, tags, programs and storage, and why it stands alone |
| [`HANDOFF.md`](architecture/HANDOFF.md) | How an accepted job offer becomes a private hand-off that a partner app makes an agreement from (Hewn is the first): the records, the terms format, the export, the partner contract and the partner list. Designed 2026-12-13; built, not deployed: the program's shape (slice H2), core's terms format, partner table and offer message (H3, H4), crypto's tags and export (H5), the app's sending, receiving and export pages and the interview message (H7 to H9), and the words (H10). The partner side is not started |

## `design/`: how it looks and reads

| Document | What it covers |
|---|---|
| [`DESIGN.md`](design/DESIGN.md) | Colour, type, spacing, shape: the visual system |
| [`COMPONENTS.md`](design/COMPONENTS.md) | Every interface part, its variants and states |
| [`LANDING_PAGE.md`](design/LANDING_PAGE.md) | The landing page, section by section, with the exact words |
| [`brand/README.md`](../brand/README.md) | The logo and icons and where each version is used (beside the art it describes) |

## `policy/`: the rules Kalux keeps

| Document | What it covers |
|---|---|
| [`MARKING_POLICY.md`](policy/MARKING_POLICY.md) | Which names and domains a marker may mark, what a mark says ("Domain checked: <domain>"), when it shows and how it ends |
| [`RESERVED_NAMES.md`](policy/RESERVED_NAMES.md) | The names kept for well-known businesses: what the list covers, what the chain and the app each refuse, how a business gets its name |
| [`LICENSING.md`](policy/LICENSING.md) | What the licence allows and what it does not, a commercial licence, Kalux and Hewn, the name, contributions. It explains [`LICENSE`](../LICENSE) and is not itself a licence |

## `reference/`: how Hewn does the same things

| Document | What it covers |
|---|---|
| [`HEWN_CONCEPTS.md`](reference/HEWN_CONCEPTS.md) | How Hewn does private messages, names, disclosure and storage today |
| [`hewn-dive/`](reference/hewn-dive/README.md) | The detailed reading notes behind that |

## `operations/`: procedures a person carries out

| Document | What it covers |
|---|---|
| [`RECORD_PROBE.md`](operations/RECORD_PROBE.md) | The record probe: spending a record through Shield, once, on testnet. A written procedure Joshua runs himself |
