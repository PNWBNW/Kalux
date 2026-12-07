# Posting an opportunity

A business posts, edits and closes an opportunity on the business-to-business board
(`kalux_opportunities_v1`). It follows `app/src/post`, the job postings, step for step; what
differs is said below. The pages are in `components/opportunities`, their words in
`components/opportunities/copy.ts`. The routes are `app/(app)/opportunities` (the home),
`opportunities/new`, `opportunities/edit` (`#id=`), `opportunities/close` (`#id=`) and
`opportunities/yours` ("Your opportunities", the business's own, read from the network 20 at a
time). The nav carries one entry, "Opportunities". Reading other businesses' opportunities and
responding to one are the next slice: no page here has a respond button.

| File | What |
|---|---|
| `service.ts` | `postOpportunity`, `editOpportunity`, `closeOpportunity`; sending again (`deliver`), giving up (`discard`), clearing a given-up post (`clearGivenUp`, decided by `changeFate`), finishing sends left open (`settle`); what the account may do now (`readStanding`, `postBlocked`); the body's size (`measureBody`); the response keys kept (`keyCount`, `keptOffer`) |
| `sending.ts` | The vault's `opportunity_sends` collection: one entry per change on its way, its stage, the key it carries and why it failed |
| `port.ts` | The one door to the chain: an opportunities call made into the wallet's write request, with a public fee |
| `form.ts` | The form's fields as typed, checked into an opportunity core accepts, and an opportunity turned back into the form for an edit |
| `test_support.ts` | A scripted chain and a fake Shield that runs the program's checks (too late, fee, owner, exists, cap, missing, status, expired), for the tests |
| `opportunities.test.ts` | Post, edit and close over a real vault in memory: the keys before the send, refusals that send nothing, failed and uncertain sends, keys kept across edits, lock and reopen |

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
before or after the close can still be opened once responding is built.

## The sample

`components/opportunities/sample.tsx` is a fixture for screenshots and page tests: a sample
business with three opportunities, one failed post and one given up, every page labelled
"Sample". No route imports it. `opportunities_pages.test.tsx` checks that, and that a built
`app/out` holds none of its marks.
