# @kalux/chain

The one place Kalux reads the Aleo network from, the program table for each network, and the
encodings between the app's bytes and Aleo's values.

Layer: above `crypto`, `vault` and `core`, below `wallet` (rule K-08). It imports `@kalux/crypto`
and `@kalux/core` only. It has no storage of its own: no localStorage, no sessionStorage, no IndexedDB. Its only way
to the network is the `fetch` the app gives the explorer client, and it reads public data only.
Everything public is exported from `src/index.ts`.

Nothing is deployed yet, so today every program is absent from the table on both networks, and
nothing in this package has read a Kalux program from the chain.

## What is here

| File | What it holds |
|---|---|
| `networks.ts` | Testnet and mainnet: explorer base, wallet network, network id; `pickNetwork` |
| `program_names.ts` | The program names and the `Deployment` type |
| `deployments.ts` | The one data file of what is deployed where (empty today) |
| `program_table.ts` | The table built from it, checked on load; `isDeployed`, `programEntry`, `deployedProgramId`; `CREDITS_PROGRAM_ID`; `ADMIN_ACCOUNT`, the address every program's `@admin` names (a test holds it to each annotation and to `programs/run_tests.py`) |
| `function_table.ts` | The function table: each program's functions, each input's shape, the admin flag, the programs each touches |
| `explorer.ts` | The explorer client: `createExplorer` and its reads |
| `explorer_paths.ts` | Building explorer addresses, refusing anything that is not a valid Aleo id or literal |
| `backoff.ts` | The wait between attempts, and reading Retry-After |
| `limiter.ts`, `read_cache.ts`, `clock.ts` | The concurrency limit, the cache, and the injected clock (internal, except `Clock`) |
| `edition_check.ts` | `checkEditions`: the pinned-edition check before a write (K-09) |
| `sha256.ts` | SHA-256 through WebCrypto, as hex |
| `paged_list.ts` | `readPage` and `mappingListSource`: a public list in mappings, a page at a time |
| `literal.ts`, `value.ts`, `value_read.ts` | Aleo plaintext values: parse, format, read typed pieces |
| `address.ts`, `bech32m.ts`, `field.ts`, `curve.ts` | Addresses and transaction ids; the field's numbers; the curve an address lies on |
| `name.ts`, `packing.ts`, `public_key.ts`, `lookup_id.ts` | The shared encodings |
| `result.ts` | `Result` (the same shape as `@kalux/crypto`'s) and `ChainError` |
| `programs/` | The program bindings: input builders and readers for each program (The program bindings, below) |

`test_support.ts` holds the tests' virtual clock, scripted fetch and seeded random source, and
reads the programs' Leo source for the binding tests. Nothing
shipped imports it and `index.ts` does not export it.

## Failure

Anything that comes from outside (an explorer answer, a field read from a mapping, a name someone
typed) is answered with a `Result`: `{ ok: true, value }` or `{ ok: false, reason }`. The explorer
client's promises never reject. `ChainError` is thrown only for a mistake in the app's own code or
build settings: a program table filled in half way, an unknown network setting, a network object
that is not one of `NETWORKS`, a nonsensical client option (a count that is not a whole number of
at least 1, a time that is not positive).

## Networks

| | `explorerBase` | `walletNetwork` | `networkId` |
|---|---|---|---|
| `testnet` | `https://api.explorer.provable.com/v2/testnet` | `testnet` | 1 |
| `mainnet` | `https://api.explorer.provable.com/v2/mainnet` | `mainnet` | 0 |

`pickNetwork(setting)` reads a build-time setting: unset or empty gives testnet, `"testnet"` or
`"mainnet"` gives that network, anything else throws rather than quietly reading the wrong network.
`EXPLORER_ORIGINS` is the list of origins the app's content security policy must allow. No address
is written anywhere else in the package (a test holds that).

## The program table

Ten programs, all written and tested, none deployed: `kalux_names_v1`, `kalux_letters_v1`,
`kalux_jobs_v1`, `kalux_listings_v1`, `kalux_requests_v1`, `kalux_cards_v1`, `kalux_reviews_v1`,
`kalux_credentials_v1`, `kalux_marks_v1` and `kalux_opportunities_v1`. On each network each is
either absent, or present with its program id (`<name>.aleo`), its pinned edition and the SHA-256
of its text. Today all ten are absent on both networks.

| Export | For |
|---|---|
| `isDeployed(network, name)` | False for every program on both networks today |
| `programEntry(network, name)`, `programTable(network)` | The entry, or the whole frozen table |
| `deployedProgramId(network, name)` | The id to call, or null |
| `buildProgramTable(network, deployments)` | Builds and checks a table (used on load, and by the tests) |
| `PROGRAM_NAMES`, `ProgramName`, `isProgramName` | The names |

To record a deployment, add one line under its network in `src/deployments.ts`:

```ts
kalux_names_v1: { edition: 0, sha256: "<64 lowercase hex characters>" },
```

`edition` is what `/program/<id>/latest_edition` returns, and `sha256` is the SHA-256 of the UTF-8
text `/program/<id>` returns (the JSON string, decoded). Both are required: the type refuses a line
with one missing, and the table is checked again when the module loads (a whole-number edition from
0 to 65535, exactly 64 lowercase hex characters, a known program name); a bad line throws at once.

Program ids appear in shipped code only in `program_names.ts`, `deployments.ts`,
`program_table.ts` and `function_table.ts` (rule K-09; a test holds it). The bindings name their
program through `NAMES_PROGRAM`, `LETTERS_PROGRAM` and `JOBS_PROGRAM` in `program_names.ts`.
The reviews and credentials bindings name theirs through `REVIEWS_PROGRAM` and
`CREDENTIALS_PROGRAM`.

`CREDITS_PROGRAM_ID` (`credits.aleo`) is Aleo's own program, which pays every fee. It is not one of
this app's programs and is not in the table; the wallet asks Shield to allow it at connect, beside
the table's programs. It is written out in `program_table.ts` only.

## The function table

`function_table.ts` lists every function of this app's programs that a write may call: each
input's name and shape (a literal type, an array of a fixed length, or a struct's members in
order), whether the inputs are public or private, whether only the program's admin may run it, and
which other programs it reads or calls, so the wallet checks their editions too. A program with
no functions listed cannot be written to; all ten have theirs. The wallet checks every write
against this table, and each binding's builders take their function names from it
(`NAMES_FUNCTIONS`, `LETTERS_FUNCTIONS`, `JOBS_FUNCTIONS`, `LISTINGS_FUNCTIONS`,
`REQUESTS_FUNCTIONS`, `CARDS_FUNCTIONS`, `REVIEWS_FUNCTIONS`, `CREDENTIALS_FUNCTIONS`,
`MARKS_FUNCTIONS` and `OPPORTUNITIES_FUNCTIONS` are its entries for the ten programs).

Six functions of the reviews program spend a record, and they are the only ones in the table
that do: `extend` takes an `OfferCopy`, `accept` a `JobOffer`, `accept_extended` a `JobOffer` and
an `Extension` (a slip), `review` a `ReviewTicket`, `revise` and `withdraw` an `Authored`. Each
such input is a `RecordShape` (`OFFER_COPY_RECORD`, `JOB_OFFER_RECORD`, `EXTENSION_RECORD`,
`REVIEW_TICKET_RECORD`, `AUTHORED_RECORD`): the record's name, its program, and its members after
`owner` in order. The records come first among a function's inputs, two at most, and each is
private whatever the function's visibility. The wallet sends one record a call today and refuses a
function listed with two (`more_than_one_record`), so `accept_extended` cannot be sent until slice
H6 of `docs/architecture/HANDOFF.md`. The
builder puts the record among the inputs as the wallet's record reader listed it (`programName`,
`recordName`, `recordPlaintext`), so the wallet can check it again and send only its plaintext.

| Export | For |
|---|---|
| `FUNCTIONS`, `FunctionSpec`, `InputShape`, `FunctionName` | The table and its types |
| `functionSpec(program, name)` | One function's spec, or null (inherited names such as `toString` included) |
| `functionNames(program)` | A program's function names, in order |
| `leoType(shape)`, `inputSpecs(spec)` | A shape as the program writes its type; a function's inputs as name, type and visibility |

`function_table.test.ts` reads each `main.leo` and fails unless every entry function is in the
table with the same inputs, visibility, admin flag (the function checks the program's owner) and
touched programs, and no other. A function name is written as text in shipped code only in
`function_table.ts`, or as the name one of the bindings (`names.ts`, `letters.ts`,
`jobs.ts`, `listings.ts`, `requests.ts`, `cards.ts`) hands its own call helper, which each declares once with the table's function type, so
TypeScript checks the name against the table (a test holds both).
`reviews.ts`, `credentials.ts`, `marks.ts` and `opportunities.ts` do the same, and the boundary
test lists them beside the others.

These scans cover this package. The app is scanned from the wallet's boundary test, beside the one
write path: no shipped app file writes out a program id, a `.aleo` id or a function name given to
a call as its `function`. `scripts/check_boundaries.py` holds rule K-09 too, over `app/` and every
package, reading the names from chain's tables each run.

## The explorer client

```ts
const explorer = createExplorer({ network, fetch: globalThis.fetch.bind(globalThis) });
const count = await explorer.mapping(programId, "item_count", "0u8");
if (count.ok && count.value.present) use(count.value.value);
```

Reads, each answering a `ReadResult<T>`:

| Read | Path | Answer |
|---|---|---|
| `mapping(programId, mapping, key)` | `program/<id>/mapping/<mapping>/<key>` | `{ present: false }`, or `{ present: true, text, value }` with the value parsed |
| `programText(programId)` | `program/<id>` | `{ present: false }`, or `{ present: true, text }` |
| `programEdition(programId)` | `program/<id>/latest_edition` | `{ present: false }`, or `{ present: true, edition }` |
| `latestHeight()` | `block/height/latest` | a number |
| `transactionStatus(id)` | `transaction/confirmed/<id>` | `{ present: false }` until it is in a block (and for an aborted or unknown one), then `{ present: true, status: "accepted" or "rejected", type: "execute", "deploy" or "fee" }` |
| `blockTime(height)` | `block/<height>` | `{ present: false }` for a height the network has not reached, or `{ present: true, height, timestamp }`: the block header's `timestamp`, whole seconds since 1970 UTC |

The explorer has no smaller answer for a block's time than the whole block (`block/<h>/header`
and `block/<h>/timestamp` are 404), so `blockTime` reads the block, 140 to 230 KB on 2026-12-04,
keeps only `header.metadata.timestamp` and lets the rest go. It takes the answer only when
`header.metadata.network` is the client's network id and `header.metadata.height` is the height
asked for, and the timestamp is a whole number of seconds from the network's first block
(`Network.genesisTimestamp`: 1715776496 on testnet, 2024-05-15, and 1725462000 on mainnet,
2024-09-04, each read from `block/0` on 2026-12-04) to 2100-01-01 (`MAX_BLOCK_TIMESTAMP`);
anything else is `bad_body`. A time inside those bounds can still be later than now; this package
has no clock to judge that by, so the caller must: the app keeps a block time only when it is at
most 10 minutes past the device's clock, and otherwise stays on its estimate from heights. The height must be a
whole number from 0 to `MAX_HEIGHT` (a u32), or the read is `bad_request` with `bad_height` and
nothing is sent.

