# @kalux/wallet

The Shield wallet, and the one path every on-chain write in this app goes through (rule K-09).
Shield is the only wallet. Nothing here holds a key: Shield holds the account, proves, signs and
sends, and asks the person before each write.

Layer: above `@kalux/chain`, below the app. Dependencies: `@kalux/chain`, the pinned
`@provablehq` wallet packages, React.

## Modules

| File | What it does |
|---|---|
| `connection.ts` | The connection as a small store: its states, connect, disconnect, the programs asked for at connect |
| `shield.ts` | Makes the real Shield adapter; where to get Shield; which way the page reaches it (extension, phone relay, none) |
| `port.ts` | `ShieldPort`: the part of the adapter this package uses, so the fake can stand in for it |
| `send.ts` | The one write path: checks, the edition check, asking Shield, following |
| `send_follow.ts` | Following a transaction to a final status: bounded, with growing waits, cancellable |
| `inputs.ts` | Checks each input is a well-formed Aleo value of the shape @kalux/chain's function table gives, and a record input against the record the table gives |
| `record_words.ts` | The plain reason for each refusal only a write that takes a record, or one held to a private fee, can get |
| `fee.ts` | The fee choice: public or private |
| `sign.ts` | `signMessage` behind a typed result |
| `records.ts` | Reads the connected account's records of one program; picks the ones that can go in as a record input |
| `wallet_errors.ts` | Sorts what Shield throws into declined, program not allowed, or failed |
| `provider.tsx` | `ShieldProvider`, `useShield`, `useWrite` |
| `fake_wallet.ts` | A fake Shield with scripted answers and records it holds and spends, for tests here and in the app |

## The states

`useShield()` (or `connection.getSnapshot()`) gives `{ state, route }`.

| State | Meaning |
|---|---|
| `looking` | Shield has not been found yet. The extension can take a moment to appear; after 3 seconds this becomes `missing`. |
| `missing` | Shield is not in this page and cannot be paired with. `getShieldUrl` says where to get it. |
| `ready` | Shield is there and not connected. |
| `connecting` | Shield was asked to connect and has not answered. |
| `connected` | Shield accepted a connect for this app's network. `address` is the account's public address. The adapter reports the network the page asked for, so a later network change in Shield shows as `wrong_network`. |
| `refused` | The person declined the connection in Shield. |
| `connect_failed` | The connection failed for another reason. `message` is Shield's, shortened to one line. |
| `wrong_network` | Connected, then Shield reported another network (`expected`, `found`). Nothing can be sent. |
| `dropped` | Connected, then Shield ended it: it disconnected the page (`cause: "disconnected"`) or the person chose another account (`cause: "account_changed"`). A disconnect that follows keeps the first cause. They connect again. |

What Shield does when it is set to another network at the moment the page asks to connect has
not been seen: the pinned adapter reports the network asked for, whatever Shield is on.

`route` is `injected` (the browser extension), `relay` (the Shield phone app, only on a phone and
only when the relay is turned on), or `none`.

The connection asks Shield for this app's network, for decryption only when the person agrees each
time (`upon_request`, unless the app chooses `auto`), and for `credits.aleo` plus every program of
this app that `@kalux/chain`'s table lists as deployed on the network. Today that is
`credits.aleo` alone. No caller can pass another table. The name `credits.aleo` comes from
`@kalux/chain` (`CREDITS_PROGRAM_ID`); nothing here writes out a program or function name
(rule K-09; a test holds it). The same test reads the app's shipped files: none writes out a
program id or a `.aleo` id, or gives a call a function name as text (`function: "register"`). A
function name used for something else, such as a step called "register" on a page, is allowed.

## The write path, step by step

`sendWrite(deps, request)`, or `useWrite().send(request)` in a page. A request is (the app builds it from a builder of `@kalux/chain`, such as
`registerInputs`, rather than writing names out):

```ts
{ program: "kalux_names_v1", function: "register", inputs: ["1234field", "1u8", "3u8"], fee: "private", touches: [] }
```

