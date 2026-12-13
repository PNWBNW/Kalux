# scripts/deploy

What the admin's launch needs that is not a program: today, the reservation batches and the
check that they are on chain.

Nothing here takes a key, and nothing here sends a transaction. The batch file is input for the
admin's workflow, which is not built yet and will live in `.github/workflows/`. The only network
access in this folder is the checker's, and it only reads public data from the explorer.

Nothing is deployed. No batch has been sent.

## What is here

| File | What it holds |
|---|---|
| `reservation_batches.mjs` | The command that writes or checks the batch file and its manifest |
| `check_reserved.mjs` | The command that reads the chain for the keys of chosen batches and reports the missing ones |
| `batch_file.ts` | The batch file's format: write, read, check. No files, no clock, no network |
| `reserved_check.ts` | The checker: pages, retry, the verdict. Reads through the explorer client it is given |
| `cli.ts` | Both commands as functions of their arguments and an `Io` (files, output, clock, fetch) |
| `node_io.ts` | The real `Io`: the disk, standard output, the clock, the global fetch |
| `ts.mjs` | Runs the TypeScript here, and the packages it imports, under plain Node |

The names and their order come from `packages/core` (`appReservationBatches`,
`docs/policy/RESERVED_NAMES.md`). Each name's key, the input of a call, the program's id and the explorer
client come from `packages/chain`. No program or function name is written in this folder.

The tests are in `packages/chain/src/programs/reservation_scripts.test.ts`, where the scripted
explorer is; `pnpm test` runs them and `pnpm typecheck` reads these files through them. CI does
not yet run the two commands themselves under Node.

## Before running

`pnpm install --frozen-lockfile`, and Node 22.15 or newer. The commands run the TypeScript
directly: `ts.mjs` has Node turn each `.ts` file into JavaScript with its own
`stripTypeScriptTypes`, with no type check. Node prints one line on standard error saying that
function is experimental. It is, and the line is left to show.

## The batch file

```
node scripts/deploy/reservation_batches.mjs                    # print the counts and the SHA-256
node scripts/deploy/reservation_batches.mjs --out <folder>     # write the two files there
node scripts/deploy/reservation_batches.mjs --verify <file>    # check a file written earlier
```

`--expect <sha256>` makes any of the three fail unless the batch file has that SHA-256.

It writes two files:

- `reservation_batches.txt`: one line per call of `reserve_many`, in the order the admin sends
  them. Line N is batch N, and is exactly the one input of that call as `reserveManyInputs`
  writes it: an array of 16 field literals, the keys of the batch's names, then `0field` in every
  slot left over. ASCII, one line feed after each line, nothing else. So line N can be handed to
  the program as it is.
- `reservation_batches.manifest.json`: the batch file's SHA-256, the counts, and for each batch
  number its names and their keys. For a reader; the batch file is what is sent.

Today that is 13,678 names in 855 batches (854 of 16 and a last one of 14), the app's own 52 words
first, so they fill batches 1 to 3 and the first four slots of batch 4.

Both files depend only on the list and on each name's key: no date, no machine name, no random
number. Written twice from one checkout they are the same bytes, and the command prints the
SHA-256 of each. The SHA-256 of the batch file is the one to write in the pull request that
reviews the list, and to hand back with `--expect` when the file is used. It changes whenever the
reserved list changes.

`--verify` reads a batch file strictly (any other way of writing the same keys is refused), checks
it against `--expect` and against the manifest beside it when there is one (the same SHA-256, the
same keys, and each name's key computed again), and then against the file this checkout writes.

## The checker

```
node scripts/deploy/check_reserved.mjs                          # every batch this checkout writes
node scripts/deploy/check_reserved.mjs --batches 1-200,305      # chosen batches
node scripts/deploy/check_reserved.mjs --file <file> --expect <sha256> --report <file>
```

With `--file`, the file must be the one this checkout writes, or `--expect` must name its
SHA-256. Without either, a well-formed file that is cut short, out of date or made by hand is
refused (`could not check`), so it can never read as done for whatever it happens to hold.

Other options: `--manifest <file>`, `--network testnet|mainnet` (testnet unless told), `--page <n>`
(batches read at a time, 4 unless told), `--rounds <n>` (3 unless told). `--help` lists them.

For each key of the chosen batches it reads `reserved`, and for a key not there `reserved_for` and
then `owner_of`. A key is:

| State | Meaning | Missing? |
|---|---|---|
| reserved | The admin's reservation holds | No |
| kept for one account | `reserve_for` named the one account that may register it | No |
| held by an account | An account holds the name and the reservation does not | Not resendable; blocks done |
| none of these | Anyone may register it once registration is open | Yes: send its batch again |

Sending a batch again is harmless: a key already reserved stays reserved, and a kept or held key
is skipped (`programs/README.md`).

A held key cannot come about before registration opens: registering needs registration open,
and the admin's own claim keeps the reservation, so that name reads as reserved. After it opens,
a held key means an account registered a name on the list that was never reserved. Either way
the checker prints "held by an account, not by the reservation: look before opening
registration" and the verdict is `missing`, never `done`, though there is nothing to send again.

It reads a page of batches at a time. The explorer client tries each request up to four times,
waits as long as the explorer asks, and pauses after many failures in a row; the checker then
asks a page's failed reads again, up to `--rounds` rounds, with a growing wait between them.

It prints the counts, the batches with a missing key (`resend: 17,204-206`, in the form
`--batches` takes), and one verdict. `--report` writes the same as JSON.

| Verdict | Exit code | Meaning |
|---|---|---|
| `done` | 0 | Every chosen key was read, and none is missing or held |
| `missing` | 1 | Every chosen key was read, and some are missing or held |
| `could not check` | 2 | A key could not be read, no key was chosen, or the batch file failed its check. Never treat this as done |

The check stops at the first page it cannot finish and reports what it had read.

What it does not do, and what to know before running it:

- It reads one explorer, the one `packages/chain` names for the network, and believes what it
  answers. It cannot read a local devnode: `packages/chain` knows testnet and mainnet only.
- Every request names the program's id and one key. The explorer's operator sees them with the
  caller's IP address. Run it only after `kalux_names_v1` is deployed: before that, a request
  tells the operator a program id nobody has deployed yet, and can only be answered "could not
  check".
- It reads the program by its id whether or not `packages/chain`'s table lists it as deployed
  (`readReservationState`), because the list goes in before any build records the deployment. It
  does not check the program's edition or text.
- A first check of every batch on a chain where nothing is reserved makes three requests a key,
  41,034 in all. Choose batches with `--batches` while the list is going in.