Each read takes `{ signal, fresh }`. `clearCache()` forgets every answer.

What happens to every request, in order:

1. **The address.** It is built only from a program id (`^[a-z][a-z0-9_]{0,30}\.aleo$`), an
   identifier (`^[A-Za-z][A-Za-z0-9_]{0,30}$`), a canonical literal (the same strict parser as
   below), a struct key or a checksummed transaction id. Anything else is refused before any
   request, as `bad_request` with the piece that was wrong. None of the first three can carry a
   slash, a percent sign, a question mark or a space, so nothing a caller passes can add a path
   segment or a query. A struct key (a posting's key, `{poster: aleo1...,id: 1field}`) is accepted
   only in exactly the form `structKey` writes (members of literals, `name: literal`, joined by a
   comma alone), and only then percent-encoded here. Only a public mapping's key ever goes into an
   address.
2. **The cache.** An answer still within its lifetime is returned at once, without a request.
   Absent answers are cached too; failures never are. Lifetimes by kind:

   | Kind | Lifetime |
   |---|---|
   | block height | 1 s |
   | transaction status | 3 s |
   | mapping value | 5 s |
   | program edition | 30 s |
   | program text | 10 min |
   | block time | 1 hour (an absent block is not kept) |

   Each can be changed (`cacheMs`), and 0 turns caching off for that kind. The cache holds at most
   500 answers (`maxCacheEntries`); when full the oldest goes first. It lives in memory for as long
   as the client does, and holds public chain data only.
3. **Sharing.** A request for the same address already in flight is joined: ten callers asking for
   one value make one request. A caller that aborts gets `aborted` at once and leaves the others
   waiting; the request itself is stopped only when every caller waiting on it has aborted.
4. **`fresh: true`** skips steps 2 and 3: it always makes its own request. Its answer still
   refreshes the cache. The edition check reads this way. Answers reach the cache in the order
   their requests started: an older request that lands after a newer one has written leaves the
   newer answer in place.
5. **The concurrency limit.** At most 6 requests are in flight at once across the client
   (`maxConcurrent`); the rest wait in order. A caller that aborts while waiting never sends. The
   place is held for the request only, not during the wait between attempts. Block reads
   (`blockTime`) have 2 places of their own (`maxBlockConcurrent`) and never take one of the 6:
   a block is 140 to 230 KB and only a page's dates need it, so a page's block reads on a slow
   link never hold up the reads it works from.
6. **The request.** A plain `GET` with `Accept: application/json`, no body, no credentials, no
   referrer, `cache: "no-store"` and redirects refused. Each attempt has a timeout of 10 s
   (`timeoutMs`), which also covers reading the body.
7. **Retries.** A network error (the fetch rejects, or the body cannot be read), a 429 or a 5xx is
   tried again, up to 4 attempts in all (`maxAttempts`). Before retry n (0 for the first) the
   ceiling is `min(8000, 500 * 2^n)` ms (`maxDelayMs`, `baseDelayMs`) and the wait is half the
   ceiling plus a random share of the other half: 250 to 500 ms, then 500 to 1000, then 1000 to
   2000. A `Retry-After` header (seconds or an HTTP date) raises the wait to what it asks. If it
   asks for more than 30 s (`maxRetryAfterMs`), the read ends at once with `rate_limited` and
   `retryAfterMs`, whether the answer was a 429 or a 5xx (`status` says which), so the screen can
   say when to try again. A timeout is not tried again (an overloaded explorer is not helped by
   more requests), nor is a 400, 401, 403 or any other 4xx. With the defaults and no Retry-After,
   a read ends within about 44 s (4 attempts of up to 10 s each, and waits of up to 0.5, 1 and
   2 s); each Retry-After can add up to 30 s, and time spent waiting for a place under the
   concurrency limit, or for the client's hold below, comes on top.
8. **Holding back as a whole client.** Retries are not only counted per read:
   - A 429, or any answer with a `Retry-After`, sets a time before which no read of the client
     sends anything: now plus the longer of the Retry-After and the read's backoff. Every other
     read waits for it before its next request. When what is left of that wait is over 30 s, a
     read ends at once with `rate_limited` and `retryAfterMs`, without sending.
   - After 8 failed attempts in a row across every read (`breakerThreshold`; a network error, a
     timeout or a 5xx; a 429 is left to the hold above), the client pauses for 10 s
     (`breakerCooldownMs`). A read that would send in that time, a first attempt or a retry, ends
     at once with `unavailable` and `retryAfterMs` set to what is left of the pause. Once the pause
     is over, requests go out again; one more failure starts the next pause, and any answer
     (a value, absent, a 4xx, a body of the wrong shape) ends the run of failures. Block reads
     are left out of this count both ways: twelve block reads that time out do not pause the
     client, and a block that answers does not end a run of the other reads' failures. A block
     read still waits out a pause and a hold like every other read.
   
   So an outage costs a handful of requests, not every retry of every read: a page of 100 entries
   against an explorer answering 503 made 13 requests in the test and ended after 375 ms of
   virtual time, nearly every entry an `unavailable` gap (the test allows at most 15 requests and
   2 s). Before this, the same page made 401 requests over about 18 s.
9. **The answer.** A 200 whose JSON is `null` is absent. A 404 is absent for a program, its
   edition and a transaction, where the explorer answers 404 when it has none. For a mapping value
   and the block height a 404 is `http_error`: the explorer answers an unset key, a missing
   mapping and a missing program with `200 null`, so a 404 on a mapping read means something
   else (a moved route, an error page from a proxy, a wrong base) and must never read as "not
   there". A block the network has not reached is a `404` with `"Block not found"`, so for a block
   a 404 is absent; the app then shows its estimate, never a time. A 200 of any other shape than the read expects is `bad_body`: a mapping value must be
   a string that parses as an Aleo value, an edition a whole number from 0 to 65535, a height a
   whole number, program text a string starting with `import` or `program`, a transaction an
   object with `status` and `type` as above. A body must be UTF-8 of at most 4 MiB
   (`MAX_BODY_BYTES`): a declared `Content-Length` over that is refused before reading, and a body
   with no length is read in chunks and cancelled once it passes the limit, so it never costs more
   memory than that. Either is `bad_body`.
10. **Abort.** The caller's `signal` is passed through to the fetch and to every wait. An abort
   ends the read with `aborted`, at any step.

Every failure carries `reason`, `attempts`, and where there was one, the HTTP `status` and
`retryAfterMs`:

| Reason | Meaning |
|---|---|
| `bad_request` | The address could not be built; nothing was sent (`path` says why) |
| `aborted` | The caller's signal aborted |
| `timeout` | No answer within the timeout |
| `network` | The request could not be made, after every attempt |
| `rate_limited` | 429 after every attempt, or the explorer asked for a wait beyond the cap (this read's answer, or the client's hold) |
| `server_error` | 5xx after every attempt |
| `unavailable` | The client is pausing after failures in a row; nothing was sent (`retryAfterMs` is what is left) |
| `http_error` | Another status the read cannot use |
| `bad_body` | An answer of the wrong shape |
| `unexpected` | A fault inside the client, reported instead of thrown |

The jitter's randomness (`random`) and the clock (`clock`: `now` and `sleep`) are injected, so the
tests run on virtual time and repeat exactly.

### What the live explorer returned (2026-12-03 and 04)

A handful of read-only requests by hand, against testnet and mainnet, to confirm the shapes above.
The tests never touch the network.

| Request | Answer |
|---|---|
| `GET /v2/testnet/block/height/latest` | `200`, the JSON number `22182454` |
| `GET /v2/mainnet/block/height/latest` | `200`, the JSON number `24442916` |
| `GET .../program/<id>/latest_edition` (a deployed testnet program) | `200`, the JSON number `0` |
| `GET .../program/credits.aleo/latest_edition` (mainnet) | `200`, `0` |
| `GET .../program/<id>/latest_edition` (no such program) | `404`, a JSON object with `"message": "Program not found"` |
| `GET .../program/<id>` | `200`, the program's text as one JSON string; the SHA-256 of that string's UTF-8 matched the hash its owner had recorded for it |
| `GET .../program/<id>/mapping/<m>/0u8` (a set key) | `200`, a JSON string such as `"1u32"`; a struct comes as one string with line breaks, `"{\n  open: true,\n  ...\n}"` |
| A key not set, a mapping that does not exist, or a program that does not exist | `200`, JSON `null` (not a 404) |
| A key that is not a literal of a known type (`0u9`) | `404` |
| `GET .../transaction/confirmed/<id>` | `200`, an object with `type` (`"deploy"`), `index`, `status` (`"accepted"`), `finalize` and `transaction` |
| `GET .../transaction/<id>` for an id that does not exist | `404`, `"Transaction ... not found"` |
| `GET /v2/testnet/block/1000000` (2026-12-04) | `200`, an object of 85,782 bytes: `block_hash`, `previous_hash`, `header` (`previous_state_root`, the roots, and `metadata` with `network: 1`, `round`, `height: 1000000`, `timestamp: 1726043046` and others), `authority`, `ratifications`, `solutions`, `aborted_solution_ids`, `transactions`, `aborted_transaction_ids` |
| `GET /v2/mainnet/block/1000000` | `200`, the same shape with `network: 0` |
| `GET .../block/<h>` near the tip | `200`, 138 to 227 KB. 28,800 blocks took 70,423 s on testnet (2.45 s a block) and 60,540 s on mainnet (2.10 s) |
| `GET .../block/99999999` (above the tip) | `404`, `"message": "Block not found"` |
| `GET .../block/abc` | `400`, `"Invalid block height or hash"` |
| `GET .../block/<h>/header`, `.../block/<h>/timestamp` | `404`, `"Cannot GET ..."`: no such route |

Every answer carried `access-control-allow-origin: *`; mapping reads also carried
`cache-control: no-store`. No answer carried a rate-limit header or a `Retry-After`, and none of
these requests was refused. The explorer's actual rate limits are not documented anywhere this
project has found; the retry and concurrency settings are guesses to be tuned once real traffic
shows them.

## The edition check

`checkEditions(explorer, programs, { signal })` runs before every signature (rule K-09; the wallet
package calls it). For each distinct program in the list it reads, fresh and in parallel, the
program's latest edition and its text, hashes the text with SHA-256 (WebCrypto), and compares both
with the table for the explorer's network.

It answers `{ ok: true, value: programs }` only when every program matches. Otherwise
`{ ok: false, reason: "refused", problems }`, one problem per program that failed, each one of:

| Problem | When |
|---|---|
| `not_deployed` | The table lists the program as absent on this network (nothing is asked) |
| `absent_on_chain` | The explorer does not have the program |
| `wrong_edition` | Another edition than pinned (`expected`, `found`) |
| `wrong_text` | The pinned edition, but a text with another hash (`expected`, `found`) |
| `read_failed` | A read failed after its retries (`failure` holds the read's failure) |

An empty list answers `nothing_to_check`, and a name not in the table `unknown_program`. It never
throws.

What it protects against, and what not: it trusts the one explorer it reads. An honest explorer's
report of an upgrade refuses the write. A misreport can make the app refuse. A dishonest explorer
could also report the pinned edition and text while the chain holds another, and this check would
not see it: there is no second source yet. Nor can it see an upgrade in the seconds between the
check and the network taking the transaction.

## Paged lists in mappings

The shape the job board will have: a count, an index-to-id mapping (`at[i]` for i from 0 to
count - 1), and an item per id.

`mappingListSource(explorer, spec)` describes the three mappings (`countMapping`, `countKey`,
`countType`, `indexMapping`, `indexType`, `itemMapping`) and two parsers (`parseId`, `parseItem`).
`readPage(source, { size, before, concurrency, signal })` then reads one page:

- newest first: from index `before - 1` (default: the newest) down, `size` entries (1 to 100);
- at most `concurrency` entries at once (1 to 16, default 4), and the client's limit on top;
- answers `{ total, entries, next }`, where `next` is the index to pass as `before` for the next
  page, or null when this page reached index 0;
- an entry is `{ kind: "item", index, id, item }` or `{ kind: "gap", index, reason }`, the reason
  one of `missing_id`, `bad_id`, `missing_item`, `bad_item` (a parser that returned null or threw)
  or `read_failed` (with the read's failure). One bad entry never blanks the page;
- only a failure to read the count fails the page as a whole, and the caller's abort: a page
  aborted part way answers `aborted`, never a page of gaps. A count never set is an empty list.

`ListSource` is the interface `readPage` uses, for lists of any other shape.

## Aleo values

`parseLiteral` and `formatLiteral` handle `field`, `group`, `scalar`, `u8` to `u128`, `i8` to
`i128`, `bool` and `address`. Every number is a bigint. The text must be canonical: decimal digits,
no leading zero, no underscore, no plus sign, a minus sign only on a signed integer and never on
zero, and the value within its type's range (`field` and `group` below the field modulus, `scalar`
below the scalar modulus). So one value has exactly one text, and the two functions are exact
inverses. `numberLiteral(type, n)` builds an input such as `12u32`.

An address is accepted when it is `aleo1` and 58 lowercase bech32m characters (BIP-350, written
here without a dependency) with a valid checksum, zero padding bits, and 32 bytes that read
little-endian as a number x below the field modulus that is the x coordinate of a point in the
curve's prime-order subgroup (`curve.ts`). That is the test snarkVM's own address parser applies
(`Group::from_x_coordinate`, through `subgroup_point_from_x_coordinate`): recover y from
`y^2 = (a x^2 - 1) / (d x^2 - 1)` with a = -1 and d = 3021, take the smaller root, and accept when
the quartic character `(((x - i)(1 + y))^2 (1 - d x^2))^((p - 1) / 4)` is 1 or -1, where i is a
square root of -1. It costs a few modular exponentiations on bigints: about half a millisecond for
a whole check in Node on the build machine. Checked against snarkVM itself: its WebAssembly build
(`Address.from_string` in the Provable SDK 0.13.0, run once by hand, not a dependency) and
`isAddress` agreed on all 406 x values tried (0, 1, 2, i, p - 1, the generator and 400 random ones;
84 accepted), and on x = 0 to 39; the tests keep the 0 to 39 verdicts and the generator. Passing says
nothing about whether anyone holds the key to the address. `isTransactionId` checks `at1...` ids for
checksum, padding and range; a transaction id is a field, not a point, so there is no curve test.

`parseValue` reads arrays and structs too, with line breaks anywhere, and the visibility suffix on
each literal of a record's plaintext (`100u64.private`, `.public`, `.constant`). It refuses empty
arrays and structs, a trailing comma, a repeated member, anything after the value, nesting deeper
than 32, arrays over 2048 elements, structs over 32 members, and text over 1 MiB. `formatValue`
writes the one-line form (`{ a: 1u8, b: [true, false] }`) the wallet takes;
`parseValue(formatValue(v))` gives `v` back.

`member`, `numberOf`, `smallIntegerOf`, `boolOf`, `addressOf` and `numbersOf` read typed pieces out
of a value, each as a `Result` (`wrong_shape` when the type differs: `12u32` read as `u64` fails).

### Where the numbers come from

Read from snarkVM's source at commit `7ce7575c316792d605c6c7baf6fc2647b0f4eef2` (ProvableHQ/snarkVM,
2026-12-03):

| Constant | File | Value |
|---|---|---|
| `FIELD_MODULUS` (Aleo `field`, the base field of the Edwards curve) | `curves/src/bls12_377/fr.rs`, `MODULUS` (253 bits); `curves/src/edwards_bls12/fq.rs` re-exports it as the Edwards base field | `8444461749428370424248824938781546531375899335154063827935233455917409239041` |
| `SCALAR_MODULUS` (Aleo `scalar`, the subgroup's order r) | `curves/src/edwards_bls12/fr.rs`, `MODULUS` (251 bits) | `2111115437357092606062206234695386632838870926408408195193685246394721360383` |
| `EDWARDS_D`, a = -1, cofactor 4 | `curves/src/edwards_bls12/parameters.rs` (`EDWARDS_D`, `EDWARDS_A`, `COFACTOR`) | 3021, -1, 4 |
| `SQRT_MINUS_ONE` | `curves/src/edwards_bls12/parameters.rs` | `880904806456922042258150504921383618666682042621506879489` |
| The subgroup test | `curves/src/templates/twisted_edwards_extended/affine.rs` (`quartic_character`, `subgroup_point_from_x_coordinate`) | |

A test rebuilds both moduli from the 64-bit limbs written in those files, and checks that i squared
is -1.

## The encodings

These are shared with the Leo programs, which are written to the same rules.

### Packed bytes

A byte string is cut into chunks of 31 bytes; each chunk is one field, its bytes read as a
little-endian unsigned integer (the first byte least significant); the last chunk may be shorter.
The true length in bytes travels beside the array as a u16, so at most 65535 bytes. A Leo array
has a fixed size, so the fields after the last chunk are `0field`. 31 bytes are 248 bits, always
below the field modulus.

`packBytes(bytes, fieldCount)` and `unpackBytes(fields, length)`; `packBytes` refuses a
`fieldCount` over `MAX_PACKED_FIELDS` (2115, enough for 65535 bytes) as `bad_size`. `fieldsFor(n)`
is the number of fields n bytes take: 1 to 31 bytes take 1, 32 to 62 take 2, 63 take 3 (0 bytes take none, though an
array always has at least one field).

Example: the bytes `01 02 03` in an array of 2 fields are
`[0x030201, 0] = [197121field, 0field]` with length `3u16`.

Decoding refuses anything encoding could not have made: a length the array cannot hold, a field of
2^248 or more, a last chunk with bits beyond the length (`bytes_past_length`), a non-zero field
after the last chunk (`nonzero_padding`). So for a given array size, two different byte strings can
never give the same fields and length, and every accepted pair comes from exactly one byte string.
Trailing zero bytes survive, because the length travels.

### A name

Lowercase ASCII: `a` to `z`, `0` to `9` and the hyphen; 3 to 31 characters; it starts and ends with
a letter or digit; no two hyphens in a row. On chain a name is one field: its ASCII bytes read as a
little-endian unsigned integer.

Example: `abc` is `0x61 + 0x62 * 256 + 0x63 * 65536 = 6513249field`. `kalux` is
`0x78756c616b = 517366112619field`. `a-1` is `3222881field`.

`nameToField(name)` refuses anything that is not a valid name, with the reason (`too_short`,
`too_long`, `bad_character`, `bad_hyphen`, `not_a_name`); it never changes case or trims.
`fieldToName(field)` gives the name back only when the field decodes to a valid name; no character
is a zero byte, so a field holds at most one name, and decoding is the exact inverse of encoding. A
field that does not decode to a valid name must never be shown or found by search: the app runs
every name it reads through `fieldToName`.

### A P-256 public key

33 bytes (compressed), packed as two fields by the rule above: bytes 0 to 30, then bytes 31 and 32.
There is no length beside them: the size never changes. `publicKeyToFields` and `fieldsToPublicKey`
both refuse bytes that are not a point on the curve (`@kalux/crypto`'s `parsePublicKey`). Example:
for a key `k`, the second field is `k[31] + k[32] * 256`.

### A lookup id

32 bytes from `@kalux/crypto` (`lookupId`). It travels as two fields by the rule above (bytes 0 to
30, then byte 31), or as two u128 values (bytes 0 to 15, then 16 to 31, each little-endian). Which
one a program takes is written in `programs/README.md`; both are here.

Example: the id whose bytes are `00 01 02 ... 1f` is, as fields,
`[53206320320083115796502214552783413060461247639578808291150702859268522240field, 31field]`,
and as u128 values
`[20011376718272490338853433276725592320u128, 41362427191743139026751447860679676176u128]`.

## The program bindings

`src/programs/`: everything the app needs to build the inputs of every function of the ten
programs and to read their public state and records, written from `programs/README.md`
and checked against each program's Leo source (for names, letters and jobs `contract.test.ts`
reads `main.leo` and compares every function's inputs, every mapping's types, every struct's and record's members with their
types in order, the constants, and the codes the comments on `Facts` list against core's lists;
each of the other seven bindings has a test of its own that compares its functions, mappings and
structs with its program's source).
The decoders and key builders take their types from the same tables the test compares
(`POSTING_STRUCT`, `FACTS_STRUCT`, `BODY_STRUCT`, `POSTING_KEY_STRUCT`, `BUSINESS_SLOT_STRUCT`,
`NAME_INFO_STRUCT`, `RELEASE_STRUCT`, `LETTER_RECORD`, `PAGE_RECORD`, and the mapping tables), so a
type changed in the Leo fails the test instead of turning every value into a `wrong_type`.

| File | What it holds |
|---|---|
| `binding.ts` | What the bindings share: `Call`, `MappingSpec`, `ChainContext`, the readers' answer |
| `name_key.ts` | The one place a name becomes a program's value or its key (a hash; never read back) |
| `names.ts` | The names program |
| `letters.ts` | The letters program, its records, and joining pages |
| `posting_body.ts` | A posting's body packed into the jobs program's `Body`, and read back |
| `jobs.ts` | The jobs program |
| `packed_struct.ts` | A `{ length: u16, words: [field; N] }` struct of opaque bytes: built within its bounds, read back strictly |
| `listings.ts` | The listings program |
| `requests.ts` | The requests program, and a request's id from its secret |
| `cards.ts` | The cards program |
| `reviews.ts` | The reviews program: offers, extensions, acceptances and their hand-off records, tickets, reviews, replies, a business's reviews a page at a time, and the partner list |
| `credentials.ts` | The credentials program: issue, revoke, and one credential's public entry |
| `marks.ts` | The marks program, the codec of a mark's domain, and `markStanding`, the rule for whether a mark shows |
| `opportunities.ts` | The opportunities program: the facts codec, the board, a field merged with field 0, a business's own |

The reviews and credentials bindings are checked in their own tests, not in `contract.test.ts`:
`reviews.test.ts` and `credentials.test.ts` read each `main.leo` and compare the functions with
their inputs, the mappings, the structs, the records and the constants; `readme_contract.test.ts`
compares the same tables with the two programs' sections of `programs/README.md`.

### Builders and readers, in general

A **builder** takes app values and answers `{ ok: true, value: call }` with
`call = { program, function, inputs }`: the program by name (the wallet turns it into an id
through the program table and runs the edition check), the function, and the inputs as Aleo
literals in order, structs and arrays in `formatValue`'s one-line form. It refuses, as
`{ ok: false, reason }`, everything the program refuses before its on-chain code runs. What the
program refuses only on chain (a name taken, a cap full) a builder cannot know; each builder's
comment lists those.

A **reader** takes a `ChainContext` (`{ explorer, table? }`; the table defaults to the
explorer's network's) and answers, never throwing:

| Answer | When |
|---|---|
| `{ ok: true, value }` | The value, decoded into typed data |
| `{ ok: true, value: null }` | The network does not hold the key (for a count or a flag, its default) |
| `{ ok: false, reason: "bad_input", problem }` | The key could not be built (a bad name or address); nothing is sent |
| `{ ok: false, reason: "not_deployed", program }` | The table lists the program as absent on this network (every program today) |
| `{ ok: false, reason: "bad_value", problem }` | The network holds something the program could not have written |
| a read failure | The explorer client's own (The explorer client) |

Every decoder is strict: a struct must have exactly the program's members in the program's
order, each literal exactly its type, and nothing the program's rules exclude.

### Names: keys, not a directory

`kalux_names_v1` keeps no name in public (`docs/plan/PLAN.md`, decision 12, settled 2026-12-04).
`register` and `claim_reserved` take the name as a private input (one field, A name above), check
it and compute its key in the circuit, and every mapping is keyed by the key:

```
key = the first 31 bytes of SHA3-256( utf8("KALUX::NAME_KEY::v1") || the name's 31 bytes ),
      read as a little-endian unsigned integer
```

where the name's 31 bytes are its characters followed by zero bytes. `name_key.ts` computes the
same key in the browser with `@kalux/crypto`'s `sha3_256` (from `@noble/hashes`, already a
dependency; no new one), and holds one function per use: `nameInput` (the literal a function
takes for the name itself: `register`, `claim_reserved`, and `post`'s business), `nameKey` (the
key as a number), `nameMappingKey` (the key as a literal: the key of `owner_of`, `info`,
`reserved`, `reserved_for`, `released`, and what `reserve`, `reserve_for`, `unreserve` and the
assert functions take) and `keyLiteral` (a key the caller already holds, refusing 0 and anything
not below 2^248). Every builder and reader goes through them, so the readers and builders keep
taking name strings; the key is computed here.

A key cannot be read back into a name, so nothing here reads a name out of the names program:
`readNameOf` answers the key, and there is no `nameFromValue`. Whoever shows a name keeps it: the
account its own (the app's vault), a conversation the name its hello carried, the board the name
a posting publishes (`decodePostingValue` reads it from the posting and checks it against the
posting's `business_key`). The vectors in `name_key.test.ts` (3, 5, 11, 17 and 31 characters,
digits and hyphens) are asserted by `kalux_names_v1`'s Leo tests too, and the test checks that
both programs carry the tag byte for byte.

What a key does not hide: the key is an unsalted hash, public beside its account, so anyone can
hash guessed names and compare keys (every name of up to 6 characters in under an hour on one CPU
core, up to 7 in about a day), and the explorer's operator sees the key being asked about. A short
or common name, a business name a posting publishes, and every name on the app's reserved list are
as good as public.

### kalux_names_v1

| Builder | Inputs | Refuses |
|---|---|---|
| `registerInputs(name, kind, fieldOfWork)` | `name: field` (private), `kind: u8`, `field_of_work: u8` | A bad name (`too_short`, `too_long`, `bad_character`, `bad_hyphen`), `bad_kind`, `bad_field_of_work`, `kind_and_field_do_not_fit` (a business with `none`, a person with anything else) |
| `releaseInputs()` | none | nothing |
| `openRegistrationInputs()` | none | nothing (the admin's; until it is sent, the program refuses every `register`) |
| `reserveInputs(name)`, `unreserveInputs(name)` | `key: field` | A bad name |
| `reserveManyInputs(names)` | `keys: [field; 16]`, the unused slots `0field` | `no_names`, `too_many_names` (over 16, `RESERVE_BATCH`), a bad name. On chain a key that cannot be reserved is skipped, so read `reserved` back afterwards |
| `reserveForInputs(name, account)` | `key: field`, `account: address` | A bad name, `bad_address` (including the zero address) |
| `claimReservedInputs(name, kind, fieldOfWork)` | as `register` | As `register` |
| `assertBusinessInputs(name, account)`, `assertPersonInputs(name, account)` | `key: field`, `account: address` | A bad name, `bad_address` |

`kind` and `fieldOfWork` are `@kalux/core`'s keys (`ACCOUNT_KINDS`, `FIELDS_OF_WORK`); their codes
are what the program stores. The admin's builders take names, since the app's reserved list is
names; `keyLiteral` serves a list published as keys.

| Reader | Mapping | Answer |
|---|---|---|
| `readOwnerOf(ctx, name)` | `owner_of` | The owner's address, or null |
| `readNameOf(ctx, account)` | `name_of` | The key of the account's name (a bigint), or null; a field that is 0 or not below 2^248 is `bad_value`. Compare it with `nameKey(name)` to ask whether the account holds a name you know |
| `readNameInfo(ctx, name)` | `info` | `{ kind, fieldOfWorkCode, fieldOfWork, registeredAt }`; `fieldOfWork` is null for a code from 1 to 255 this app's list does not have; a kind and field that do not fit are `bad_value` |
| `readAccountKind(ctx, account)` | `account_kind` | `"business"`, `"person"` or null |
| `readReserved(ctx, name)` | `reserved` | true, or false when unset; a stored `false` (the program removes the key instead) is `bad_value` |
| `readReservedFor(ctx, name)` | `reserved_for` | The one account that may register the name, or null |
| `readRegistrationOpen(ctx)` | `registration_open` (at `0u8`) | true once the admin has opened registration, or false when unset; a stored `false` is `bad_value` |
| `readRelease(ctx, name)` | `released` | `{ by, height, holdEndsAt }` (`height + 10,512,000`), or null. The key stays after the name is taken again, so read `owner_of` too. `holdIsOver(release, height)` is the program's own comparison |
| `readReservationState(explorer, key)` | `reserved`, then `reserved_for`, then `owner_of`, each only when the one before is unset | `"reserved"`, `"kept"`, `"held"` or `"free"`. Takes a key, not a name, and reads the program by its id whether or not this build's table lists it as deployed. For `scripts/deploy` only (the admin's checker), never for what the app shows. A key that is 0 or not below 2^248 is refused before any request; a stored value the program could not have written is `bad_value`; a failed read is that failure, never `"free"` |

Example, decoded: `info[347245478966234107304975183624799480131000846743421429385827536751456574004field]`
(the key of the name `abc`) answered as
`"{\n  kind: 1u8,\n  field_of_work: 4u8,\n  registered_at: 20614010u32\n}"` reads as
`{ kind: "business", fieldOfWorkCode: 4, fieldOfWork: "plumbing", registeredAt: 20614010 }`.

### kalux_letters_v1

No public state: nothing to read from the explorer. All inputs are private.

| Builder | Inputs | Refuses |
|---|---|---|
| `sendInputs(to, lookupId, sealed)` | `to: address`, `lookup: [field; 2]`, `length: u16`, `body: [field; 32]` | `bad_address`, `zero_address`, `bad_lookup_id` (not 32 bytes), `zero_lookup_id`, `empty`, `too_long` (over 992) |
| `sendPageInputs(to, lookupId, page, pages, bytes)` | `..., page: u8, pages: u8, length: u16, body: [field; 256]` | As `send`, and `bad_pages` (not 1 to 16), `page_out_of_range` (not 0 to pages - 1), `too_long` (over 7,936) |
| `sendManyInputs(recipients, signer, lookupId, sealed)` | `to: [address; 8]`, then as `send` | `no_recipients`, `too_many_recipients` (over 8), and as `send` for each recipient and the signer. The unused places are the signer's own address |
| `helloInputs(to, lookupId, bytes)` | `to: address`, `lookup: [field; 2]`, `length: u16`, `body: [field; 256]` | As `send`, and `too_long` over 7,936 (`HELLO_BYTES`) |

The program has no on-chain code, so these refusals are all of its refusals. `splitPages(sealed)`
cuts a message into pages of 7,936 bytes (refusing an empty one and one over 16 pages);
`messageCalls(to, lookupId, sealed)` gives one `send` when it fits 992 bytes, otherwise one
`send_page` per page.

`decodeLetterRecord(raw)` reads a record as the wallet returns it: its plaintext, or an object
with `recordName` (`Letter` or `Page`) and `recordPlaintext`. It answers
`{ kind: "letter", owner, lookupId, bytes }` or `{ kind: "page", owner, lookupId, page, pages, bytes }`,
and refuses a record whose fields lie: `wrong_members` (a member missing, extra or out of order),
`wrong_type` (a wrong type, or a data member marked public), `not_a_record` (no public `_nonce`),
`bad_length` (0 or over the capacity), `bytes_past_length`, `nonzero_padding`,
`field_out_of_range`, `bad_lookup_id`, `zero_lookup_id`, `bad_pages`, `page_out_of_range`.

A `Hello` record (`HELLO_RECORD`: `owner`, `from`, `lookup`, `length`, `body` of 256 fields) reads
as `{ kind: "signed_hello", owner, from, lookupId, bytes }`. Which record it is follows from its
members (a Page has `page`, a Hello has `from`), and a `recordName` that disagrees is refused.
`from` must be a private address; the program sets it to the transaction's signer and refuses
any caller but the signer (a program in the middle), so it says which account sent the hello. A record with both `page` and `from` is `wrong_members`.

`joinPages(pieces)` joins the pages of one message in any order. It refuses `no_pages`,
`not_a_page`, `different_owners`, `different_lookup_ids`, `bad_pages` (a count not 1 to 16),
`different_counts`, `page_out_of_range` (a page at or past the count), `bad_length` (an empty
page, or one over 7,936 bytes), `missing_page`, `conflicting_page` (the same page twice with
different bytes), `short_page` (a page before the last that is not full, which `splitPages`
never makes) and `fits_a_letter` (one page of 992 bytes or fewer, which `messageCalls` sends as a
letter). The same page twice with the same bytes counts once: a page sent again after a timeout
can land twice. Every piece is checked, so pieces made by hand are safe to pass.

**A retry resends the same sealed bytes.** Sealing again makes different bytes (each seal has its
own nonce), and nothing on chain can be taken back. Once pages of two seals of one message have
landed under one lookup id, the message can never be joined (`conflicting_page`). The app keeps
the sealed bytes until every page has landed, resends the same `messageCalls`, and never seals a
second message under a lookup id it has sent pages under. Pages of two seals that do not overlap
do join, into bytes that will not open: only opening the seal can tell.

### kalux_jobs_v1

A posting id is `@kalux/core`'s 31 bytes; on chain it is one field, those bytes read as a
little-endian number (**chosen here**, by the packed-bytes rule): `postingIdToField`,
`fieldToPostingId`. A posting's key is the struct key `{poster: aleo1...,id: 258field}`
(`postingKeyText`), and a key of the business index `{poster: aleo1...,index: 0u32}`
(`businessSlotText`).

The body: `preparePostingBody(bytes)` (async) takes `@kalux/core`'s `encodePostingBody` bytes,
packs them smaller and into 48 fields. The packed form, **chosen here**, is `@kalux/crypto`'s
`pack`, the one it uses before sealing a message, and this package has no copy of its own:
`0x00 ‖ body` as it is, or
`0x01 ‖ u32be(length) ‖ deflate-raw(body)` when that is shorter. It refuses `bad_body` (bytes core
does not decode as a body) and `body_too_long` (over 1,488 bytes once packed). The builders take
only a body it made, frozen, so the fields and the hiring key beside them always come from one
body. `readPostingBody(words, length)` goes back: unpacked strictly by crypto's `unpack`, the stated length at most
core's largest body (2,280 bytes) before anything is inflated, inflating stopped the moment it
passes it, the output exactly that length, the deflate stream ending at the last byte (Node
ignores bytes after it and browsers refuse them, so `unpack` checks it and reads the same
everywhere; no posting carries hidden bytes), then core's strict decoder. The packed form is not
unique: a body stored as it is when deflating would have been shorter still reads, since refusing
it would mean deflating on every read and trusting every platform's deflate to give the same
length.

**Pay codes.** Core's `PAY_TYPES` are the program's codes: 0 not shown, 1 an hour, 2 a day, 3 a
week, 4 a month, 5 a year, 6 for the whole job (the comment on `Facts.pay_type`). The builders send
core's code as it is and the readers hand the stored code to core. `contract.test.ts` compares
core's list with the program's comment, code for code and word for word, and checks the program's
rule for amounts, which core's `payProblems` follows. The currency code beside it (`currency`,
after `pay_type`) is core's `CURRENCIES`: 0 with pay not shown, 1 (US dollars in cents) with pay
shown, as the program's `facts_ok` holds it (core's `currencyFits`). The builders refuse any other
pairing (`bad_facts`), and a reader refuses a posting that holds one (`bad_pay`).

| Builder | Refuses |
|---|---|
| `postInputs(postingId, business, facts, body, hiringOffer, days, validUntil)` | `bad_posting_id`, `bad_name`, `bad_facts` (core's checks and the program's ranges), `location_required` (on site or hybrid with no location), `bad_body`, `body_too_long`, `bad_days` (not 1 to 30), `bad_valid_until` (not a u32) |
| `updateInputs(postingId, facts, body, days)` | As `post`, without the name |
| `closeInputs(postingId)` | `bad_posting_id` |
| `removeInputs(poster, postingId)` (admin) | `bad_address`; an id that is neither a posting id nor a field from 1 up |
| `setOpenCapInputs(cap)` (admin) | `bad_cap` (not 1 to 1,000) |
| `setPostingFeeInputs(fee)` (admin) | `bad_fee` (not a u64) |

**The hybrid hiring key** (2026-12-04). `postInputs(postingId, business, facts, body, hiringOffer,
days)` and `updateInputs(postingId, facts, body, hiringOffer, days)` take the whole hybrid offer
(crypto's `hybridOffer`: algorithm, P-256 key, ML-KEM encapsulation key). Its P-256 part must be
the key the body carries and goes in `hiring_key`; its algorithm and encapsulation key go in
`hiring_kem` (`HIRING_KEM_STRUCT`: `alg: u8`, `length: u16`, `words: [field; 51]`). An offer
crypto does not accept (ML-KEM-768, algorithm 1, is the only one today) is refused.
`decodeHiringKemValue` reads a `hiring_kems` value strictly (an algorithm the program accepts, its
exact length from `HIRING_KEM_BYTES`, 51 fields, nothing past the length), and `hiringOfferOf` puts
the two halves back together as one offer. With algorithm 1 (ML-KEM-768) the offer is checked by
crypto. The program also accepts algorithm 2 (ML-KEM-1024) at exactly 1,568 bytes, which crypto
holds back: such a value is read, checked for its length only (no modulus check), marked
`hiringAlg` 2, and never sealed to (`HIRING_ALGS_SEALABLE` is algorithm 1 alone), and the builders
still refuse to send one. Every posting reader reads `hiring_kems` beside `postings` and `bodies`;
a posting without it is `bad_value` (`hiring_kem_missing`), and a `ChainPosting` gains
`hiringOffer`, the whole offer an application is sealed to, and `hiringAlg`.

**The last block a post may land in** (2026-12-04). `postInputs` takes `validUntil`, the `u32`
`valid_until` input of the program's `post`: its finalize refuses the post in any block above it.
The app sets it from the height it reads before Shield is asked, so a post given up while it may
have landed can be shown never to have landed once the chain is past that block
(`app/src/post/README.md`).

On chain only, which no builder can know: a posting fee setting other than 0, a signer that does
not own the business name or whose name is not a business's, an id the signer already used, the
open-posting cap reached (`post`); no such posting, not open, expired, the name no longer the
signer's (`update`); not open (`close`); a call not the admin's own, no such posting, already
removed (`remove`).

| Reader | Answer |
|---|---|
| `readPosting(ctx, poster, id, { height? })` | One `ChainPosting`, or null |
| `readBoardPage(ctx, { size, before?, concurrency?, height? })` | A page of the board, newest first (`readPage`); a bad entry is a gap at its place; a count of the wrong type is `bad_count` |
| `readBusinessPostings(ctx, account, { size, ... })` | A page of one account's own postings, through `business_count` and `business_at` |
| `readBoardCount(ctx)`, `readOpenCount(ctx, account)` | A count, 0 when unset |
| `readJobSettings(ctx)` | `{ openCap, postingFee, postingAllowed }`; unset means 25 and 0; a cap outside 1 to 1,000 is `bad_value` |

A `ChainPosting` is `{ key, business, posting, postedAt, updatedAt, expiresAt, stored, status,
height, businessName }`: `posting` is core's `ReadPosting` (title, location, description, hiring
key and facts); `stored` is the program's status (`open`, `closed`, `removed`); `status` is core's
`postingStatus` at `height` (read from the chain when not given): removed, closed, then expired
from `expiresAt` on, else open. `postingStatusAt(stored, expiresAt, height, hidden)` works it out
again, for the app's own hide list.

`businessName` is `held` while `owner_of` at the business name's key (computed here from the name
the posting publishes) is the poster, `not_held` once it is not (the
name was released, and perhaps registered again by another account after the hold: the old
postings still carry it), and `unchecked` when the names program could not be read. The app shows
a posting only while it is `held`.