1. **The request on its own.** The request is copied once, at the start: each field read once,
   the lists copied and frozen. Only that copy is checked and sent, so a change to the caller's
   object while the checks wait reaches nothing. The program is one of this app's
   (`ProgramName`). The function is in `@kalux/chain`'s function table for that program, and is not one only the
   program's admin may run, unless the caller passes `allowAdmin: true` (anyone else's call
   would fail on chain after its fee). Every program the call touches (the program, what the
   table lists for the function, and `touches`) is present in `@kalux/chain`'s program table for
   the explorer's network; no caller can pass another table. The number
   of inputs matches. Each input parses as an Aleo value, carries no visibility suffix, is
   written in the one-line form `@kalux/chain`'s `formatValue` writes, and has the shape the
   function takes (literal type, array length, struct members in order). The fee is `public` or
   `private`, and `private` for a function that takes a record or that chain's table marks
   `privateFeeOnly` (the reviews program's `offer`): see "A private fee only" below. A function
   that takes a record has more to pass: see "Spending a record" below.
2. **The wallet.** Shield has no earlier write still unanswered, and is connected, on this app's
   network. A record input names the connected account as its owner.
3. **The pinned-edition check.** `@kalux/chain`'s `checkEditions` reads every touched program from
   the explorer, fresh, and compares its edition and the SHA-256 of its text with chain's table.
   Any difference, or any read that fails, refuses the write. The check runs before Shield's
   prompt opens: an upgrade while the prompt is open, or while Shield proves and sends, is not
   seen.
4. **The wallet again.** Still connected, the same account, the same network: step 3 takes time.
5. **Shield.** Only now is Shield asked to prove, sign and send: `executeTransaction` with the
   program's id from `@kalux/chain`'s table (the one the edition check read), the function, the
   inputs and the fee choice, all from the copy made in step 1. Shield asks the person; nothing
   is signed unless they approve.
6. **Following.** Shield's handle is followed to a final status. Each round asks Shield (it alone
   knows a transaction that failed before reaching the chain, and it turns its own handle into
   the chain id) and then the explorer, through chain's client, fresh. Waits start at 2 seconds
   and grow by half each round to 15 seconds. After 5 minutes the follow stops; the time left
   bounds each question to Shield and each explorer read, so it stops at the limit. If Shield
   says `rejected` once the id is known, the explorer gets two more rounds, then Shield's word is
   taken. If the handle is Shield's own and Shield is gone, the follow ends at once.

**One write per wallet at a time.** A write claims its wallet at its first step, before it reads
an edition, so of two writes started together the first one started gets the wallet. While a
write holds its claim, or Shield has not answered a write, every other write to the same wallet
is refused as `busy`, from any component. A write that stops before asking Shield (refused,
cancelled) gives the claim back. Cancelling (or unmounting the
component) while Shield is asking only stops the page waiting: the result is `unknown`, Shield's
prompt may still be open and the person may still approve, so the wallet stays busy until Shield
answers. `useWrite` shows that as the stage `wallet_still_open`. If Shield never answers, writes
stay refused until the page reloads.

Steps 1 to 4 never ask the wallet. Every outcome is a typed result, and the promise never rejects.

| Outcome | Meaning |
|---|---|
| `refused` | Nothing was sent; the wallet was not asked. `reason` says why (below). |
| `not_sent` | Shield was asked and said no: `declined` (the person said no) or `program_not_allowed` (Shield was not asked for the program at connect). Nothing was sent. |
| `wallet_error` | Shield failed in another way. Whether anything was sent cannot be told. |
| `accepted` | In a block and accepted. |
| `rejected` | In a block and rejected (the fee is still paid), or Shield reports it rejected and the explorer has no answer two rounds later. |
| `failed` | Shield reports it failed before reaching the chain (`walletStatus`). |
| `unknown` | No final answer: the time limit passed (`time_limit`), the page stopped waiting (`cancelled`), Shield's own handle could not be turned into a chain id because Shield is gone (`wallet_gone`), or something unexpected. The transaction may still land. |

