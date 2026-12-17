# Kalux: product design

Written 2026-12-03. Decisions marked **(Joshua)** are his, from that day's conversation. Lines
marked *proposal* are suggestions he has not confirmed. Nothing here is built.

## What it is

Kalux is a marketplace where people and businesses find each other: work, customers and services.
It is a standalone app on Aleo, the sibling of Hewn. Hewn helps businesses operate; Kalux helps
businesses connect.

**It stands alone (Joshua, 2026-12-03).** Kalux has its own programs, its own storage, its own web
address and its own code, and needs nothing of Hewn's to run. Hewn is a reference to read while
building. Later Hewn will use Kalux for its job board; Kalux will never depend on Hewn
(`docs/architecture/ARCHITECTURE.md`).

Why it exists as its own product (Joshua): a job and business marketplace carries far less
liability than payroll and accounting (no tax law), does not compete with the large accounting
vendors, and can reach mainnet sooner. Hewn keeps being built and will use Kalux for its job board
once Kalux is complete.

## Three kinds of user, three doors (Joshua)

The first thing the app asks is which of the three you are. Each door opens onto the *other side*
of your pairing: you see what you came to find.

| Door | You are | You see | You can make | Pairing |
|---|---|---|---|---|
| **Looking for work** | A worker | Jobs posted by businesses | A resume and profile; applications to jobs | Business ↔ worker |
| **I run a business** | A business | Requests posted by customers; workers' applications to your jobs | Job postings; a business listing; answers to requests | Both pairings |
| **I need work done** | A customer | Businesses, by the kind of work they do | A request for work to be done | Customer ↔ business |

- Anyone can open a posting and read it. Acting on it (applying, answering, posting) needs an
  account.
- **Workers don't post** (Joshua). They build a resume and apply to jobs.
- A business sits in both pairings: it hires workers and it serves customers.

## Accounts

- **A Shield wallet is required to create an account** (Joshua). Messages, applications and offers
  travel as private records on Aleo, and the wallet is what signs them and reads them back. This
  is how Hewn already sends letters, messages and job offers (`docs/reference/HEWN_CONCEPTS.md`, section 1).
- Browsing public listings needs no wallet. *Proposal:* keep it that way, as Hewn's `/board` does,
  so a visitor can look before installing anything.
- There is no server and no database. An account's working data lives in an encrypted vault in the
  browser's IndexedDB; the chain holds the records; the wallet can always find them again.

## What gets listed

| Listing | Who posts it | Cost to post | Public or private |
|---|---|---|---|
| Job | A business | A fee | Public |
| Business listing (what it does, where, whether it is taking clients) | A business | Not decided | Public |
| Request for work | A customer | A fee | Public on the board (the customer not named), or private to businesses the customer picks: see `docs/product/PRIVACY_MODEL.md` |
| Resume | A worker | Free | Private; shown only to businesses the worker applies to |

Job types: full-time, part-time, seasonal, contract, temporary, apprenticeship. (Hewn's program has
the first five; apprenticeship is new.)

## The Kalux card (Joshua)

Each account gets a card: a **soulbound NFT** (it cannot be transferred) that reflects tenure and
activity on Kalux. Later, Hewn can read it as a reference for someone who is active on Kalux.

Kalux issues its own card from its own program (`kalux_cards_v1`, written and tested in #24, not
deployed). What it shows beyond tenure, and which parts are public, is open; nothing public may
count a person's activity (`CLAUDE.md`, K-03).

## Fees (Joshua)

- A business pays to post a job.
- A customer pays to post a request for work.
- A worker pays nothing to apply.
- A small fee on every transaction, about one cent, goes to the **Kalux Foundation** for operating
  costs.

Amounts other than the cent are not set. For reference, Hewn charges $1 a job posting and $5 a day
to feature one.

## Paying for the work

Kalux never moves money for a job (decision 17 in `docs/plan/PLAN.md`, settled by Joshua on
2026-12-04 and reworded 2026-12-13, after this document was written). Accepting a job offer in
Kalux gives each side a private hand-off record. The agreement, the payment and the channels after
them are for a partner app (Hewn is the first) to make from that record; taking a hand-off to a
partner app is being built. No Kalux program or page has a payment path. What is built of
Kalux's side of the hand-off (the offer with its terms, the acceptance and the export) is in
`docs/plan/PLAN.md` (decision 23); nothing is deployed. `docs/architecture/HANDOFF.md` is the format
Kalux publishes for partner apps; none reads it yet. The fees above are a separate matter.

## Where it lives (Joshua)

`kalux.hewnaccounting.com` (Joshua, 2026-12-03), with `www.hewnaccounting.com/kalux` sending people
there. It is a subdomain and not a path because a path under `www.hewnaccounting.com` would share
Hewn's web origin, and with it Hewn's stored books and wallet connection. The app is a static site
(no server), so any static host serves it. The DNS record and the host are not set up yet.

## Navigation

Discover, Jobs, Businesses, Services, Opportunities, Messages, Profile. One app: moving between
finding work and finding a business never feels like changing products.

| Area | Holds |
|---|---|
| Discover | The three doors, and a mixed feed once signed in |
| Jobs | Job postings; for a business, its own postings and applicants |
| Businesses | The directory of business listings |
| Services | Customers' requests for work; for a customer, their own requests and the answers |
| Opportunities | Business-to-business postings |
| Messages | Every private conversation |
| Profile | The account, the resume or business listing, the card, settings |

## Open decisions

The current list, with a proposal for each, is in `docs/plan/PLAN.md`. Two were settled on 2026-12-03:

1. **Names and identity:** *settled.* Kalux has its own registry (`kalux_names_v1`, written and
   tested in #10 and #20, not deployed). The Aleo Name Service can come later.
2. **Programs:** *settled.* Kalux has its own Leo programs for everything; it calls none of Hewn's.
3. **The one-cent fee: on which transactions, and how.** A fee paid as a public transfer shows
   who paid it. On a posting that costs nothing (the posting is public anyway). On a private
   message it would put the sender's account on public view each time, which works against
   private messaging. *Proposal:* charge the cent on postings and applications, and leave plain
   messages free until a private way to collect it is proven. (The proposal also named payments;
   Kalux makes none, decision 17.)
4. **Moderation:** a public chain keeps a posting forever. The app can decline to show one; that
   needs a rule and someone to apply it.
5. **Which selective disclosure feature comes first** (`docs/product/PRIVACY_MODEL.md`).
6. **The card:** what it shows beyond tenure, and how Hewn reads it.
7. **Fee amounts** for jobs and requests.
