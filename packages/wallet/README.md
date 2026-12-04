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
| `functions.ts` | The functions of each program a write may call, with each input's shape |
| `inputs.ts` | Checks each input is a well-formed Aleo value of the right shape |
| `fee.ts` | The fee choice: public or private |
| `sign.ts` | `signMessage` behind a typed result |
| `records.ts` | Reads the connected account's records of one program |
| `wallet_errors.ts` | Sorts what Shield throws into declined, program not allowed, or failed |
| `provider.tsx` | `ShieldProvider`, `useShield`, `useWrite` |
| `fake_wallet.ts` | A fake Shield with scripted answers, for tests here and in the app |

## The states

`useShield()` (or `connection.getSnapshot()`) gives `{ state, route }`.

| State | Meaning |
|---|---|
| `looking` | Shield has not been found yet. The extension can take a moment to appear; after 3 seconds this becomes `missing`. |
| `missing` | Shield is not in this page and cannot be paired with. `getShieldUrl` says where to get it. |
| `ready` | Shield is there and not connected. |
| `connecting` | Shield was asked to connect and has not answered. |
| `connected` | Connected on this app's network. `address` is the account's public address. |
| `refused` | The person declined the connection in Shield. |
| `connect_failed` | The connection failed for another reason. `message` is Shield's, shortened to one line. |
| `wrong_network` | Connected, but Shield is on another network (`expected`, `found`). Nothing can be sent. |
| `dropped` | Connected, then Shield ended it: it disconnected the page (`cause: "disconnected"`) or the person chose another account (`cause: "account_changed"`). They connect again. |

`route` is `injected` (the browser extension), `relay` (the Shield phone app, only on a phone and
only when the relay is turned on), or `none`.

The connection asks Shield for this app's network, for decryption only when the person agrees each
time (`upon_request`, unless the app chooses `auto`), and for `credits.aleo` plus every program of
this app that the network's table lists as deployed. Today that is `credits.aleo` alone.

## The write path, step by step

`sendWrite(deps, request)`, or `useWrite().send(request)` in a page. A request is:

```ts
{ program: "kalux_names_v1", function: "register", inputs: ["1234field", "1u8", "3u8"], fee: "private", touches: [] }
```

1. **The request on its own.** The program is one of this app's (`ProgramName`). The function is
   in that program's function table. Every program the call touches (the program, what the table
   lists for the function, and `touches`) is present in this network's program table. The number
   of inputs matches. Each input parses as an Aleo value, carries no visibility suffix, is
   written in the one-line form `@kalux/chain`'s `formatValue` writes, and has the shape the
   function takes (literal type, array length, struct members in order). The fee is `public` or
   `private`.
2. **The wallet.** Shield is connected, on this app's network.
3. **The pinned-edition check.** `@kalux/chain`'s `checkEditions` reads every touched program from
   the explorer, fresh, and compares its edition and the SHA-256 of its text with chain's table.
   Any difference, or any read that fails, refuses the write.
4. **The wallet again.** Still connected, the same account, the same network: step 3 takes time.
5. **Shield.** Only now is Shield asked to prove, sign and send: `executeTransaction` with the
   program's id from the table, the function, the inputs and the fee choice. Shield asks the
   person; nothing is signed unless they approve.
6. **Following.** Shield's handle is followed to a final status. Each round asks Shield (it alone
   knows a transaction that failed before reaching the chain, and it turns its own handle into
   the chain id) and then the explorer, through chain's client, fresh. Waits start at 2 seconds
   and grow by half each round to 15 seconds. After 5 minutes the follow stops.

Steps 1 to 4 never ask the wallet. Every outcome is a typed result, and the promise never rejects.

| Outcome | Meaning |
|---|---|
| `refused` | Nothing was sent; the wallet was not asked. `reason` says why (below). |
| `not_sent` | Shield was asked and said no: `declined` (the person said no) or `program_not_allowed` (Shield was not asked for the program at connect). Nothing was sent. |
| `wallet_error` | Shield failed in another way. Whether anything was sent cannot be told. |
| `accepted` | In a block and accepted. |
| `rejected` | In a block and rejected (the fee is still paid), or Shield reports it rejected. |
| `failed` | Shield reports it failed before reaching the chain (`walletStatus`). |
| `unknown` | No final answer: the time limit passed (`time_limit`), the page stopped waiting (`cancelled`), or something unexpected. The transaction may still land. |

Every outcome after step 4 carries `checked`: the programs whose editions were checked.

### Every refusal reason

| Reason | When |
|---|---|
| `unknown_program` | The program, or a touched program, is not one of this app's. |
| `unknown_function` | The program has no function of that name. A planned program has none yet. |
| `not_in_table` | A program the call touches is not deployed on this network by chain's table (`programs` lists them). Today that is every program. |
| `wrong_input_count` | Too many or too few inputs (`expected`, `found`). |
| `bad_input` | An input is not text, not an Aleo value, out of range, carries a visibility suffix, is not in the one-line form, or has the wrong shape (`index`, `name`, `problem`). |
| `bad_fee_choice` | The fee is neither `public` nor `private`. |
| `not_connected` | Shield is not connected, or disconnected during the check. |
| `wrong_network` | Shield is on another network (`expected`, `found`). |
| `edition_mismatch` | A program on chain is absent, at another edition, or has other text than chain's table pins (`problems`). |
| `edition_unreadable` | The explorer could not be read for every program (`problems`). |
| `account_changed` | The person chose another account in Shield during the check. |
| `cancelled` | The page stopped before Shield was asked. |
| `busy` | `useWrite` only: a write is already in flight. |
| `unexpected` | Something threw that should not have. |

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
  screen. Nothing outside `send*.ts` calls `executeTransaction`, and nothing in the repository
  deploys, reads transaction history, asks for transition view keys or asks Shield to decrypt
  (`boundary.test.ts` reads the repository to hold this).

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

## The fake wallet

`createFakeShield(script)` has the same members as the real adapter. The script sets the ready
state, the address, the network, how each connect ends, what each `executeTransaction`,
`transactionStatus`, `signMessage` and `requestRecords` answers (a value, an error, or never),
and `calls` records every request. `setReadyState`, `moveNetwork`, `dropConnection` and
`changeAccount` play what Shield does on its own. Pass it to `ShieldProvider` as `port`.

## Limits

- No Kalux program is deployed, so today every write is refused as `not_in_table`, and the
  connection asks Shield for `credits.aleo` only.
- The function table lives in this package (`functions.ts`). Rule K-09 says function names come
  from chain's program table; it moves there when chain carries it. A test compares it with each
  program's `main.leo`.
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