Every outcome after step 4 carries `checked`: the programs whose editions were checked.

### Every refusal reason

| Reason | When |
|---|---|
| `unknown_program` | The program, or a touched program, is not one of this app's. |
| `unknown_function` | The program has no function of that name. |
| `admin_only` | Only the program's admin may run the function, and the caller did not pass `allowAdmin: true`. |
| `not_in_table` | A program the call touches is not deployed on this network by chain's table (`programs` lists them). Today that is every program. |
| `wrong_input_count` | Too many or too few inputs (`expected`, `found`). |
| `bad_input` | An input is not text, not an Aleo value, out of range, carries a visibility suffix, is not in the one-line form, or has the wrong shape (`index`, `name`, `problem`). For a record input the problem is `not_a_record`, `other_program`, `other_record`, `wrong_record`, `spent` or `same_record` ("Spending a record" below). |
| `bad_fee_choice` | The fee is neither `public` nor `private`. |
| `bad_record_spec` | The function table gives the function more than two record inputs (`more_than_two_records`; `MAX_RECORD_INPUTS` is 2) or a record of another program (`another_program`). A fault in the table, not in the request (`function`, `problem`). |
| `private_fee_only` | The function takes a record, or chain's table marks it `privateFeeOnly`, and the fee choice was `public` (`function`). |
| `record_not_owned` | A record's plaintext names another account than the connected one as owner (`index`, `name`: the first such record). Checked after `not_connected` and `wrong_network`, before the edition check. |
| `not_connected` | Shield is not connected, or disconnected during the check. |
| `wrong_network` | Shield is on another network (`expected`, `found`). |
| `edition_mismatch` | A program on chain is absent, at another edition, or has other text than chain's table pins (`problems`). |
| `edition_unreadable` | The explorer could not be read for every program (`problems`). |
| `account_changed` | The person chose another account in Shield during the check. |
| `cancelled` | The page stopped before Shield was asked. |
| `busy` | Shield has not answered an earlier write to the same wallet, or (in `useWrite`) this component's write is still in flight. |
| `unexpected` | Something threw that should not have. |

## Spending a record

Six functions in chain's function table take a record, all of the reviews program: `extend` (an
`OfferCopy`), `accept` (a `JobOffer`), `accept_extended` (a `JobOffer` and a slip, an
`Extension`: two records in one call), `review` (a `ReviewTicket`), `revise` and `withdraw` (an
`Authored`). That program is not deployed, so nothing below has run against Shield: it is tested
with a made-up program and the fake wallet (`record_input.test.ts`), and with the reviews
program's own functions put in chain's table for one test file (`reviews_records.test.ts`: the
fake Shield spends an offer and a slip in one call). [`docs/operations/RECORD_PROBE.md`](../../docs/operations/RECORD_PROBE.md) is the testnet probe
that has to pass first; its step 9 is two records in one call.

**In the function table.** An input's shape may be a record instead of a value
(`RecordShape` in `@kalux/chain`):

```ts
["ticket", { record: "Ticket", program: "<the function's own program>", members: [["job", "field"], ["seats", { array: "u8", length: 2 }]] }]
```

`record` is the record's name in the program, `program` the program that defines it, and
`members` the record's members after `owner`, in the program's order, every one private (Leo's
default; a public member cannot be listed). A function takes two records at most
(`MAX_RECORD_INPUTS`), and only records of its own program: those are the records the call
spends, all of them or none. chain's `function_table.test.ts`
holds each listed record against the program's own text.

**In the request.** The input at each record's place is the record as Shield's record reader lists it
(`readRecords`, then `spendableRecords`, which gives each as a `ShieldRecord`):

```
{ programName: "<the program's id>", recordName: "Ticket", recordPlaintext: "{ owner: aleo1....private, job: 42field.private, seats: [ 3u8.private, 4u8.private ], _nonce: 7group.public, _version: 1u8.public }", spent: false }
```

