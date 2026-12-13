# Business marks on the pages

Slice M4 of the business-mark design: where a page shows a business, it shows that business's mark
when chain's rule says it shows, and nothing else. The rule is chain's `markStanding` (through
`readMarkStanding`, `packages/chain/src/programs/marks.ts`); the words are core's
(`packages/core/src/business_mark.ts`) and `components/marks/copy.ts`. Asking for a mark, accepting
it and the marker's page are later slices (M5, M6).

| File | What |
|---|---|
| `live.ts` | Whether a build's table holds the marks and names programs. Nothing else is loaded or read without them |
| `standing.ts` | `readMarkView(chain, name, account)`: `not_live`, `none`, `failed` or `shown` (with who ended it when rule 6 ignored an end); `markFitsName`, the marking rule run again by the viewer; `readAdminKept` for the profile's line (D14) |
| `marks.test.ts` | Both over the sample marks: shown, each of the six rules hiding a mark, each read failing, a build without the program |
| `../components/marks/MarkPanel.tsx` | The one component a page uses: `<MarkPanel name={…} account={…} />`, `variant` `card`, `full` or `profile` |
| `../components/marks/MarkBody.tsx` | The label and its panel, loaded by MarkPanel with a dynamic import |
| `../components/marks/source.ts` | The chain a mark is read from: the open account's. `sample_source.ts` is the screenshot build's |
| `../components/marks/sample_marks.ts` | The made-up marks the tests and screenshots read. Never in the real build |

## Where the label shows

Each place passes the business name it shows and the account it shows beside it; the mark shows
only when that account holds the mark and the name (rule 3), so an answer or a posting made under
a name by an account that does not hold it now shows no label, whatever the name's holder has.

| Place | Name | Account | Variant |
|---|---|---|---|
| A posting (`components/jobs/PostingPage.tsx`) | the posting's business name | its poster | full |
| A posting on the board and on "Your postings" (`components/jobs/PostingCard.tsx`) | the same | the same | card |
| A listing (`components/directory/ListingPage.tsx`) | the listing's business name | its poster | full |
| A listing in the directory (`components/directory/parts.tsx`) | the same | the same | card |
| A profile (`components/directory/ProfilePage.tsx`) | the name in the address | the holder on its card (no card shown: nothing) | profile |
| An answer to a request (`components/requests/RequestsPages.tsx`) | the name the answer gives | the account that sent it | full |
| A conversation's header (`components/messages/MessagesPages.tsx`) | the name the conversation is with | the other side's account | full |

`full` is the label as a disclosure: opening it shows each check as core's sentence, the marker's
account and that the admin named it, the blocks it was made, accepted and ends at, who ended it when
an end was ignored (rule 6), that a testnet mark means nothing on mainnet, what the mark does not
mean (`MARK_DOES_NOT_MEAN`), and the check-it-yourself commands (`markCheckCommands`) with the token
line to look for (written out only when this app shows the name). `card` is the label alone, since
the card is a link. `profile` is `full`, and when no mark shows, the line "The … admin kept this
name for this account." when `reserved_for` and `owner_of` both name the card's holder (D14), never
as a label.

## Beside a name the app keeps back

A marker's key can be careless or stolen, and the program cannot hold the business list, so a
mark could be written for a look-alike (`paypa1` with `paypa1.com`). The viewer's app runs the
rules again before it draws anything:

- The name. `readMarkState` (MarkBody.tsx) asks `checkChainName` first, the same check the page
  makes before it shows a name (`account/chain_names.ts`). A name the page shows as the account in
  its place (one of the app's words, a name kept for a business or a look-alike of one, not held by
  the account the admin kept it for) gets no label and no line, and its mark is not read. MarkPanel
  also draws nothing while `shownName` says the page does not show the name.
- The name and the domain together. `markFitsName` (standing.ts) runs core's `planMark` on the
  mark as stored: neither the name nor the domain's first label may match the app's words or the
  business list, unless check 4 is set and both are exact forms on one organisation's line
  (`paypal` with `paypal.com`, `bank-of-america` with `bofa.com`). A mark with no domain is held to
  the name alone (`nameRefusal`). A mark that fails shows nothing, as one the six rules hide.