A posting is `bad_value` (a `bad_item` gap on a page) when: its members differ from the program's;
the business is not a valid name; its `business_key` is not that name's key
(`business_key_does_not_match`, which the program never writes); the poster is not the key's; the hiring key is not a point on
the curve or differs from the one in the body; the status is not 1 to 3; the heights are out of
order (`updated_at` before `posted_at`, `expires_at` less than a day after `posted_at`, or an open
posting whose `expires_at - updated_at` is not 1 to 30 whole days); the body is missing or does
not unpack and decode; the facts are not ones core reads; a location is missing for on-site or
hybrid work. "Not ones core reads" includes three postings the program accepts: a pay code core
has no type for (2, 3, 4, 6), stated pay with a lowest amount of 0 (the program asks only that
the highest is at least 1), and a field of work from 43 to 255 that is not in this app's list.
Each is a gap, never shown; an app with a longer list later would show what this one hides.
(`readNameInfo` differs on purpose: a name's unknown field reads as `fieldOfWork: null`, since the
name itself is still worth showing.) A key whose id this app could not have made (0, or 2^248 or more) is a `bad_id` gap.

#### Worked example: one posting's inputs

The posting id `0201` followed by 29 zero bytes, under the business name `abc`, for 30 days:
full-time, on site, plumbing, $25 to $35 an hour; title `Plumber`, location `Portland`,
description `Fix pipes.`; the hiring key P-256's base point G,
`036b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296`.