Only its `recordPlaintext` goes to Shield, as it was given, line breaks and all; the write path
does not rewrite it. The record's members are read once, when the request is copied, so a change
to the caller's object afterwards reaches nothing. A call with two records (`accept_extended`:
the offer, then the slip) gives each at its own place, and each is checked on its own as below.
`checkRequest` names them in `records`, in the function's order.

**What is checked before Shield is asked**, in this order, each a refusal with nothing sent
(`checkRecordInput`, `checkRecordText`). The checks of the inputs run one input at a time, so the
first record's are done before the second's; a refusal names the input it is about (`index`,
`name`):

| Check | Refused as |
|---|---|
| The table gives the function two records at most, each of its own program | `bad_record_spec` (`more_than_two_records`, `another_program`) |
| The input is an object with `programName`, `recordName` and `recordPlaintext` as text | `bad_input`, `not_a_record` |
| `programName` is the id the table's program has on this network (none while it is not deployed) | `bad_input`, `other_program` |
| `recordName` is the record's name in the table, letter for letter | `bad_input`, `other_record` |
| The plaintext is one Aleo value and a record: a private `owner` address first, a public `_nonce` last (then, when there, a public `_version`), and no longer than `recordTextLimit` (4 KiB, and 1 KiB for each literal the record holds) | `bad_input`, `not_a_record` |
| Its members between those are exactly the ones the table gives the record: names, order, types, lengths, all private | `bad_input`, `wrong_record` |
| Shield marks it unspent: `spent` absent or `false`, and `status` absent or the text `unspent` in any letter case. Any other mark (`spent: "true"`, `spent: 1`, a status that is not text) counts as spent | `bad_input`, `spent` |
| A second record is not the first one again: two with one nonce are one record, however each is laid out and with or without its `_version` (no two records share a nonce), and a record is spent once | `bad_input`, `same_record` (at the second's place) |
| The fee choice is `private` | `private_fee_only` |
| The owner in each plaintext is the connected account (and still is after the edition check, else `account_changed`) | `record_not_owned` (the first record that is not) |

`recordRefusalWords(refusal)` gives a plain sentence for each (`RECORD_REFUSAL_WORDS`); a page
may show it or its own:

| Refusal | Words |
|---|---|
| `not_a_record` | This is not a record as the wallet lists it: a record has a program, a name and its contents, which start with its owner and end with its nonce. Nothing was sent. |
| `other_program` | This record belongs to another program than the one this step spends from. Nothing was sent. |
| `other_record` | This is another kind of record than the one this step takes. Nothing was sent. |
| `wrong_record` | This record's contents are not the ones the program gives that record. Nothing was sent. |
| `spent` | The wallet says this record is already spent. Nothing was sent. |
| `same_record` | The same record is given twice in one step, and a record can be spent only once. Nothing was sent. |
| `record_not_owned` | This record belongs to another account, not the one connected in Shield. Nothing was sent. |
| `private_fee_only` | This step is paid with a private fee only, so the fee does not name the account. Nothing was sent. |
| `more_than_two_records` | This step is listed as taking more than two records, and at most two can be spent in a step. Nothing was sent. |
| `another_program` | This step is listed as taking a record of another program, which it cannot spend. Nothing was sent. |

**What these checks cannot tell.** The program, the record's name and the spent mark are
Shield's labels; the plaintext itself carries none of them. A caller that writes a record object
itself, with this program's label on a record of another program that has the same members,
passes here; so does a record Shield has not yet marked spent, and a text that names this account
for a record it does not own. Shield and the chain refuse those, and the write ends as
`wallet_error`. Passing what `spendableRecords` gave, unchanged, is what makes the labels
Shield's.

**Shield's error messages.** When a call spends a record and Shield fails or is declined, the
result's `message` is Shield's message only when it cannot be repeating any record it spends: one with a
brace, `.private`, `.public`, `_nonce`, `_version`, an address, or any of the record's literals
(`mentionsRecord`, read on the whole message, not only the part kept) is replaced by
`RECORD_MESSAGE_WITHHELD`. The outcome is sorted from Shield's error first, as for any write. The
pinned adapter itself writes the same error to the browser console when `executeTransaction`
fails; this package cannot stop that.

**The same record twice.** `spendableRecords` gives each plaintext once, read without its line
breaks and spaces, as Shield first listed it, so a record Shield lists twice is not offered
twice. And one call may not give one record at two places (`same_record`). The fake Shield spends
the records of a call all together or not at all; that the network refuses a transaction that
spends one record twice, and what Shield answers for it, has not been seen through Shield.

**A private fee only.** A public fee names the account that paid it, in the same transaction as
the spend. So a call that takes a record is refused unless the fee choice is `private`, and
nothing in this package sends a write a second time or changes its fee: if Shield cannot build
the private fee the write fails, and no write with a public fee follows. Shield may still pay
the fee itself (see Limits); that names Shield's payer, not the person. A function that spends no
record can be held to the same rule by chain's function table (`privateFeeOnly`): the reviews
program's `offer` is, since a public fee would name the business beside each offer. It is the
only one marked today; any other function without a record may still pay a public fee.

## What Shield shows the person

Shield asks the person before every `executeTransaction` and `signMessage`: the adapter's phone
relay code lists both as needing approval, and every write in the Shield tests stopped for it. The
extension's own code cannot be read, so that part rests on those tests. In one test of Shield's execute screen (from a local agent, the same form a site's
call takes) it showed the program, the function, the sending account and a general warning, with
the inputs folded under "Advanced details". What it shows for literal inputs such as an address or
an amount has not been seen, so the app must not promise the person that Shield will show them.
With `upon_request`, Shield also asks before it hands a page record plaintexts.

## What this package never does

- **Store.** No localStorage, sessionStorage, IndexedDB or cookie. The connected address is kept
  in memory only. The phone relay is off by default because the pinned adapter writes its pairing
  (a channel key and secret, the address and the grant) to localStorage itself; turning it on
  (`phoneRelay`) accepts that.
- **Log.** No console call in this package: no input, record, signature or answer is printed. The
  adapter itself writes to the console when `executeTransaction` fails; that is outside this
  package.
- **Hold a key.** No private key, view key or seed phrase passes through here. Nothing takes a
  pasted key.
- **Sign without the person.** Every write and every signature goes through Shield's approval
  screen. The real adapter is made inside `ShieldProvider` and is not exported, and the app
  cannot import the adapter packages (`scripts/check_boundaries.py`). `boundary.test.ts` fails
  if the name `executeTransaction` appears in code anywhere outside `send.ts`, `port.ts` and
  `fake_wallet.ts` (tests aside), however it is used, and if anything in the repository names
  deploying, transaction history, transition view keys or a wallet's decrypt. That scan is a
  guard against mistakes, not a security boundary: code in the same page can build a name at run
  time.

## What the explorer's operator sees

Every write reads each program it touches from the explorer first, and the follow sends the
transaction id to the explorer each round. So the explorer's operator sees, from this browser's
address, which programs it is about to write to and which transactions it follows. With a public
fee, the transaction names the paying account, so the operator can link that address to the
account.

## Signing a message, reading records

- `signMessage(port, network, bytes)` gives `{ ok: true, value: { signature, address } }` or a
  reason: `empty_message`, `not_connected`, `wrong_network`, `declined`, `failed`. Shield's
  signatures are randomised: two signatures of the same bytes differ, so a key cannot be derived
  from one. The later wallet-unlock slot has to use a signature some other way.
- `readRecords(port, network, program, { status })` asks Shield for the connected account's records
  of one deployed program, with plaintexts, and returns them frozen. Reasons: `unknown_program`,
  `not_in_table`, `bad_status`, `not_connected`, `wrong_network`, `bad_answer`, `declined`,
  `program_not_allowed`, `failed`. The plaintexts are returned to the caller and never stored or
  logged here.
- `spendableRecords(records, shape, address, network)` takes what `readRecords` gave and a
  record's shape from the function table, and gives the records that can go in as that record
  input, as frozen `ShieldRecord`s: each passes `checkRecordInput` (Shield lists it under the
  shape's program on this network and by the shape's name, does not mark it spent, and the
  plaintext has the shape's members) and names `address` as owner. The member names it reads
  (`programName`, `recordName`, `recordPlaintext`, `spent`, `status`) are Shield's own and not
  documented. The same names are in the record type of Provable's `@provablehq/veil-core`
  (`OwnedRecord`), which is not a dependency here; `docs/operations/RECORD_PROBE.md` step 2 is what confirms
  them for Shield.

## The fake wallet

`createFakeShield(script)` has the same members as the real adapter. The script sets the ready
state, the address, the network, how each connect ends, what each `executeTransaction`,
`transactionStatus`, `signMessage` and `requestRecords` answers (a value, an error, or never),
and `calls` records every request. `setReadyState`, `moveNetwork`, `dropConnection` and
`changeAccount` play what Shield does on its own.

It can hold records: `held` in the script, or `hold(record)` later, each with its program id,
record name, plaintext, owner (the connected account unless said) and whether it is spent.
`requestRecords` lists a program's held records to the account that owns them, by status, each
as `{ programName, recordName, recordPlaintext, spent }` (no plaintext when it is not asked for),
unless the script answers for that program. An `executeTransaction` whose input is a record's plaintext
(told by its `_nonce`) spends it when the scripted answer is a handle, and is refused with an
error, using up no scripted answer and spending nothing, when the record is not held ("The
wallet does not hold this record"), is held under another program than the one called ("The
record belongs to another program"), is owned by another account ("The record belongs to another
account") or is spent ("The record is already spent"). A call the person turns down, or one that
fails, spends nothing. `held()` shows every record and whether it is spent. These are the fake's
own rules and words; what Shield answers in each case has not been seen, and through the write
path each ends as `wallet_error`. Like the pinned adapter, a connect reports the
network the page asked for; only `moveNetwork` makes it differ. Pass it to `ShieldProvider` as
`port`.

## The provider

`ShieldProvider` makes the wallet and the connection once for a network and its settings. When the
explorer's network, `phoneRelay` or `decrypt` changes, it makes them afresh, so the connection and
the write path never disagree about the network. It takes no program table: everything reads
`@kalux/chain`'s.

## Limits

- No Kalux program is deployed, so today every write is refused as `not_in_table`, and the
  connection asks Shield for `credits.aleo` only.
- Spending a record has run only against the fake wallet. Whether Shield takes a record's
  plaintext as an input from this path, what it answers for a spent record, whether its private
  fee works beside a record input, and whether it spends two records in one call with a private
  fee from a third are what `docs/operations/RECORD_PROBE.md` is for.
- The pinned adapter's types also describe asking Shield to pick a record itself (an input that
  is a request, with a handle Shield gives each record). This package does not use it: every
  input it sends is text, and whether the released Shield answers such a request has not been
  seen.
- `package.json` declares `react` as a dependency rather than a peer dependency.
- Shield's errors are sorted by class name and wording, which Shield does not document. An error
  that does not match is `wallet_error` or `failed`, never a false `declined`.
- A Shield handle may be Shield's own before the transaction is broadcast; the follow asks Shield
  for the chain id. If Shield disconnects before giving one, the follow ends `unknown`.
- Shield may pay the fee itself (sponsorship); when it does, the public fee names Shield's payer,
  not the person. A private fee through Shield's prover has failed on Android before; it is
  offered, not proven to work everywhere.
- Shield proves through Provable's service by default, which sees the private inputs of what it
  proves. A page cannot read or change that setting.
- The provider is not rendered in this package's tests (no DOM here); its logic is in
  `connection.ts` and `send.ts`, which are tested directly.