## Check it yourself

The panel gives only the commands for what the marker checked: the two `curl` commands and the
line about running the second for the website check (1), the `dig` command for the DNS check (2),
both for both. The line above them names only what was checked, so "if the line is gone" is true
of every command shown.

## What is never shown

- A mark the rule hides. Most businesses have no mark, so its absence says nothing.
- "No mark" or "not checked" for a read that failed: the page says core's `MARK_COULD_NOT_CHECK`.
- The words "verified", "trusted", "safe" or "official" (`components/marks/marks.test.tsx`).
- Anything in a build whose table has no marks program: no read, no label, no line. That is every
  real build until `kalux_marks_v1` is deployed; a page then shows the label with no change here.

## Loading

MarkPanel checks the table first and loads `MarkBody.tsx` and `standing.ts` with a dynamic import
only when the build can read marks; in a build without the program they never load and nothing is
read.

Chain's mark rule and core's domain rule (with its pinned public suffix list, about 150 KB of
source) do load with every page that shows a business, in every build. MarkBody imports them
through `@kalux/chain` and `@kalux/core`, whose index modules the pages already load, and the
bundler (Turbopack, Next.js 16.4.6) keeps what an index re-exports in the chunk that holds the
index. Measured on the exported jobs, directory and messages pages: about 166 KB more script
before compression, about 52 KB after gzip, than on `main`. Next's experimental
`turbopackModuleFragments` flag moved the list back into a chunk no page loads up front (tried
once; not turned on here, since it changes how the whole app is bundled).

## The sample

`components/marks/sample_marks.ts` holds made-up marks under the names the other samples show (the
sample board and directory, the sample conversation): one shown with the website check, one with
the DNS check and the judged domain and an end that does not count, one on the conversation, one
whose read fails, one name the admin kept, and one mark for an account that no longer holds its
name. Nothing in the app imports `sample_source.ts`; the screenshot run copies it over `source.ts`
in a throwaway copy of the app, and every label there carries the Sample tag. The tests check that
no shipped file imports the sample. The test that the exported site holds none of it runs only
where `app/out` exists: CI runs the tests before it builds, so there it is reported as skipped, and
the import checks are what hold it until a CI step runs that test after the build.

## Asking for a name or a mark, and accepting one (slice M5)

Two pages, both for a business account: "Your mark" (`/mark/`) and "Ask for your name"
(`/mark/name/`, the name after `#`). The name step links to the second under its refusal of a
business's own name on the list (never under an impostor form such as `paypal-help`).

