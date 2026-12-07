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