| Input | Literal | Why |
|---|---|---|
| `posting_id` | `258field` | Bytes `02 01 00 ...` little-endian: 2 + 1 x 256 |
| `business` | `6513249field` | `abc` (A name) |
| `facts` | `{ work_kind: 1u8, place: 1u8, pay_type: 1u8, currency: 1u8, pay_min: 2500u64, pay_max: 3500u64, field_of_work: 4u8 }` | core's codes, which are the program's (hourly is 1; US dollars is 1); pay in cents |
| `hiring_key` | `[270053397362966495300949915226743512402512341894075368621953994829241740035field, 38594field]` | Bytes 0 to 30 of the key, then `0xc2 + 0x96 x 256` |
| `days` | `30u8` | |
| `body` | `{ length: 66u16, words: [122310213324991771625904378220412862814619631123398102531899419714266530048field, 186292812791646289871191300523236817486504639584434965760763486260747737304field, 779314544field, 0field, ... 45 more 0field] }` | The 65-byte body, too short for deflate to pay, stored: `0x00` then the body, 66 bytes in 3 fields; the last field is `pes.` (`0x2e736570`) |

#### Worked example: one mapping value decoded

`postings[{poster: aleo1rhgd...p9px,id: 258field}]` answered as a string with a member a line
(the shape the explorer gives a struct), with `posted_at: 1000u32`, `updated_at: 1000u32`,
`expires_at: 865000u32` (1,000 + 30 x 28,800) and `status: 1u8`, together with the body above
and `owner_of` at the key of `abc` naming the poster, reads at height 2,000 as `stored: "open"`,
`status: "open"`, `businessName: "held"` and the posting's text and facts. At height 865,000 the
same value reads `status: "expired"`; with `owner_of` naming another account, `businessName:
"not_held"`. The tests hold each of these.