- **The token** (`ask.ts`, core's `markToken`): one line, `kalux-mark v1 network=<n> name=<name>
  account=<aleo1…>`, for the file `https://<domain>/.well-known/kalux.txt` or a TXT record at
  `_kalux.<domain>`. Before it is built the page says what it makes public, and a box must be
  ticked. `planAsk` runs core's `planMark` (D16) with a placeholder marker, so a request no marker
  could ever mark is refused here: a subdomain, a shared host, a suffix, a domain that reads like
  the app's words or another business's kept name, and, for a kept name, a domain whose first part
  is not one of that business's own names on the list.
- **What is kept**: the request (kind, name, domain, account, network, whether a marker would
  have to judge the domain, when) in the vault collection `mark_asks`, newest first, ten at most;
  the token is rebuilt from it, never stored. Nothing is sent: there is no contact address and no
  named marker yet, and the page says so. A request for a mark checks first that the names program
  shows this account holding the name as a business's (when the program is live).
- **The name step** (`account/names.ts`): `checkTypedName(typed, known, keptForYou)` lets an exact
  business-list name through as `kept` only when it is in `keptForYou`, which `readKeptForYou`
  fills from `reserved_for` when it names the connected account and the account is a business.
  Look-alikes, the app's own words and names off the list are refused as before, and nothing is
  read for them.
- **Accepting** (`accept.ts`): `readOwnMark` reads the mark on the account's own name fresh and
  says what it is (none, another account's, ended, expired, accepted, not held, could not check,
  or waiting). A waiting mark is judged as if accepted now (chain's `markStanding` and the marking
  rule); one no page would show is refused before signing, with why. `acceptMark` reads it again
  just before Shield is asked: if it is not the mark the page showed, nothing is signed. It sends
  `accept_mark` with the checks, domain length, domain and evidence of the mark the page showed,
  with a public fee (the holder's account is public in a mark by design), so a mark whose checks,
  domain or evidence change on chain after that read makes the program refuse the accept. The
  program binds only those four: a mark written again with the same four but another marker, made
  height or end (the same marker renewing it for fewer days, or another marker) is accepted in its
  place. So once the accept reaches the chain, `readAfterAccept` reads the mark again and compares
  every member but the accept height with the mark the page showed: `accepted` (the page says it
  now shows) only when they match and chain's six rules and the marking rule show it;
  `accepted_other` when another mark was accepted; `accepted_hidden` when it shows on no page now;
  `unconfirmed` when it does not read back accepted yet. Whether `accept_mark` should also take
  the marker and the end height is a program change, open for Joshua (docs/plan/PLAN.md, decision 19).
  A waiting mark no page would show is given no words (`shown` is null), so a look-alike domain is
  never drawn in the label's form; the "Made by" line calls the account a marker the admin named
  only when the markers mapping bears that out.
- **An accept that may still land** (`pending.ts`): `accept_mark` names no last block, so before
  Shield is asked the mark the page showed is kept in the vault collection `mark_accepts`. While it
  is kept and the chain still reads that same mark waiting, Accept is not offered (`pending`, and
  the page says "An accept may still land. Read again later.") for `MARK_ACCEPT_WAIT_MS` (15
  minutes, this app's choice, as for postings) after Shield was asked; after that Accept is offered
  again under a warning that the earlier one may still land and that a second accept would then be
  refused with its public fee paid. The entry goes when a read shows the mark accepted, changed,
  ended, expired or gone, and when Shield did not send the accept. A lock and reopen, and the
  account file, keep it (`ask.test.ts`). Nothing is signed when it cannot be kept first.
- **Not deployed**: while the build's table has no marks program, `readOwnMark` and `acceptMark`
  read and build nothing, and the wallet's pinned-edition check stops any write before Shield.

The sample (`components/marks/sample.tsx`, marked `SAMPLE-FIXTURE-MARK-ASKS`) is imported by no
route; `components/marks/ask_pages.test.tsx` checks that and that the exported site holds none
of it.

## The marker's page (slice M6)

"Check a business" at `/mark/check/` (`components/marks/MarkerPage.tsx`). Its words are in
`components/marks/marker_copy.ts`; none says verified, trusted, safe or official.

The marking policy, which names and domains a marker may mark, written for markers and for
businesses: [`docs/policy/MARKING_POLICY.md`](../../../docs/policy/MARKING_POLICY.md).

- **Who sees what** (`marker_role.ts`): `readMarkerRole` reads the `markers` entry of the linked
  Shield account and the latest height, fresh. The form, the records and "End a mark by name"
  open only for an entry the admin added and has not retired; the admin's part only for the
  account every program's admin annotation names. An account never added sees that and nothing
  else. A retired one sees that, and its records read only (nothing can be made or ended), so it
  can hand them over: they travel in the account file. While the build's table has no marks or names program nothing is read and
  the page says what opens when they are live.
- **Planning a mark** (`marker.ts`): `planMarkLocal` parses the business's token, refuses another
  network, then runs core's `planMark` (the marking rule) before anything else, then refuses the
  app's own words, days outside 1 to 400, and a record core's `checkMarkEvidence` refuses. The
  rule comes first because the evidence check alone accepts a record for a domain the rule refuses
  (a shared host's address, a look-alike). `planMarkerMark` then reads, fresh, the marker's entry,
  the height, `owner_of`, `info`, `reserved_for`, `account_kind` and the mark on the name, and
  refuses what the program would: the marker's own name or one kept for it, a name held by another
  account or as a person's, a name nobody holds that is not kept for the token's account (unless
  the admin may keep it for that account, below), a person's account, and a standing mark by
  another marker the admin has not retired (unless the caller is the admin). It also refuses the
  marker's own standing mark on the name unless the marker ticks "Renew my mark on this name"
  (`already_made`): a renewal replaces it and resets the business's accept. Nothing is read when
  the local rules refuse.
- **Making it**: `makeMark` plans again, makes a 32-byte salt and the commitment, keeps the record
  in the vault collection `mark_evidence` (`evidence.ts`, a hundred at most) with the time Shield
  is asked (`sentAt`) before Shield is asked, then sends `mark` built by chain's `markInputs` (the
  key computed from the token's name) through the wallet's one write path with a public fee, and
  reads the mark back. When Shield surely did not send it the record is removed; when the end is
  not known it stays. Nothing is signed when the record cannot be kept first.
- **A mark that may still land**: `mark` names no last block, so for `MARK_SEND_HOLD_MS` (24 hours,
  this app's choice) after Shield was asked, a record whose mark is not on chain stays, and
  `makeMark` refuses another mark for the same name, account and marker (`may_still_land`, with
  the time to look again): it would carry a second record and a second public fee, and replace the
  first. The page also drops the plan after every answer, so Make is not pressed twice for one
  check.
- **A name the admin keeps for the business** (business-mark.md, section 5, steps 3 and 4): when
  nobody holds the name and the admin has not kept it for the token's account yet but may (an
  organisation's own name on the business list, kept back for nobody or for another account), the
  check passes every rule a mark does, and the summary offers "Keep the record" instead of "Make
  the mark". `keepRecord` keeps the record and its salt with `sentAt` null and signs nothing. Once
  the admin has kept the name for the account, "Your records" offers "Make the mark", and
  `makeKeptMark` plans it again fresh and sends `mark` with that same commitment (the time Shield
  is asked written first; set back to null when Shield surely did not send it). The admin's
  `reserve_for` is refused (`no_record`) when the admin is a marker itself and keeps no record of
  that token on this device; when the admin is not a marker, the step says to keep a name only once
  the marker who checked the token says it keeps the record.
- **The signing account**: every call is planned for the linked account, and the port
  (`marker_port.ts`) sends nothing when Shield holds another one just before the write path is
  asked (`account_changed`, or `not_connected`).
- **Ending a mark** (`planUnmark`, `endMark`): the program's rules for `unmark`: an end that
  counts (the holder's, or a marker's made before its retirement) cannot be ended again, and
  another standing marker's mark only by the admin.
- **The records** (`readKept`, `removeKept`): each kept record with what its mark is now. A record
  can be removed: at any time when nothing was signed with it; when no mark carries it, once
  `MARK_SEND_HOLD_MS` has passed since Shield was asked; when its mark ended or ran out, 365 days of
  28,800 blocks (`EVIDENCE_KEEP_BLOCKS`, about 265 days at the 2.18 seconds a block measured on
  testnet on 2026-12-08) after; when another mark replaced it, the same 365 days after it could have ended
  (the replacing mark's height plus the record's days, since a replaced mark was made before the
  one that replaced it), and not within the hold. `removeKept` reads the chain again and removes
  only what those rules allow.
- **The admin's part** (`marker_admin.ts`): `add_marker` (refused for the zero address and for any
  account the mapping holds), `retire_marker` (refused above the latest block and unless it moves
  earlier), and `reserve_for` taken from a business's token (only an organisation's own name on the
  business list that the chain keeps reserved, never a held name, one in its release hold, a
  person's account or the admin's). Each is sent with `allowAdmin` and read back.

The sample (`components/marks/marker_sample.tsx`, marked `SAMPLE-FIXTURE-MARKER`) is imported by no
route; `components/marks/marker_pages.test.tsx` checks that and that the exported site holds none
of it.
