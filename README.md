<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/logo/kalux-logo-dark.svg">
  <img src="brand/logo/kalux-logo.svg" alt="Kalux: Work, Hire, Connect" width="320">
</picture>
</p>

<h1 align="center">Kalux</h1>

<p align="center"><strong>Work · Hire · Connect</strong><br>
A marketplace on Aleo where people and businesses find each other: work, customers and services.
Private by default, public on purpose.</p>

<p align="center">
<a href="docs/plan/PLAN.md">Plan</a> ·
<a href="docs/product/PRODUCT.md">Product</a> ·
<a href="docs/product/PRIVACY_MODEL.md">Privacy model</a> ·
<a href="docs/architecture/ARCHITECTURE.md">Architecture</a> ·
<a href="programs/README.md">Programs</a> ·
<a href="docs/policy/LICENSING.md">Licence (source-available)</a>
</p>

> **Status: being built. Nothing is deployed on the Aleo network.** The ten Leo programs are
> written and tested, and none is deployed. The app runs locally (see
> [Running it locally](#running-it-locally)), and on the real build every write stops before
> Shield is asked to sign it, so no account can be used for real yet. Nothing here is legal,
> financial or employment advice.

---

## What Kalux is

Kalux is a marketplace. A business posts jobs and a listing in the directory, a person looking
for work applies, a customer asks for work to be done, and businesses post opportunities for
each other. What is different is where everything lives:

- **No server, no database.** An account lives on the person's own device, in an encrypted vault
  in the browser (IndexedDB). The username and passphrase are never sent anywhere. Plaintext
  exists only in the browser session.
- **The Shield wallet is the way in.** Creating an account needs Shield. Every on-chain write is
  signed in Shield, which shows what is being signed. Kalux holds no Aleo account key and takes
  no pasted private key. Reading the job board and the business directory needs no account.
- **Private by default, public on purpose.** People have to be able to find each other, so job
  postings, business listings, opportunities, requests on the board, each account's card, reviews
  and business marks are public, and so is whether an account is a business or a person, which
  business answered a request, and that a business issued a credential (never to whom). Messages,
  who applied to what, and job offers are private. A resume and credentials are selective: their
  owner picks which facts to show, and to whom. `docs/product/PRIVACY_MODEL.md` has every item and its
  level.
- **Every account has a name, but names are not a public list.** People find each other by a
  registered name rather than a wallet address. The names program keeps only a hash of each name
  in public. Anyone who knows or guesses a name can look it up, and short or common names can be
  found by hashing guesses; `docs/architecture/ARCHITECTURE.md` says how fast. A business's name is public
  wherever it posts, lists or is marked.
- **Kalux never moves money for a job** (decision 17 in `docs/plan/PLAN.md`). Accepting a job offer
  gives each side a private hand-off record. The agreement and the payment are for a partner app
  to make from that record; taking a hand-off to Hewn, the first, is being built. No Kalux program
  or page has a payment path.
- **It stands alone.** Kalux is the sibling of [Hewn](https://github.com/PNWBNW/hewn), the
  bookkeeping and payroll app from the same builder. It has its own programs, storage, domain
  tags and web origin, and imports nothing of Hewn's (rule K-10). Hewn was read as a reference,
  and code taken from it was copied in and renamed.

## A tour of the app

The first question the app asks is which of three people you are, and each choice (a "door")
shows you who you came to find: a worker sees jobs, a customer sees businesses, and a business
sees customers' requests and the applications to its jobs.

| Door | You are | You see | You can make |
|---|---|---|---|
| **Looking for work** | A worker | Jobs posted by businesses | A resume, applications to jobs |
| **I need work done** | A customer | Businesses, by the kind of work they do | Requests for work |
| **I run a business** | A business | Customers' requests in its field, and applications to its jobs | Job postings, a listing, answers to requests, opportunities |

A worker account and a customer account can share one username; a business needs a username of
its own. Setup (`/start/`) runs five steps: who you are, your account, a recovery key, Shield, and
your name. Signed in, the top bar holds **Discover**, **Jobs**, **Directory**, **Requests**,
**Opportunities**, **Messages** and **Profile**.

### Everyone

| Page | Where | What it's for |
|---|---|---|
| **Discover** | `/side/` | Your side of the app: jobs for a worker; posting, requests and applicants for a business; businesses by kind of work for a customer |
| **Directory** | `/directory/` | Business listings, by field of work. **Contact** on a listing starts a conversation. Open without an account |
| **Messages** | `/messages/` | Every private conversation. **New conversation** starts one with a registered name |
| **Job offers** | `/offers/` | Offers sent and received in your conversations, and the jobs you accepted. In a conversation, **Make an offer** sends the terms sealed and the offer with a salted hash of them; the other side sees **Accept** only when the words match the offer; **Export for the partner app** seals the terms of an accepted job for the partner app it names |
| **Profile** | `/account/` | Your username, name, linked Shield account and field of work; **Save a copy of this account** (a `.kalux` file, still encrypted); the recovery key; staying logged in |
| **A profile and its card** | `/profile/`, `/card/` | A name's public profile: its card, and for a business its reviews and mark. The card shows that the account exists and since when, and counts nothing |
| **Log in** | `/login/` | Open an account on this device, open a saved `.kalux` file, or set a new passphrase with the recovery key |

### A worker or a customer

| Page | Where | What it's for |
|---|---|---|
| **Job board** | `/jobs/` | Every posting, with its business, place, kind of work and pay if given. Open without an account |
| **Apply to this job** | on a posting | A short note, chosen resume facts and up to four credentials, sealed so only the business can read them, and signed in Shield |
| **Your applications** | `/jobs/applications/` | Every job applied to, and where each one stands |
| **Your resume** | `/resume/` | Facts about your work, kept in the vault. **Show facts** picks which to show; **Check facts** lets a reader check them |
| **Credentials** | `/credentials/` | Work history a business vouched for. **Show a credential** shows chosen facts; **Check a credential** says "Checked" only for an active one within its expiry |
| **Your requests** | `/requests/` | **Write a request** for the businesses in one field, on the board without your name, or **Send it privately** to up to ten businesses you pick |
| **Reviews** | `/reviews/` | Review a business you accepted a job offer from. A business replies here to reviews of it. Reviews are public and none names who wrote it |

### A business

| Page | Where | What it's for |
|---|---|---|
| **Post a job** | `/jobs/new/` | A public posting, with **How it reads on the board** and **What is public** shown before anything is sent. **Your postings** (`/jobs/yours/`) lists them, with edit, close and **Applications received** |
| **Your listings** | `/directory/yours/` | The business's listings in the directory |
| **Requests in your field** | `/requests/` | Customers' requests on the board; **Answer this request** seals the answer to that request's own key. Which business answered, and when, is public |
| **Opportunities** | `/opportunities/` | Work to subcontract, supplies, partnerships and referrals, posted for other businesses. **Post an opportunity**, **Your opportunities**, **Your responses**, **Responses received**, and **Send an opportunity privately** to up to ten businesses |
| **Vouch for someone** | `/credentials/vouch/` | Answer a person's request for a credential. **Credentials you vouched** lists them, to replace or withdraw |
| **Your mark** | `/mark/` | Ask for the label "Domain checked: &lt;domain&gt;" beside your name. **Ask for your name** (`/mark/name/`) asks for a name kept for a well-known business |
| **Check a business** | `/mark/check/` | The marker's page, open only to a marker account the admin added |

Every page above is built and tested, against a fake chain and a fake Shield where it reads or
writes. On the real build every write stops before Shield is asked, and the pages say what waits
on the programs.

## How it works

```
 The person's device                                  Aleo (programs not deployed yet)
┌───────────────────────────────────────┐            ┌───────────────────────────────┐
│  Kalux (static web app, in browser)   │            │  Ten Leo programs, kalux_*:   │
│                                       │            │  names, letters, jobs,        │
│  Encrypted vault (IndexedDB)          │            │  listings, requests, cards,   │
│   account · conversations · drafts ·  │            │  opportunities, marks,        │
│   keys · resume · credentials         │            │  credentials, reviews         │
│                                       │            │                               │
│  Reads public state ──────────────────┼◀───────────┤  Public: what is public on    │
│   through the Aleo explorer           │   reads    │  purpose, plus hashes,        │
├───────────────────────────────────────┤            │  commitments and heights.     │
│  Shield wallet (its own app)          │  signs     │                               │
│   signs every write ──────────────────┼───────────▶│  Private records: letters,    │
│   reads the account's records ◀───────┼────────────┤  offers, review tickets       │
│   (letters, offers, review tickets)   │            │                               │
└───────────────────────────────────────┘            └───────────────────────────────┘
```

- **The vault.** A random AES-256-GCM data key seals the account. The username and passphrase
  only unlock that key (PBKDF2-SHA256, 600,000 rounds). A recovery key adds another wrapped copy;
  a lost passphrase without one loses the account. "Stay logged in" is off unless ticked, and
  keeps the key on the device for at most 24 hours. `packages/vault/README.md` has the scheme.
- **The wallet.** Shield is the only wallet. Every write goes through one function in
  `packages/wallet`, which first checks against the explorer that each program on chain is still
  the exact version Kalux was built for (its pinned edition).
  Shield proves through Provable's service by default, and that service sees a call's private
  inputs (`packages/wallet/README.md`).
- **Sealed conversations.** A message is a private Aleo record (Aleo's lock) holding bytes sealed
  again under a key only the two parties hold (the conversation's lock). That key comes from a
  hybrid exchange, P-256 and ML-KEM-768 together, so reading a message takes breaking both. The
  first message, the hello, is signed in Shield, and the letters program writes the signing
  account into it, so nobody can start a conversation under someone else's name. Known limits:
  the hello and its answer (both names, the public key halves and an optional line of up to 300
  bytes) carry only Aleo's lock, and Shield's proving service sees them in plain; the
  conversation key does not rotate yet, the outer lock is not post-quantum, and nothing on chain
  is ever deleted.
- **Applications** are sealed to the posting's own hybrid hiring key, whose private halves are
  written to the business's vault before Shield is asked. Nothing public says who applied.
- **The job board, the directory and the opportunities board are public on purpose.** A posting
  names its business. A request on the board names no customer (the business that answers one
  is named): its id is a hash of a secret the customer's vault keeps, and its network fee is paid
  privately, so no public payment names the customer.
- **Job offers are private.** The terms go sealed in the conversation; the offer's private
  records hold a salted hash of them, the kind, the deadline and the partner app. The chain shows
  only which step was taken and when, and for an acceptance the last block it may land in. Once
  sent, an offer cannot be withdrawn or shortened on chain; its deadline can only move later.
  `docs/architecture/HANDOFF.md` is the format Kalux publishes for partner apps; none reads it yet.
- **Reviews come from accepted job offers.** Accepting an offer the business signed gives the
  customer a one-use review ticket in the same transaction. One review per job, which may be
  revised once and withdrawn; the business replies once to each version. The reviewer is never
  named on chain, though the business that made the offer knows who it is.
  Kalux cannot tell a real customer from a second account of the business, and the profile says so.
- **Credentials.** A business vouches only in answer to a person's request. On chain is an entry
  naming the issuer, a status and two heights, never the person or the words. The person shows
  chosen facts, and a reader checks them against the root and the chain.
- **"Domain checked: &lt;domain&gt;".** A marker account the admin adds checks a business's
  domain off chain and signs a mark of up to 400 days of 28,800 blocks (about 295 days at today's
  block time). The label shows only after the business accepts the
  mark on chain, and never says "Verified". The rules are in `docs/policy/MARKING_POLICY.md`.
- **Opportunities.** A business posts with a hybrid response key. Another business responds with
  one signed, sealed hello, so the opportunities program holds and counts no responses.
- **Names kept for well-known businesses.** The admin will reserve them before registration
  opens, so nobody can register them exactly. `docs/policy/RESERVED_NAMES.md` says what the list
  covers and how a business gets its name.

## Finding your way around

| Path | What's there |
|---|---|
| [`app/`](app) | **The Kalux app** (Next.js, exported as static files): the landing page and the app. Pages in `src/app`, their parts and words in `src/components`, each feature's logic in `src/<feature>`, most with a README |
| [`packages/crypto`](packages/crypto/README.md) | Hashes, the hybrid key exchange, the sealed envelope, disclosure. No network, no storage |
| [`packages/vault`](packages/vault/README.md) | The encrypted account store, the only code that opens IndexedDB. No network |
| [`packages/core`](packages/core/README.md) | The marketplace's rules as pure functions: names, postings, listings, requests, resumes, credentials, messages |
| [`packages/chain`](packages/chain/README.md) | Explorer reads, the program table per network, and the bindings for each program |
| [`packages/wallet`](packages/wallet/README.md) | Shield, and the one path every write is signed through |
| [`programs/`](programs/README.md) | The ten Leo programs, each with tests that include inputs that must fail. The README is the contract the chain package is written from |
| [`docs/`](docs/README.md) | The [product](docs/product/PRODUCT.md), the [architecture](docs/architecture/ARCHITECTURE.md), the [privacy model](docs/product/PRIVACY_MODEL.md), the [marking policy](docs/policy/MARKING_POLICY.md), the [reserved names](docs/policy/RESERVED_NAMES.md), the [landing page](docs/design/LANDING_PAGE.md), the [components](docs/design/COMPONENTS.md), and reading notes on [how Hewn does it](docs/reference/HEWN_CONCEPTS.md) and the detailed notes in [`docs/reference/hewn-dive/`](docs/reference/hewn-dive/) |
| [`brand/`](brand/README.md) | The logo and icons, and which version goes where |
| [`scripts/`](scripts) | The checks CI runs (secrets, layer boundaries, documents, hosting, the site in a browser, and `words.test.mjs`: no page or document says the work is paid for anywhere today) and, in `scripts/deploy`, the reserved-names batch file and its checker |
| [`.github/workflows/ci.yml`](.github/workflows/ci.yml) | What CI runs: checks, typecheck, tests, build, audit, the site in a browser, Leo tests and sizes |
| [`vercel.json`](vercel.json) | The static host's settings: the landing-only build goes up first, at kalux.hewnaccounting.com, before any program is deployed |
| [`docs/plan/PLAN.md`](docs/plan/PLAN.md) | The only place that says what is being worked on, what is next, what waits on Joshua, and the decisions |
| [`docs/design/DESIGN.md`](docs/design/DESIGN.md) | Colour, type, spacing and shape |
| [`CLAUDE.md`](CLAUDE.md) | The project's rules, K-01 to K-13 |
| [`LICENSE`](LICENSE), [`docs/policy/LICENSING.md`](docs/policy/LICENSING.md), [`NOTICE`](NOTICE) | The licence, what it means, and third-party material |

The layers, lowest first: `crypto`, then `vault` and `core`, then `chain`, then `wallet`, then
`app`. A package never imports one above it, and `crypto`, `vault` and `core` never touch the
network (rule K-08, checked by `scripts/check_boundaries.py`). Program and function names are
written out only in `packages/chain`'s tables (K-09).

## Running it locally

You need Node 22 (what CI uses), pnpm 10.28.0 (the `packageManager` in `package.json`) and
Python 3 for the checks.

```bash
pnpm install --frozen-lockfile
pnpm check        # no keys in the tree, and every package in its layer
pnpm typecheck    # every package and the app
pnpm test         # every package's tests and the app's (vitest)
pnpm exec vitest run --dir scripts   # the hosting scripts' tests
pnpm build        # the whole site as static files, in app/out
pnpm dev          # the app with Next.js's dev server
node scripts/build_landing.mjs   # the landing-only site, in app/out-landing
node scripts/stamp_csp.mjs app/out   # stamp the content security policy before hosting
```

The app needs no settings. `NEXT_PUBLIC_KALUX_NETWORK` picks `testnet` (the default) or `mainnet`.
Since no program is deployed, the program table is empty on both, and the pages say what waits.
To see the pages filled in, the browser tests build a throwaway copy of the app with each
`app/src/components/*/sample_source.ts` copied over its `source.ts`; every page then says it is a
sample.
Never commit a `.env` file or any key (K-05; `scripts/check_secrets.py` runs in CI).

The Leo tests need Leo 4.4.6, the version CI downloads and checks against a pinned SHA-256:

```bash
python3 -I programs/run_tests.py --leo /path/to/leo   # every program's tests
python3 -I programs/measure.py --leo /path/to/leo     # sizes against the deployment limits
```

To use the app for real you will need the Shield wallet, once the programs are deployed.

## Security

[`docs/product/PRIVACY_MODEL.md`](docs/product/PRIVACY_MODEL.md) says what is public, selective and private, and
what each piece leaves visible. [`docs/architecture/ARCHITECTURE.md`](docs/architecture/ARCHITECTURE.md) says how the code
does it. The cryptography in `packages/crypto` has not been reviewed by anyone outside the
project. If you find a security problem, please report it privately to Joshua Daniel Day at
hewnsupport@gmail.com, the contact address `docs/policy/LICENSING.md` gives, rather than in a public issue.
The licence lets you research Kalux's security in good faith and publish your findings.

## Where it came from

Joshua Day builds Kalux beside Hewn, his bookkeeping and payroll app. His reasons, as
`docs/product/PRODUCT.md` records them: a job and business marketplace carries far less liability than
payroll and accounting (no tax law), does not compete with the large accounting vendors, and can
reach mainnet sooner. Kalux was designed on 2026-12-03, from a read of how Hewn does private
messages, names, disclosure and storage (`docs/reference/HEWN_CONCEPTS.md`), and was made to stand alone
the same day. Hewn keeps being built, and one day it will use Kalux for its job board; Kalux will
never depend on Hewn.

Where the name comes from stays off the page until it has been reviewed with language and
cultural representatives (decision 8).

## Licence

Copyright (C) 2026 Joshua Daniel Day. All rights reserved.

Kalux is **source-available**, not open source, under the **Kalux Source-Available Licence,
version 1.0** ([`LICENSE`](LICENSE)). [`docs/policy/LICENSING.md`](docs/policy/LICENSING.md) explains it and is not
itself a licence. In short:

- You may read and study the source; build and run it, unchanged, on your own devices, to
  evaluate it, to check that the Kalux service is built from it and does what it says, or to
  research its security (with private changes for that research only, shared with no one and
  deleted after); and report and publish what you find, with short excerpts.
- You may not copy, share, sell or redistribute it, change it or build on it (beyond those
  private research changes), run it as your own site, app, product or service or to operate
  your own business, or use it to build something that does what Kalux does.

Using the published Kalux service needs no permission under the licence. Rights beyond it are
granted only by a written licence agreement signed by Joshua Daniel Day (hewnsupport@gmail.com).
Contributions are accepted only under a written contributor agreement, which does not exist yet,
so patches are not merged. The licence is a draft that has not been read by a lawyer.

Kalux uses parts of Hewn, used here under licence from the copyright holder; Hewn itself stays
under its own terms. Third-party material and its licences are listed in [`NOTICE`](NOTICE).

The software is provided "as is", without warranty of any kind. **Kalux**™ and the Kalux logo are
trademarks of Joshua Daniel Day and are not licensed.