### kalux_listings_v1

A listing id is any field from 1 to 2^248 - 1 (the app makes it from 31 random bytes, as a posting
id). A listing's key is `{poster: aleo1...,id: 258field}` (`listingKeyText`); the per-business
index key `{poster, index}` and the per-field one `{field_of_work, index}`. The body is opaque bytes
to this package (`packed_struct.ts`): 1 to 1,488 bytes, packed into 48 fields. What the bytes say
is the app's to encode.

| Builder | Refuses |
|---|---|
| `publishListingInputs(listingId, business, takingClients, body)` | `bad_listing_id`, `bad_name`, `body_too_short`, `body_too_long` |
| `updateListingInputs(listingId, takingClients, body)` | As `publish`, without the name |
| `withdrawListingInputs(listingId)` | `bad_listing_id` |
| `removeListingInputs(poster, listingId)` (admin) | `bad_address`, `bad_listing_id` |
| `setListingCapInputs(cap)` (admin) | `bad_cap` (not 1 to 100) |
| `setListingFeeInputs(fee)` (admin) | `bad_fee` (not a u64) |

On chain only: a listing fee other than 0, a signer that does not own the name or whose name is
not a business's, an id the signer already used, the cap of listed listings reached (`publish`);
no such listing, not listed, the name no longer the signer's or its field of work changed
(`update`); not listed (`withdraw`). The field of work is not an input: `publish` copies it from
the name's entry in the names program.

