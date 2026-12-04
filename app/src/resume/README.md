# The resume

A worker's resume, kept in the vault, and facts shown from it. The format and the checks are in
`packages/core/src/resume_disclosure.ts`; the pages are in `components/resume`, their words in
`components/resume/copy.ts`.

| File | What |
|---|---|
| `service.ts` | Reading the resume, changing it (add, replace, remove, a new root, preparing a root), showing chosen facts, and `disclosureForApplication` for the apply flow |
| `resume.test.ts` | The service over a real vault in memory: roots, edits, refusals, lock and reopen, the older resume version |

## How it works

The resume is the vault's `resume` collection at version 2: the facts, and a commitment (where
each fact sits among 64 places, and a reference to its seed). The seed is 32 random bytes kept in
the vault's `keys` collection (`factSeeds`), written in the same vault transaction as the resume.
From the seed and the facts, crypto's disclosure code gives every place a salt and a leaf, and one
Merkle root over the 64 places. Places with no fact hold a blank, so the root is the same shape
for one fact or sixty.

Every change to the facts makes a new seed and new places, so a new root; the old seed is deleted.
"Make a new root" does the same without changing a fact. Showing facts does not change anything:
the same resume gives the same root, and the same fact the same salt and place, every time.

A disclosure (the text a reader is given) carries the root, the shown facts and, for each, its
place, its salt and the six hashes from its leaf to the root. `checkResumeDisclosure` in core
checks every fact and refuses the whole set if one fails, a place or a fact appears twice, nothing
is shown, or the root is not the one the reader expected.

## What a reader learns

- The shown facts, the root, and where each shown fact sits among the 64 places.
- Not how many facts the resume holds: every resume is 64 places, and the places are random.
- Not that any fact is true, or whose resume it is. A fact belongs to the committed resume; who
  wrote it is the worker. Facts a business vouches for are later work.
- Linkability, stated on the pages: two readers given facts under the same root can tell they came
  from one resume, and one reader can tell two disclosures came from one resume, until the worker
  changes the resume or makes a new root.

## Attaching facts to an application (not wired yet)

`disclosureForApplication(deps, groups)` loads the resume, gives it a root if it has none (kept in
the vault before anything is returned), and shows every fact in the chosen groups. It returns the
disclosure and its text, or a refusal (`nothing_chosen` when the groups hold no fact). To use it:

1. Core: a new version of the `application` body in `packages/core/src/message.ts`, with a
   `disclosure` field (the disclosure as a JSON object) in place of, or beside, `facts`. Its body
   check runs `checkResumeDisclosure` and refuses an application whose disclosure is refused. The
   whole message stays under crypto's 64 KiB; a disclosure of all 60 facts is under 60,000
   characters, so a body carrying both the plain facts and the disclosure of a large resume can
   pass it. Carrying only the disclosure avoids that: the facts are inside it.
2. Apply, the applicant: in `apply/service.ts`, where the draft collects the ticked facts, call
   `disclosureForApplication` with the ticked groups and put its disclosure in the body. The draft
   shows exactly what will be sent, so the reader view from `components/resume/parts.tsx`
   (`ReaderView`) can be shown there.
3. Apply, the business: where an application is opened, show the proven facts with
   `ReaderView`, and keep the root with the application so a later disclosure can be compared.

It travels inside the sealed application, so only the business holding the posting's hiring key
reads it. Nothing in it is put on chain.
