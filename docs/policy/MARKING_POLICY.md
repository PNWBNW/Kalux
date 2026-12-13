# Kalux: the marking policy

Written 2026-12-07, for markers and for businesses. It says which names and domains a marker may
mark, and what a mark says. It is the policy of decision 19 in `docs/plan/PLAN.md` (the business mark
design's D16, taken as designed on 2026-12-04), written down as the code applies it. Nothing here
is live: `kalux_marks_v1` is written and tested and not deployed, so no mark exists yet.

## What a mark says

A mark is a public statement, made on Aleo by a **marker** (an account the admin adds with
`add_marker`), that at a given block the marker checked some facts about the business account that
holds a name, or for which the admin keeps it. It says what was checked and nothing more. It is
not a review of the business's work, prices, conduct, licences or staff.

The label beside a business is **"Domain checked: <domain>"**, with the domain as stored, in ASCII.
It is never "Verified", and no word of the label or its panel says verified, trusted, safe or
official (`app/src/components/marks/marks.test.tsx` and `ask_pages.test.tsx` hold that). A
domain written in other letters shows in its `xn--` form, never decoded, so a look-alike in
Cyrillic or Greek letters never reads as a Latin one.

Each check is one bit, and the panel says each set bit as one sentence (core's words,
`packages/core/src/business_mark.ts`):

| Bit | The marker | Needs |
|---|---|---|
| 1 | read the business's token in the file `https://<domain>/.well-known/kalux.txt` | a domain |
| 2 | read the token in the DNS TXT record at `_kalux.<domain>` | a domain |
| 4 | judged the domain to be the organisation's own | bit 1 or 2 |
| 8 | found a business with this name in a public business register | nothing more |

The program takes any other bit; this app shows no mark holding a bit it has no words for. This
app also asks for bit 1 or 2 on every mark: a mark with no domain is refused by the marking rule.

## The token

The business builds its token on "Your mark" (`/mark/`) or "Ask for your name" (`/mark/name/`), one
line:

```
kalux-mark v1 network=<testnet or mainnet> name=<name> account=<aleo1...>
```

It publishes the line in the file above (every line of the file a token line, sent over https,
with no redirect except one from the bare domain to its `www` address on the same path) or in the
TXT record above. The page says before the token is built that publishing it ties the domain to the
Shield account in public, for good: web archives and DNS history keep it after it is taken down.

## What a marker may mark

The marker's page, "Check a business" (`/mark/check/`, `app/src/marks/marker.ts`), refuses each of
these before anything is kept or signed. The order is the code's.

1. **The token.** It must be one well-formed token line, for the network the page is on. The
   name's key is computed from the token's name; no key is ever typed in, so a token for `acme`
   can never make a mark on the key of `acme-pay`.
2. **The marking rule** (core's `planMark`), before anything else about the mark is judged:
   - Never the marker's own account.
   - The check bits follow the program's rule, every bit is one this app knows, and at least one
     is a domain check (1 or 2).
   - The domain is lowercase ASCII letters, digits and hyphens, 4 to 253 bytes, with at least two
     labels, and is **exactly a registrable domain whose public suffix is in the ICANN section** of
     the Public Suffix List. That refuses a subdomain (`shop.acme.com`), a bare suffix, a suffix the
     list does not hold, and an address on a shared host in the list's private section, where
     anyone can get one (`acme.github.io`). The list is a pinned copy in
     `packages/core/src/public_suffix_list.ts` (its source commit `ac5bc7fb`, its SHA-256 and the
     date it was fetched are written at its head); it is never fetched while the app runs.
   - Neither the name nor the domain's first label (`paypa1` in `paypa1.com`) reads like one of
     this app's own words, or like a name on the business list of names kept for well-known
     businesses (`docs/policy/RESERVED_NAMES.md`, the look-alike rule). The one exception: bit 4 is set
     and the name and the label are both exact forms on one organisation's line of that list
     (`paypal` with `paypal.com`). A near match is always refused, with or without bit 4.
3. **The app's own words** (`appReservedWords`) are refused by name whatever the rule says.
4. **The days**: 1 to 400. The page offers 365.
5. **The evidence record** (core's `checkMarkEvidence`): the reads must hold the token; a file read
   only with bit 1, from the domain's own address, with status 200 or one redirect (301, 302, 307
   or 308) to the `www` address answering 200; a DNS read only with bit 2, from two to four
   different resolvers, each answer holding the token; a register entry exactly when bit 8 is set.
6. **The chain, read fresh**, for what the program would refuse after the fee is paid: the marker
   must be one the admin added and has not retired; the marker must not hold the name, and the
   name must not be kept for it; the token's account must hold the name as a business's, or nobody
   holds it and the admin keeps it for that account (`reserve_for`); the account must not be a
   person's; and no other trusted marker's mark may still stand on the name, unless the marker is
   the admin. A marker's own standing mark on the name is made again only when the marker asks for
   a renewal, since the business must then accept again.

A name kept back for a business that nobody holds yet, and that the admin may keep for the token's
account (an organisation's own name on the business list), passes the same checks; the marker
keeps the record and signs nothing, and makes the mark from that record once the admin has kept
the name for the account (`docs/policy/RESERVED_NAMES.md`, "How a real business gets its name").

## What the program holds a marker to

`kalux_marks_v1` (`programs/README.md`) refuses a mark from anyone but a trusted marker signing
for itself, a mark on the marker's own account, more than 400 days, a key held by another account
or as a person's, a key nobody holds unless the admin keeps it for that account, and a key whose
mark still stands under another trusted marker (only the admin may replace that one). It does not
know the business list or the suffix list: those are this app's rules, and the viewer's app runs
them again before it draws a label.

## When a mark shows

Only after the business accepts it on chain (`accept_mark`, naming the checks, domain and evidence
it read), while it has not ended and has not run out, beside the account that holds it and holds
the name as a business's, when the admin had not retired its marker at the block it was made, and
when every bit is one this app knows and the domain passes the rule above (chain's `markStanding`).
The viewer's app also runs the marking rule again on the mark as stored, so a mark written for a
look-alike shows nothing. Most businesses have no mark, so a missing label says nothing. A read
that fails says "Could not check for a mark right now", never "no mark".

## Ending a mark

The program lets the business end its own mark at any time unless it already has an end that
counts (`drop_mark`), whether or not the mark was accepted or has expired; this app has no page for
that yet. A marker ends its own marks, and a retired marker's, with `unmark`; only the admin ends
another trusted marker's. The admin retires a marker with `retire_marker`, from a block at or
before now, and every mark and end that marker made from that block on stops counting. The chain
records only who ended a mark, never why.

## What a marker keeps

The evidence record (what was read, how, the contact the business used, notes) stays in the
marker's own vault (`mark_evidence`, a hundred at most); on chain is only its salted commitment.
It can hold personal details, so it never leaves the marker's device unencrypted, except in the
marker's own saved-account file. It proves the marker wrote that record before the mark, not that
the record is true.

## Not built yet

- There is no contact address for asking for a name, and no marker is named: the pages say so.
- No marker account exists, since nothing is deployed.
