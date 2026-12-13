# The directory and the card

Slices 10 and 12 in `docs/plan/PLAN.md`. The logic lives here; the pages are in
`app/src/components/directory/`, their words in `components/directory/copy.ts`.

| File | What it does |
|---|---|
| `directory.ts` | Reads the listings program's indexes a page at a time (12), newest first: the whole directory (`board_count`, `board_at`), one field of work (`field_count`, `field_at`) or one business (`business_count`, `business_at`). Decides what is shown: a removed listing never, a withdrawn one left out and counted, one whose business name is no longer held in its field (or could not be checked) hidden unless the person asks, then marked. The status decides before the words: a withdrawn or removed listing is left out whatever its body holds (chain's reader gives it an empty body when the stored one is malformed), so junk published and withdrawn adds no gaps. A listing that cannot be read, or a listed one whose words this app could not have written, is a gap at its place. |
| `listing_text.ts` | Packs a listing's words (core's `encodeListingBody`, deflated when that makes it shorter) into the program's body, and reads them back. |
| `publish.ts` | Publish, edit and withdraw. Each is refused before anything is signed when the words do not pass core's checks or do not fit, the business already has as many listings up as the program's cap (setting 0), the fee setting (1) is not 0, or the name is not held by this account or is not a business's. A publish is kept in the vault before Shield is asked; Try again (`retryPublish`), Give up (`giveUpPublish`) and what the page shows on opening (`loadPublishing`) work on that kept entry (below). |
| `publishing.ts` | The vault's `listing_sends` collection: the one listing on its way to the chain, its id, name, taking-clients and packed body, and how its last try ended. |
| `card.ts` | Issue a card once the account's name is registered, show or hide it, and what a profile shows: the name, the kind of account, and the block it was issued in. The page adds the block's date once its timestamp is read (`components/when/`); a date is never counted back from block heights at a fixed pace, which can name the wrong month. Nothing is counted. |
| `contact.ts` | "Contact" on a listing calls the messages slice's exported `startConversation` (`app/src/messages/service.ts`) and opens the conversation it returns. Nothing is sent until the person says hello there. |
| `writes.ts` | The one write path: the wallet package's `send`, which checks the program is in chain's table and its edition is the pinned one before Shield is asked. What its answer means for the page: a refusal by the write path (the edition does not match or cannot be read, Shield is busy with an earlier request, the request was stopped first, or the call could not be built) is a refusal before Shield, with its own words; a wallet error is an outcome that cannot be told, since Shield failed while asked. |
| `test_support.ts` | A fake Shield that applies each accepted call to the sample chain, for the round-trip tests. Tests only. |

Every write is refused before signing while the programs are not deployed: chain's table has no
entry for them, so the wallet stops at the table. The round-trip tests pin an edition with a
mocked deployments table, run through the wallet's real path and the fake Shield, and read the
result back from the sample chain (`components/directory/sample_directory.ts`).

The sample directory is imported only by `components/directory/sample_source.ts`, which the
browser tests copy over `source.ts` in a throwaway copy of the app. A test reads the exported
`app/out` and finds none of the sample's names or headlines.

## A listing on its way

`publish` names no last block it may land in, so a publish whose end is not known (Shield timed
out, the page stopped following it, Shield failed while asked, or the page went away) may land at
any later time. So a publish is kept before Shield is asked:

1. The checks above pass, then a new id is drawn and the call built.
2. In one vault transaction, the entry (`listing_sends`: id, poster, business name, taking clients,
   packed body) is written, marked **asking**. A new publish is refused there, before Shield is
   asked, while a kept entry may still land (`publish_pending`); one that surely never reached the
   network is replaced.
3. Shield is asked. In a block and accepted: the entry is dropped (the chain is the record). Any
   other end: the entry stays, **failed**, with how (declined, not allowed, refused before Shield,
   rejected, Shield failed, or uncertain); an uncertain end sets `mayHaveLanded`, never cleared, and
   becomes the entry's `lastTry` (when the end was recorded, and Shield's transaction id when it gave
   one). A later try that surely sent nothing or surely ended leaves `lastTry` as it was. If
   the vault cannot record the end (the account was locked while Shield asked), the entry stays
   **asking**.

What may still land: an entry **asking**, or one with `mayHaveLanded`.

- **Try again** reads `readListing(poster, id)` fresh first. Found: finished, nothing is signed.
  Not found, and it may still land: `lastTry` (and an entry left asking, from when it was marked)
  is looked up with the post slice's `tryState`. Its transaction id read accepted: finished, nothing
  is signed. Not in a block and less than `RESEND_WAIT_MS` (15 minutes) since it: refused
  (`still_pending`) before Shield is asked, as posts and opportunities do. Read rejected, or the
  wait is over: the publish checks run again (fee setting, the name, the cap), then the entry is
  marked asking (refused as `in_progress` if another tab changed it since it was read) and the
  same call goes again under the same id. If an earlier copy lands after the wait, the program refuses the
  other one (`the caller already used the id`); a refused copy's fee is still paid.
- **Give up** forgets an entry that surely never reached the network. One that may still land is
  read from the chain: there, it is finished (withdraw it from the list if it is not wanted); not
  there, Give up is refused (`may_still_land`) and the entry kept, since nothing can show it never
  will. Only a `valid_until` input on `publish` (as `kalux_jobs_v1` has) would let such an entry be
  shown never to land and be given up; `kalux_listings_v1` is not changed here. Whether `publish`
  should take `valid_until` (a Leo change before the one deployment) waits on Joshua (`docs/plan/PLAN.md`,
  Waiting on Joshua); until then Give up stays refused for it.
- **On opening**, "Your listings" reads the chain for a kept entry that may have landed and finishes
  it when the listing is there.
- Every publish, Try again and Give up holds one lock across tabs (`kalux-listing-publish`,
  `../locks/hold.ts`). The entry survives a lock and reopen, and is in the backup.