| Reader | Answer |
|---|---|
| `readListing(ctx, poster, id)` | One `ChainListing` (the listing, its body bytes, `businessName`), or null. `businessName` is `held` only while `owner_of` names the poster and `info` says the name is a business's in the listing's field of work: a business that moved its name to another field keeps its old listings listed under the old field, and they read as `not_held`. `unchecked` when the names program could not be read |
| `readListingBoardPage(ctx, { size, ... })` | A page of every listing, newest first |
| `readFieldListings(ctx, fieldOfWork, { size, ... })` | A page of one field of work's listings |
| `readBusinessListings(ctx, account, { size, ... })` | A page of one account's listings |
| `readListingOpenCount(ctx, account)` | How many are listed, 0 when unset |
| `readListingSettings(ctx)` | `{ openCap, listingFee, publishingAllowed }`; unset means 5 and 0; a cap outside 1 to 100 is `bad_value` |

A listing is `bad_value` (a `bad_item` gap on a page) when its members differ from the program's,
the business is not a valid name or its key is not that name's key, the poster is not the key's,
the field of work is 0, the status is not 1 to 3, `updated_at` is before `listed_at`, or the body
is missing or not exactly as packing makes it (a length outside 1 to 1,488, a field of 2^248 or
more, a byte set past the length).

### kalux_requests_v1

