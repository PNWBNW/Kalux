# The directory and the card

Slices 10 and 12 in `PLAN.md`. The logic lives here; the pages are in
`app/src/components/directory/`, their words in `components/directory/copy.ts`.

| File | What it does |
|---|---|
| `directory.ts` | Reads the listings program's indexes a page at a time (12), newest first: the whole directory (`board_count`, `board_at`), one field of work (`field_count`, `field_at`) or one business (`business_count`, `business_at`). Decides what is shown: a removed listing never, a withdrawn one left out and counted, one whose business name is no longer held in its field (or could not be checked) hidden unless the person asks, then marked. The status decides before the words: a withdrawn or removed listing is left out whatever its body holds (chain's reader gives it an empty body when the stored one is malformed), so junk published and withdrawn adds no gaps. A listing that cannot be read, or a listed one whose words this app could not have written, is a gap at its place. |
| `listing_text.ts` | Packs a listing's words (core's `encodeListingBody`, deflated when that makes it shorter) into the program's body, and reads them back. |
| `publish.ts` | Publish, edit and withdraw. Each is refused before anything is signed when the words do not pass core's checks or do not fit, the business already has as many listings up as the program's cap (setting 0), the fee setting (1) is not 0, or the name is not held by this account or is not a business's. |
| `card.ts` | Issue a card once the account's name is registered, show or hide it, and what a profile shows: the name, the kind of account, and the block it was issued in. The page adds the block's date once its timestamp is read (`components/when/`); a date is never counted back from block heights at a fixed pace, which can name the wrong month. Nothing is counted. |
| `contact.ts` | "Contact" on a listing calls the messages slice's exported `startConversation` (`app/src/messages/service.ts`) and opens the conversation it returns. Nothing is sent until the person says hello there. |
| `writes.ts` | The one write path: the wallet package's `send`, which checks the program is in chain's table and its edition is the pinned one before Shield is asked. |
| `test_support.ts` | A fake Shield that applies each accepted call to the sample chain, for the round-trip tests. Tests only. |

Every write is refused before signing while the programs are not deployed: chain's table has no
entry for them, so the wallet stops at the table. The round-trip tests pin an edition with a
mocked deployments table, run through the wallet's real path and the fake Shield, and read the
result back from the sample chain (`components/directory/sample_directory.ts`).

The sample directory is imported only by `components/directory/sample_source.ts`, which the
browser tests copy over `source.ts` in a throwaway copy of the app. A test reads the exported
`app/out` and finds none of the sample's names or headlines.
