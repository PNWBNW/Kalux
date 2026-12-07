# Posting an opportunity, the board and responding

A business posts, edits and closes an opportunity on the business-to-business board
(`kalux_opportunities_v1`). It follows `app/src/post`, the job postings, step for step; what
differs is said below. The pages are in `components/opportunities`, their words in
`components/opportunities/copy.ts`. The routes are `app/(app)/opportunities` (the home),
`opportunities/new`, `opportunities/edit` (`#id=`), `opportunities/close` (`#id=`) and
`opportunities/yours` ("Your opportunities", the business's own, read from the network 20 at a
time). The nav carries one entry, "Opportunities". The home also carries the board of open
opportunities, whose cards open one opportunity in place of the list, with Respond, and
`opportunities/sent` is "Your responses" (see [The board](#the-board) and
[Responding](#responding) below). Responses received are the next slice: there is no inbox yet.

| File | What |
|---|---|
| `service.ts` | `postOpportunity`, `editOpportunity`, `closeOpportunity`; sending again (`deliver`), giving up (`discard`), clearing a given-up post (`clearGivenUp`, decided by `changeFate`), finishing sends left open (`settle`); what the account may do now (`readStanding`, `postBlocked`); the body's size (`measureBody`); the response keys kept (`keyCount`, `keptOffer`) |
| `sending.ts` | The vault's `opportunity_sends` collection: one entry per change on its way, its stage, the key it carries and why it failed |
| `port.ts` | The one door to the chain: an opportunities call made into the wallet's write request, with a public fee |
| `form.ts` | The form's fields as typed, checked into an opportunity core accepts, and an opportunity turned back into the form for an edit |
| `test_support.ts` | A scripted chain and a fake Shield that runs the program's checks (too late, fee, owner, exists, cap, missing, status, expired), for the tests |
| `opportunities.test.ts` | Post, edit and close over a real vault in memory: the keys before the send, refusals that send nothing, failed and uncertain sends, keys kept across edits, lock and reopen |
| `board.ts` | The board: `readBoard` a page of 12 at a time, newest first, every opportunity or a field's view merged with field 0; `boardView`, what it shows and counts |
| `hide_list.ts` | This app's published hide list (PLAN decision 4, the design's O-15): opportunities and business names it does not show. Empty |
| `respond.ts` | `draftResponse`, `respond`, `deliverResponse` (Try again), `giveUpResponse`, `loadResponding`; every refusal before sealing |
| `responding.ts` | The vault's `opportunity_responding` collection: responses on their way, and the words of those that landed |
| `board.test.ts`, `respond.test.ts`, `respond_shield.test.ts` | The board over the fake program; responding over the fake program and the fake letters chain; one response through the wallet's real write path with a private fee |

The program and function names come only from chain's builders (`postOpportunityInputs`,
`updateOpportunityInputs`, `closeOpportunityInputs`). Every call goes through the wallet's one
write path: the pinned-edition check, then Shield. While the program is not deployed, post, edit
and close stop at `not_live` before anything is signed, and the pages say the board is being
built.

## The response key

Made on the device for each new opportunity: a P-256 pair and a 64-byte ML-KEM-768 seed. The
public halves go on chain (`response_key`, `response_kem`). The private halves are kept in core's
`keys` collection, by opportunity id: `opportunity` and `kemOpportunity`, lists, oldest first.

They are written in one vault transaction with the opportunity's line in core's `opportunities`
collection (`posted`) and its send entry in `opportunity_sends`, before Shield is asked. So a
response sealed to the key can be opened even if the page goes away while Shield is asking.

## Editing and the key

An edit sends the key the chain holds now, found among the kept ones, unless the business ticks
"Make a new response key". Then a new pair and seed are made and added to the lists, in the same
transaction as the send entry and before Shield is asked. Earlier keys are never deleted, so a
response sealed to an older key still opens. The vault keeps at most 16 keys per opportunity
(core's `MAX_RESPONSE_KEYS`): asking for a 17th is refused (`too_many_keys`) before anything is
made, and the form says so in place of the tick box. A key made for an edit that is then given up
stays kept, since Shield may have sent it.

A device that keeps none of the opportunity's keys can still edit it, with a new key: the edit
page ticks "Make a new response key" and locks it on. Without a new key such an edit is refused
(`no_key`). Responses sealed to the old key then open only where that key is kept.

The field of work stays as posted: the program's `update` has no field input. To change it, the
business closes the opportunity and posts a new one.

## Refused before signing

Each of these returns before Shield is asked, with nothing sent and nothing paid.

| Refusal | Where |
|---|---|
| A person's account (`not_a_business`), no registered name (`no_name`) | `whoRefusal`, first in post, edit and close |
| Days outside 1 to 30 (`bad_days`) | post and edit; the form checks it too |
| The program not deployed (`not_live`) | `programsLive`, post, edit and close; the pages show "being built" in place of the form |
| Words that do not check, or a body over 1,488 bytes packed (`bad_opportunity`, `body_too_long`) | `measureBody`, post and edit; the form shows the size as it is typed |
| The name not held by this account, a person's name, or the name not readable (`name_not_held`, `person_name`, `name_unchecked`) | `readStanding` and `postBlocked` for a post; `nameStanding` and the opportunity's own name for an edit |
| A fee setting that is not 0 (`fee_not_zero`) | `postBlocked`, read from the program's settings |
| The open cap reached, counting posts still on their way (`over_cap`) | `postBlocked`, and again inside the vault transaction, for a post made meanwhile in another tab |
| No such opportunity of this account, removed, not open, expired (`no_opportunity`, `not_yours`, `removed`, `not_open`, `expired`) | `ownNow`, edit and close (an expired one can still be closed) |
| A change already on its way (`pending`), another tab sending (`in_progress`) | the vault transaction; the send lock |
| No kept key is the one on chain (`no_key`), a 17th key (`too_many_keys`) | `editOpportunity`'s vault transaction |
| Too many entries kept (`full`) | the vault transaction |

Try again reads the chain again first (`deliver`), so a name lost, a fee set or a cap reached
since the first try is refused there too.

## valid_until, Try again and Give up

As in `app/src/post`: every call names the last block it may land in, `valid_until`, set to the
height read just before the entry is marked "asking", plus `POST_WINDOW_BLOCKS` (1,200). The
opportunities program takes `valid_until` on `update` and `close` as well as `post`, so the entry
keeps the largest one (`landBy`) for every action, written before Shield is asked.

Try again, Give up, a given-up post and clearing it work as they do for a job posting
(`app/src/post/README.md`): Try again sends the same call under the same id and key after reading
the chain; when Shield did not say how a try ended it looks for the change on chain, then the
transaction, and waits 15 minutes (`RESEND_WAIT_MS`) before sending again; Give up deletes what a
send that never landed made, and keeps it as "given up" when it may still land, until the chain is
`SETTLED_BLOCKS` (100) past `landBy`.

Giving up an edit or a close works differently from a post, because a given-up edit that still
landed could overwrite a newer edit, and a given-up close could still close the opportunity for
good. One surely not sent is taken away at once, leaving the opportunity as the chain has it. One
Shield may have sent is not given up while it may still land: `discard` refuses with
`may_still_land` and the block from which it can be given up (`landBy + SETTLED_BLOCKS + 1`), or
with `unbounded` or `chain_unreadable`, and the entry stays, so no newer change can be made
meanwhile (`pending`). If it lands it is finished; once the chain is past that block without it, it
is taken away.

Once an entry is kept, it is the change. If `deliver` refuses its first try (the height could not
be read, say), the entry is marked failed with that refusal and the call comes back as the entry's
outcome, not as a refusal of the form. The post form then shows where the entry is in place of
its button, so a second press never makes a second id and key; Try again sends the kept one. The
send buttons also do nothing while a send runs in the tab. A transaction id from the port that does
not read as one is not kept, so the kept sends always read back.

Closing is public and permanent. The keys and the line stay in the vault, so responses that arrive
before or after the close can still be opened once receiving responses is built.

## The board

`readBoard` reads through chain's readers only: `readOpportunityBoardPage` for every opportunity,
`readFieldOpportunities` for one field. A field's view merges that field's index with field 0's
("open to any field") by when each was posted, newest first, so a business sees everything open to
it; field 0 alone shows only those open to any field. The chain's height is read once, with the
first page, and every status is worked out at it. The page shows 12 at a time with "Show older
ones".

What the board leaves out, and what it counts (`boardView`):

| Opportunity | Shown | Counted |
|---|---|---|
| Removed by the program's administrator, or named by this app's hide list (by key or business name) | never | never |
| Closed, or past its end | no | "closed or ended left out" |
| Its business name not held by the account that posted it, or not checked | only when the person asks, marked | yes |
| Under a name this app keeps back (`account/chain_names.ts`) | no | yes |
| One that cannot be read, or whose words or facts this app would not write | a gap at its place | yes |

The hide list (`hide_list.ts`) is published in this app's source, so anyone can read what is
hidden and why; only the administrator adds to it, by a pull request. It is empty: nothing is
deployed. A hidden opportunity reads as removed (chain's `opportunityStatusAt` with `hidden`), so
this app also sends no response to it. The program is not changed by it.

While the opportunities or names program is not in chain's table (the real build today), the board
reads nothing and says it opens when the program is live.

The board sits inside the app's shell, so it needs an open account. The design lets anyone read it,
as on Jobs, where a visitor gets a plain frame (`components/jobs/JobsFrame.tsx`); a visitor's board
is not built yet, and `PLAN.md` (decision 20) carries it as an open point.

## Responding

A response is core's `opportunity_response` message: the opportunity's poster and id, this
business's registered name, a note of up to 2,000 bytes, and a listing id (the logic takes one; the
page sends none yet). `respond` seals it with crypto's `sealResponse` to the opportunity's hybrid
response key (P-256 and ML-KEM-768), under the poster's lookup id (`opportunityLookupId`, one per
poster, the design's O-10), and sends it as one signed `hello` record of the letters program
through the messages' letters port, whose every call asks for a private fee. The largest response
(a note of 2,000 bytes of the characters JSON writes longest, and a listing id) fits one hello's
7,936 bytes sealed (`respond.test.ts` checks it); `too_long` is still checked before sealing. An
opportunity has no address of its own yet: a link to one would need a new address builder in
`components/address`, so the board opens it in place.

### Refused before anything is sealed or signed

Each returns with nothing sealed, nothing kept and nothing sent.

| Refusal | Where |
|---|---|
| A person's account (`not_a_business`), no registered name (`no_name`) | `opportunityRefusal`, inside `draftResponse`; the page shows no form |
| The account's own opportunity (`own_opportunity`) | the same; the page shows no form |
| Closed, expired or removed, or on the hide list (`closed`, `expired`, `removed`) | the same, on the opportunity as the page read it, then again on a fresh read (`opportunityNow`) just before sealing |
| The poster no longer holds the business name, or it could not be checked (`name_not_held`, `name_unchecked`) | the same two reads |
| A response key this app cannot seal to (`response_key_not_supported`) | the same |
| A note over 2,000 bytes, or a response over one hello (`too_long`), words core does not take (`bad_note`) | `draftResponse`; the page counts the bytes as they are typed |
| The programs not in the table (`not_live`) | `respondLive` (opportunities, names and letters); the page shows "Respond opens when the programs are live" and no Send |
| The wallet cannot pay a private fee (`no_private_fee`) | `privateFeeOrRefuse`, asked before the fresh read and again on every Try again. There is never a public fallback |
| No such opportunity on chain (`no_opportunity`), the chain not readable (`opportunity_unchecked`) | `opportunityNow` |
| Responded before, or one on its way (`already_responded`) | inside the vault transaction: core's `responded` list, this collection's entries, and core's responded marker |
| Too many kept (`full`), the vault not readable (`damaged`) | the vault transaction |

The live page answers "unknown" for the private fee: this app cannot see the wallet's private
records before Shield is asked, and Shield refuses when there is none. The page says to move
credits into a private record first.

### Kept before Shield is asked

In one vault transaction, before the letters port is called: the responded marker (in core's
`opportunities.markers`, with a marker secret made the first time), the pair key the response
starts (in core's `keys.pairs`, under the conversation's id), and the entry in
`opportunity_responding`: the sealed bytes, the lookup id, the message, the title, this side of the
pair and its status. Try again sends the same sealed bytes, never a new seal, after reading the
opportunity again. A try that may have landed (Shield did not answer, or a page left it with
Shield) is looked for first among the account's own letter records: `hello` hands the signer the
same record, so one found with the entry's lookup id and sealed bytes is recorded as landed and
nothing is sent. One still on its way is not found yet, and a second send then pays a second fee. Give up takes away one surely not sent, with its marker and pair key, so the
business may respond again; one that may have landed is kept as given up, with its marker, and
this app never sends a second. A lock (`kalux-respond-<conversation>`) keeps two tabs from sending
or giving up the same response.

On landing, core's `opportunities.responded` gets the record (poster, opportunity, conversation,
when) and the words move to the collection's `landed` list. The conversation itself is not made
yet: core's conversations take only hellos and applications as their first message, so it waits
for responses received, the next slice, which can build it from the pair key and the words kept.

### What the chain does not stop

Responding once is this app's rule, kept in the vault. Another device without this vault, another
app or a second account can respond again; the letters program takes any letter. The response is
signed, so the poster holds a record proving which account sent it. Shield's proving service sees
which account sends it and to which poster.

## The sample

`components/opportunities/sample.tsx` is a fixture for screenshots and page tests: a sample
business with three opportunities, one failed post and one given up, every page labelled
"Sample". `components/opportunities/sample_responses.ts` adds the data of a board of other
businesses' opportunities and a business's responses, which `sample.tsx` (`SampleBoardRoute`)
puts on the pages. No route imports either. `opportunities_pages.test.tsx`
checks that, and that a built `app/out` holds none of their marks.