A request is keyed by its id, `requestId(secret)`: the first 31 bytes of
SHA3-256(`KALUX::REQUEST_ID::v1` || the secret's 31 bytes, little-endian), read little-endian. The
secret is a field from 1 to 2^248 - 1 (`requestSecretFrom(31 random bytes)`), kept in the
customer's vault; `post` and `close` take it as a private input and compute the same id in their
circuit. The tests hold the program's own vectors (secrets 1 and 2).

| Builder | Refuses |
|---|---|
| `postRequestInputs(secret, fieldOfWork, answerKey, days, body)` | `bad_secret`, `bad_field_of_work` (not 1 to 255), `key_too_short`, `key_too_long` (33 to 1,612 bytes), `bad_days` (not 1 to 30), `body_too_short`, `body_too_long` (1 to 1,488 bytes) |
| `closeRequestInputs(secret)` | `bad_secret` |
| `answerRequestInputs(request, sealedReply)` | `bad_request_id`, `reply_too_short`, `reply_too_long` (1 to 2,976 bytes) |
| `removeRequestInputs(request)` (admin) | `bad_request_id` |
| `setRequestFeeInputs(fee)` (admin) | `bad_fee` |

The answer key's layout and the sealing are the app's; this package checks only the lengths the
program checks. On chain only: a request fee other than 0, an id already posted (`post`); no such
request or not open (`close`); no such request, not open, at or past its expiry, a signer with no
name, a name that is not a business's or is in another field of work, a second answer from the
same account (`answer`).

| Reader | Answer |
|---|---|
| `readRequest(ctx, id)` | One `ChainRequest` (field of work, heights, `stored`, body bytes, answer key bytes), or null |
| `readRequestBoardPage(ctx, { size, ... })`, `readFieldRequests(ctx, fieldOfWork, { size, ... })` | A page of every request, or of one field's |
| `readAnswer(ctx, request, business)` | One `ChainAnswer` (the business's account and name key, height, sealed bytes), or null |
| `readAnswersPage(ctx, request, { size, ... })` | A page of one request's answers |
| `readRequestSettings(ctx)` | `{ requestFee, postingAllowed }`; unset means 0 |
| `takesAnswers(request, height)` | Open and below its expiry, as `answer` checks |

A request is `bad_value` when its members differ, the field of work is 0, the status is not 1 to
3, `updated_at` is before `posted_at`, its expiry is not 1 to 30 whole days of 28,800 blocks after
`posted_at`, or the body or answer key is missing or not exactly as packing makes it. An answer is
`bad_value` when its name key is 2^248 or more or its reply is not exactly as packing makes it.

### kalux_cards_v1

`issueCardInputs(shown)` and `setCardShownInputs(shown)` take one bool and refuse anything else
(`bad_shown`). Neither takes a name: the program reads the signer's own from `name_of`. On chain
only: a signer with no name, a card for its name it already holds (`issue`); a card that is not
the signer's, or already as asked (`set_shown`).

`readCard(ctx, name)` and `readCardByKey(ctx, key)` answer `{ holder, issuedAt, shown,
holderName }` or null; `holderName` is `held` while `owner_of[key]` is the holder. The app draws a
card only while it is `shown` and `held`. A card with any member other than the three, or of
another type, is `bad_value`.

### kalux_reviews_v1

A business offers a job to one account; that account accepts it; a review comes only from an
account that accepted. Accepting also gives each side a private hand-off record, `JobAccepted` to
the business and `Accepted` to the onward account, from which a partner app would make the
agreement (`docs/architecture/HANDOFF.md`; the partner side is being built). Kalux never moves the
job's money: the offer is a record, not a payment.

| Builder | Inputs | Refuses |
|---|---|---|
| `offerInputs({ business, to, nonce, acceptBy, about, kind, terms, partner })` | `to`, `nonce`, `accept_by`, `about`, `kind`, `terms`, `partner`, `ext` (always 0), all private | `bad_address`, `zero_address`, `to_self` (the business itself), `bad_nonce` (not 31 bytes, or all zero), `bad_accept_by` (not a whole number from 0 to `REVIEW_MAX_ACCEPT_BY`), `bad_about` (not 32 bytes), `bad_kind` (not 1 to 3), `bad_terms` (not a field from 1 to 2^248 - 1), `bad_partner` (not a u16) |
| `extendInputs(copy, acceptBy)` | the `OfferCopy` record, `accept_by` | `not_listed`, any record failure, `spent`, `bad_accept_by`, `not_later` (not later than the copy's) |
| `acceptInputs(offer, salt, onward, validUntil)` | the `JobOffer` record, `salt`, `onward`, public `valid_until` | `not_listed`, any record failure, `spent`, `bad_salt`, `bad_address`, `zero_address` and `onward_business` (the onward account), `bad_valid_until`, `past_accept_by` |
| `acceptExtendedInputs(offer, slip, salt, onward, validUntil)` | the `JobOffer` and `Extension` records, `salt`, `onward`, public `valid_until` | as `accept`, and `other_owner`, `other_offer`, `other_business` (the slip is not this offer's from this business), `not_later` (the slip is not later than the offer); `past_accept_by` against the slip's deadline |
| `reviewInputs(ticket, { stars, tags, words, validUntil })` | the `ReviewTicket` record; public `stars`, `tags`, `text`, `valid_until` | `not_listed`, any record failure, `spent`, `bad_stars` (not 1 to 5), `bad_tags` (not one byte), `text_too_long` (over 992 bytes), `bad_text`, `bad_valid_until`, `past_review_window` |
| `reviseInputs(authored, { stars, tags, words })` | the `Authored` record; public `stars`, `tags`, `text` | as `review`, and `already_revised` (an `Authored` of revision 1) |
| `withdrawReviewInputs(authored)` | the `Authored` record | `not_listed`, any record failure, `spent` |
| `replyInputs(job, words)` | `job`, `text` (public) | `bad_job`, `text_too_short` (empty), `text_too_long`, `bad_text` |
| `removeReviewInputs(job)`, `removeReplyInputs(job)` | `job` (public; admin only) | `bad_job` |
| `setOfferFeeInputs(fee)` | `fee` (public; admin only) | `bad_fee` (not a u64) |
| `addPartnerInputs(id)`, `retirePartnerInputs(id)` | `id` (public; admin only) | `bad_partner` (0, or not a u16) |

`business` in `offerInputs` is the signer's own account; it is not sent, it is there so the
builder can refuse an offer to oneself. `terms` is core's terms hash (part 4 of the hand-off),
which is 31 bytes; the program checks only that it is not 0. `partner` is not checked against the
list here or in the program: the app reads `partners` itself (`readPartners`). The offer id, the
job id and the hand-off value are made in the circuit (Poseidon2 hashes of the seed structs
`OfferSeed`, with nine members, `JobSeed` and `HandoffSeed`); the app never computes them, and
reads them from the records. A review's text is 0 to 992 bytes (a rating alone has none), a
reply's 1 to 992, packed 31 bytes to a field into 32 fields (Packed bytes, above).

Records, read with `decodeJobOfferRecord`, `decodeOfferCopyRecord`, `decodeExtensionRecord`,
`decodeReviewTicketRecord`, `decodeJobAcceptedRecord`, `decodeAcceptedRecord` and
`decodeAuthoredRecord`, from a plaintext or a record as listed: the record's name must match; a
listing's program must be this one. The members are read as the wallet's `checkRecordText` reads
them: `owner` first, then the record's other members in the program's order, each private (a
member marked public or with no visibility is `wrong_type`), then `_nonce` (a public group) and,
when present, `_version` (a public u8) after it; `_nonce` or `_version` anywhere else is
`not_a_record`. Every account is checked with `isAddress`. An offer, copy, slip or ticket to the
business itself is `to_self`; a hand-off record whose onward account is the business or the zero
address is `bad_onward`; a kind other than 1 to 3, a terms hash of 0 or an `ext` other than 0 is
`bad_kind`, `bad_terms` or `bad_ext`, since `offer` writes none of them; and an `Authored` of a
revision other than 0 or 1 is `bad_revision`. A builder also refuses a record its listing does not
mark unspent (`spent`): only `spent` absent or false, with `status` absent or "unspent", passes,
as in the wallet's `checkRecordInput`.

| Reader | Answers |
|---|---|
| `readReview(ctx, job)` | `{ job, business, reviewedAt, updatedAt, revision, state, stars, tags, words, reply }` or null |
| `readReviewCount(ctx, business)` | How many reviews were ever written about the account, withdrawn and removed ones included |
| `readBusinessReviews(ctx, business, { size, before, concurrency })` | A page of the account's reviews, newest first |
| `reviewTally(entries)` | `{ shown, withdrawn, removed, gaps, shownStars }` for a page |
| `readReviewSettings(ctx)` | `{ offerFee, offersAllowed }`: `offer` runs only while the fee is 0; `extend` and the acceptances do not read it |
| `readPartner(ctx, id)` | `active`, `retired` or `never_added` for one partner id (1 to 65535) |
| `readPartners(ctx, ids)` | The same for every id given, read together in the order given: the app passes its whole partner table, whatever partner an offer names |

A review's `state` is `shown`, `withdrawn` or `removed` (status 1, 2, 3); the plan's "kept" is
`shown` here. A withdrawn or removed review keeps its place in a page with its state, and its
stars, tags and words cleared; `reviewTally` counts each state, so a page can leave them out and
still say how many there were. A reply is `shown`, `hidden` (its review withdrawn) or `removed`.
One bad entry in a page is a gap at its place (Paged lists in mappings): an index with no job id,
a review missing or not decoding, or a review about another account (`bad_item`), which the
program could not have written.

The program checks a text's length and nothing more, so a review or reply may carry bytes past
its length. They are public all the same. A reader returns the first `length` bytes only and sets
`padded`; this app never writes such words. A `Review` value is `bad_value` when a member is
missing, extra or of another type, its status is not 1 to 3, its revision is not 0 or 1, its
heights are out of order, its stars are not 1 to 5 while shown, or its stars and tags are not 0
once withdrawn or removed. A `Reply` is `bad_value` when it does not fit its review: a later
revision, an earlier height, words beside a review not shown, or words left in a hidden or
removed reply.

### kalux_credentials_v1

A business's word about work a person did for it. The program holds one entry per credential,
keyed by the issuing account and the credential's id: the key of the business name the issuer
held at issue, a status (1 active, 2 replaced, 3 withdrawn) and two heights. The words, the person
and their account are never on chain.

`issueCredentialInputs(id)` sends the id as a field. `revokeCredentialInputs(id, why)` sends the
id and 2 for `replaced` or 3 for `withdrawn`, and refuses any other reason (`bad_why`). Both
refuse an id outside 1 to 2^248 - 1 (`bad_id`). The program refuses only 0; the narrower range is
the range of `@kalux/core`'s `credentialId`, so an id outside it is none this app could have
made (chosen here).

The id is made in the browser by `@kalux/core` (`credential_id.ts`), in two steps: the worker's
lock from a 32-byte secret (`holderLock`), then the holder commitment from the account and the
lock (`holderFromLock`), then the id from the issuer's address, that commitment and the facts'
root (`credentialId`): the first 31 bytes of a tagged hash, read little-endian. The program never
sees the commitment or the root. `credentials.test.ts` makes core's fixed vector in those two
steps and checks the input `issue` gets, the mapping key and the explorer address it reads.

`readCredential(ctx, issuer, id)` checks the issuer with `isAddress` and the id's range before
anything is sent, then answers `{ issuer, id, issuerKey, status, issuedAt, changedAt, issuerName }`
or null. `issuerName` is `held` while `owner_of[issuerKey]` is the issuer (read and checked with
`isAddress`), `not_held` once it is not, and `unchecked` when the names program could not be
read. `credentialIssuedUnder(credential, name)` says whether a credential was issued under a
business name. A `Credential` value is `bad_value` when a member is missing, extra or of another
type, its name key is 0 or 2^248 or more, its status is not 1 to 3, its heights are out of order,
or an active one's two heights differ.
### kalux_marks_v1

Neither this program nor `kalux_opportunities_v1` is in `deployments.ts`: their readers answer
`not_deployed` until one is, and their builders work today. `marks.test.ts` compares every function's inputs, both mappings, both
structs and the constants (the three check bits the program names, the domain's 4 to 253 bytes and
9 fields, the 400 days, `NEVER`, `NOBODY`) with the Leo source and with core's `MARK_CHECKS` and
domain sizes, and every function's inputs with the table in `programs/README.md`.

| Builder | Refuses |
|---|---|
| `addMarkerInputs(marker)` (admin) | `bad_address`, `zero_address` |
| `retireMarkerInputs(marker, voidFrom)` (admin) | `bad_address`, `zero_address`, `bad_void_from` (not 0 to 2^32 - 2; the largest u32 means trusted) |
| `markInputs({ name, account, marker, checks, domain, evidence, days })` | `bad_name`, `bad_address`, `zero_address` (the account or the marker), `own_account` (the account is the marker's), `bad_checks` (core's `markChecksFailure`), `bad_domain` (core's `parseMarkDomain`), `bad_evidence` (0 or not a field), `bad_days` (not 1 to 400) |
| `unmarkInputs(nameOrKey)` | `bad_name`, `bad_key` |
| `acceptMarkInputs(mark)` | `bad_mark` (not a mark this reader decoded), `not_acceptable` (already accepted, or ended by anyone, as the program refuses; expiry is left to the chain, which knows the height) |
| `dropMarkInputs()` | Nothing: it has no inputs |

`markInputs` takes the name and computes its key, so a key is never typed in. A check bit the app
has no words for passes, as on chain; the marker page refuses it (core's `planMark`).
`acceptMarkInputs` sends back the stored mark's `checks`, `domain_len`, `domain` and `evidence`
exactly as `readMark` decoded them, the fields as stored, never packed again, so the program's
check that each equals the stored mark passes only for the mark the holder read.

`packMarkDomain(domain)` packs a domain core takes into its length and 9 fields of 31 bytes,
little-endian; null is length 0 and nine zero fields. `unpackMarkDomain(length, fields)` gives the
text back only when the fields are exactly as packing makes them and every byte is ASCII.

| Reader | Answer |
|---|---|
| `readMark(ctx, name)`, `readMarkByKey(ctx, key)` | One `ChainMark`, or null |
| `readMarker(ctx, account)` | `{ account, addedAt, voidFrom }`, or null when the admin never added it |
| `readMarkStanding(ctx, nameOrKey, shown, { height? })` | `markStanding` over the mark, `owner_of` and `info` by the same key, `markers[by]`, `markers[ended_by]` when someone other than the holder ended it, and the latest height. Any read that fails fails the answer: the page says it could not check (core's `MARK_COULD_NOT_CHECK`), never that there is no mark |

A mark is `bad_value` when a member differs; the holder or the marker is the zero address, or they
are one account; the checks break the program's rule; the domain length is not 0 with no domain
bit and 4 to 253 with one, or a field past it is not 0; the evidence is 0; its life is not a whole
1 to 400 days of 28,800 blocks; an accept is outside `[marked_at, expires_at)`; or an end height is
set with nobody as the ender, or comes before the mark or its accept.

`markStanding({ mark, name, marker, ender, height, shown })` is pure. It checks the design's six
rules in order and gives the first that fails:

| Rule | Shown when | Reasons |
|---|---|---|
| 1 | There is a mark, and its holder accepted it | `no_mark`, `not_accepted` |
| 2 | It has not ended (or rule 6 ignores the end), and the height is below `expires_at` | `ended` (with `endedBy`: `holder` or `marker`), `expired` |
| 3 | The shown account, the holder and `owner_of[key]` are one account, and `info[key]` is a business name | `not_the_holder`, `name_not_held`, `not_a_business` |
| 4 | `markers[by].void_from` is above `marked_at` | `marker_not_read`, `marker_unknown`, `marker_void` |
| 5 | Every check bit is one core has words for, and the domain is exactly as packed, ASCII, and one core shows | `unknown_check`, `bad_domain` |
| 6 | An end by anyone but the holder is ignored when `markers[ended_by].void_from` is at or below `ended_at`; the holder's end always counts; an ender not in `markers` counts, as the program reads it | `ender_not_read` |

A shown mark comes with the domain, core's sentences and label, and `endIgnored` when rule 6
ignored an end. For `marker` and `ender`, null is "not in `markers`" and undefined "not read", so a
mark is never shown on a guess.

### kalux_opportunities_v1

An opportunity is keyed by its poster and an id from 1 to 2^248 - 1 the app chooses
(`opportunityIdFromBytes(31 random bytes)`, little-endian). Its body is bytes the app writes; this
package packs them into the program's `Body` (1 to 1,488 bytes, 48 fields) and reads them back
exactly, and judges nothing inside them. `opportunities.test.ts` compares every function's inputs,
every mapping and struct, and the constants with the Leo source; the codes the comments on `Facts`
list with the ranges the codec takes; `CURRENCY_NONE` and `CURRENCY_USD` with core's `CURRENCIES`;
the two algorithms and their key lengths with the jobs binding's; and every function's inputs with
the table in `programs/README.md`.

The facts are codes, as the program stores them (`OpportunityFactCodes`): kind 1 to 5, direction 1
or 2, place 1 to 3, value type 0 to 5, the currency, and the two amounts in its smallest unit.
`opportunityFactsFit` is the program's `facts_ok` with core's `currencyFits`: no value (type 0,
currency 0, both amounts 0), or a value (type 1 to 5, a currency the programs accept, which is US
dollars only today, the top at least the bottom and at least 1).

| Builder | Refuses |
|---|---|
| `postOpportunityInputs({ id, business, fieldOfWork, facts, responseOffer, days, body, validUntil })` | `bad_opportunity_id`, `bad_name`, `bad_field_of_work` (not 0 and not in core's list), `bad_facts`, `bad_response_key` (not a hybrid offer crypto accepts), `bad_days` (not 1 to 30), `body_too_short`, `body_too_long`, `bad_body`, `bad_valid_until` |
| `updateOpportunityInputs({ id, facts, responseOffer, days, body, validUntil })` | The same, less the name and the field of work |
| `closeOpportunityInputs(id, validUntil)` | `bad_opportunity_id`, `bad_valid_until` |
| `removeOpportunityInputs(poster, id)` (admin) | `bad_address`, `bad_opportunity_id` (any field from 1 the program holds) |
| `setOpportunityCapInputs(cap)` (admin) | `bad_cap` (not 1 to 1,000) |
| `setOpportunityFeeInputs(fee)` (admin) | `bad_fee` (not a u64) |

The response key is split as the program holds it: the P-256 half packed into `response_key`, the
algorithm and the ML-KEM encapsulation key into `response_kem`. On chain only: a block past
`valid_until`, an opportunity fee other than 0, a signer that does not own the business name, an
id already used, the open cap reached (`post`); no such opportunity, not open or expired, the name
no longer held (`update`); not open (`close`); a caller that is not the signer (`post`, `update`).

| Reader | Answer |
|---|---|
| `readOpportunity(ctx, poster, id, { height? })` | One `ChainOpportunity` (the facts, field of work, heights, `stored` and `status` at the height, body bytes, the whole response offer and its algorithm, and `businessName`), or null |
| `readOpportunityBoardPage(ctx, { size, before?, height? })` | A page of the whole board, newest first |
| `readFieldOpportunities(ctx, fieldOfWork, { size, before?, height? })` | Field n merged with field 0 by `posted_at`, newest first, the field's own first on a tie; each entry says which list it came from; the cursor holds a `before` index per list. `totals` gives each list's count as read for this page, null for a list not read (one the cursor says is done, and `field` for field 0 alone). Field 0 alone gives only those open to any field |
| `readBusinessOpportunities(ctx, account, { size, before?, height? })` | A page of one account's own |
| `readOpportunityBoardCount(ctx)`, `readOpportunityOpenCount(ctx, account)` | The counts; 0 when unset |
| `readOpportunitySettings(ctx)` | `{ openCap, opportunityFee, postingAllowed }`; unset means 10 and 0 |

`businessName` is `held` while `owner_of` (read by the key computed from the name the opportunity
publishes) is the poster, `not_held` once it is not, and `unchecked` when the names program could
not be read. A page is to show an opportunity only while it is `held`. The status is worked out here:
removed, closed, expired from `expires_at` on, else open.

One bad entry is a gap at its place, never a blank page. An opportunity is `bad_value` (a
`bad_item` gap in a page) when a member differs; the business is not a valid name or its key is not
the stored key; the facts break `facts_ok`; the field of work is not 0 and not in core's list; the
response key is not a point on the curve; the status is not 1 to 3; the heights are out of order,
or an open one does not expire a whole 1 to 30 days after its last update; its poster is not the
key's; it is listed under a field index that is not its own; or its body or ML-KEM half is missing
or not exactly as packed. An ML-KEM-768 half is checked by crypto (FIPS 203's modulus check
included); an ML-KEM-1024 half, which the program accepts and crypto does not seal to yet, is
checked for its length only.

## Limits

- Reads public data only, through one explorer operator. That operator sees which addresses the app
  asks for, and from which IP address, and could withhold or misreport an answer. There is no
  second source yet, for plain reads or for the edition check: an honest explorer's report of an
  upgrade refuses a write, a misreport can make the app refuse, and a dishonest explorer could
  report the pinned edition and text while the chain holds another, which the check would not see.
- The explorer answers `200 null` for a mapping key of the wrong type (a `u8` key read from a
  mapping keyed by `field`), so a key typed wrongly reads as absent. The bindings build each key
  with the mapping's declared key type, struct keys from the struct's table, and a test compares
  those types with the programs' source.
- A struct key over the node's REST interface was checked on a local devnode in the form this
  package sends (programs/README.md, Known limits); not yet against the public explorer.
- The retry, timeout, concurrency, hold and pause numbers are not tuned against the explorer's real
  limits, which are not documented.
- The cache is per client, in memory: a reload starts empty, and two tabs do not share it.
- `group` literals are range-checked only, not checked to lie on the curve (addresses are).
- Other Aleo types (`signature`, `identifier`, record ciphertexts, futures) are not parsed: they
  fail as `not_a_literal`.
- A transaction that was aborted never appears under `transaction/confirmed/`, so it reads as
  absent for as long as anyone asks; a caller waiting on one needs its own deadline.
- None of this has been reviewed by anyone outside the project.

## Tests

`pnpm --filter @kalux/chain test`. They use a scripted fetch, a virtual clock and seeded random
inputs, and never the network: the client (success, absent, every retry class and its cap,
Retry-After, no retry on 4xx, timeout, abort, shared requests, cache lifetimes and write order,
the concurrency limit, the client-wide hold and pause, bodies of the wrong shape or size, refused
addresses, refused settings and networks), the edition check, the values and addresses (with the network's own verdicts on the curve check),
the encodings with the examples above and their boundaries, the paged reader, the program
bindings (below), and a scan of the package's own source (no browser storage, no global fetch, program and function names only in the tables,
`credits.aleo` only in `program_table.ts`, web addresses only in `networks.ts`, and the writing rules).
