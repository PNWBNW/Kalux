# The record probe: spending a record through Shield, once, on testnet

A written procedure, not code. **Joshua sends it himself, from his own testnet account. No
session sends it, and nothing in this repository can.** It costs one or two small testnet
transactions.

## Why

Kalux's write path can now take a record as an input (`packages/wallet/README.md`, "Spending a record"). No Kalux
program that takes a record is deployed, so that path has only met the fake wallet. Before
`kalux_reviews_v1` is deployed (decision 18 in `docs/plan/PLAN.md`), three things have to be seen with the
real Shield:

1. Shield takes a record's **plaintext, as text**, as the input of a function that spends it.
2. With the fee asked for as **private**, the fee on chain is private, beside a record input.
3. A record is spent **once**, and what Shield answers for a second try is known.

The probe uses a function that is already deployed and takes a record: `transfer_private` of
`credits.aleo`, sending a tiny amount from the account to itself. Kalux's connection already asks
Shield for `credits.aleo`.

## What it probes, and what it does not

Kalux's own write path cannot send this: it sends only to Kalux's programs, and `credits.aleo` is
not one. So the probe speaks to Shield directly, from the browser's console, with the same four
things the write path hands Shield for any write: the program id, the function, the inputs as
text, and whether the fee is private. The pinned adapter passes those through unchanged and adds
the network.

It therefore shows what **Shield** does with a record input. Kalux's side (the checks before
Shield is asked) is covered by `packages/wallet/src/record_input.test.ts`. It does not show anything about a
Kalux program.

## Before starting

- Shield (the browser extension) set to **testnet**, on the account to use.
- **Two unspent private credits records** in that account, each worth more than the fee Shield
  quotes: one to spend, and another for the private fee. One record cannot be both the input and
  the fee. If the account holds fewer, get private credits into it first, by whatever means
  Shield offers; this document does not know Shield's screens.
- A page where Shield is present: Kalux run locally (`pnpm dev`) is the natural one. In the
  console, `typeof window.shield` must answer `"object"`.
- **Never copy a record's plaintext out of the console**, into a chat, a pull request or a file.
  It shows the account and its balance. Write down only what the table at the end asks for: yes
  or no, names of members, error names and messages, and the transaction id.

## Steps

Each block is typed into the browser's console on that page.

**1. Connect.**

```js
const shield = window.shield;
const { address } = await shield.connect("testnet", "DECRYPT_UPON_REQUEST", ["credits.aleo"]);
```

Shield asks to connect. Note whether it lists `credits.aleo`.

**2. Read the records.**

```js
const all = await shield.requestRecords("credits.aleo", true);
all.length;
[...new Set(all.flatMap((r) => Object.keys(r)))];
```

Note whether Shield asked before handing them over, and write down the member names the last
line prints. Kalux reads `programName`, `recordName`, `recordPlaintext` and `spent` (or
`status`): the write path refuses a record whose `programName` is not the program called or whose
`recordName` is not the record the function takes, before Shield is asked. If Shield uses other
names, `checkRecordInput` in `packages/wallet/src/inputs.ts` and `spendableRecords` in `packages/wallet/src/records.ts` have to
change before any page relies on them.

**3. Pick the record to spend.**

```js
const unspent = all.filter((r) => r.spent === false || String(r.status).toLowerCase() === "unspent");
unspent.length;
const record = unspent[0].recordPlaintext;
[unspent[0].programName, unspent[0].recordName];
[typeof record, record.includes("\n"), /_nonce:\s*\d+group\.public/.test(record), /_version:/.test(record), /owner:\s*aleo1[a-z0-9]+\.private/.test(record)];
```

`unspent.length` must be 2 or more. The second line prints what Shield says of the record: its
program and its name, expected `"credits.aleo"` and `"credits"` (Kalux compares the first with
the program's id, `<name>.aleo`, and the second with the record's name letter for letter). The
last line prints five answers without printing the record: that the plaintext is text, whether it has line breaks, that it ends with a public nonce,
whether it carries a version, and that its owner is private. Kalux's check
(`checkRecordText`) expects text, a private owner and a public nonce; if any of those three is
`false`, stop and write it down.

**4. Spend it.** 1,000 microcredits (0.001 credit) to the same account, fee private:

```js
const said = (error) => (/_nonce|owner|\.private|\.public|microcredits|aleo1|\{/.test(String(error?.message)) ? "(names the record, not copied)" : error?.message);
const sent = await shield.executeTransaction({ network: "testnet", program: "credits.aleo", function: "transfer_private", inputs: [record, address, "1000u64"], privateFee: true }).then((ok) => ok, (error) => (console.log([error?.name, said(error)]), null));
sent;
```

Shield opens its prompt. Before approving, note what the prompt shows: the program and function,
whether it shows the record or the amount, the fee and whether the fee is said to be private, and
whether Shield says it pays the fee itself. Then approve. If Shield refuses or fails here, `sent`
is `null` and the console shows the error's name and its message, or "(names the record, not
copied)" in place of a message that may repeat the record: write down what it shows and stop.
That is the answer to question 1.

**5. Follow it.**

```js
await shield.transactionStatus(sent.transactionId);
```

Repeat until the status is final. Note the status words Shield uses on the way, and the chain's
transaction id (`at1...`) once Shield gives it. Then read the transaction from the explorer
Kalux uses:

```
https://api.explorer.provable.com/v2/testnet/transaction/confirmed/<the at1... id>
```

Look for: the status is accepted; the transfer names `credits.aleo` and `transfer_private`; and
in the fee part, whether the function is `fee_private` or `fee_public`. With `fee_public`, note
whether the paying account is this account or another (Shield paying the fee itself).

**6. Read the records again.**

```js
const after = await shield.requestRecords("credits.aleo", true);
after.filter((r) => r.recordPlaintext === record).map((r) => [r.spent, r.status]);
after.length - all.length;
```

Note whether the spent record now reads as spent, how long after the transaction was accepted
that took, and how many records were added (the transfer makes two, the 1,000 microcredits and
the rest; a private fee makes one more, what is left of the record that paid it).

**7. Try to spend the same record again.** The same line as step 4, with the same `record`:

```js
await shield.executeTransaction({ network: "testnet", program: "credits.aleo", function: "transfer_private", inputs: [record, address, "1000u64"], privateFee: true }).then((ok) => ["a handle", ok], (error) => [error?.name, said(error)]);
```

This must not go through. Note **where** it stops: before Shield's prompt, after approval while
Shield proves, or with a handle whose status later reads failed or rejected (follow it as in
step 5). Note the error's name and the message as printed: "(names the record, not copied)"
stands for a message that may repeat the record. If a prompt opens, approving it is part of the
probe. If this second spend is accepted on chain, stop everything and report it.

**8. Optional: the same on a phone.** A private fee through Shield's prover has failed on Android
before. If customers are expected to accept offers and write reviews from the Shield phone app,
repeat steps 1 to 5 in Shield's own browser on the phone, with a second pair of records.

**9. Disconnect.**

```js
await shield.disconnect();
```

## What the probe must show

For the record path to be taken as working, and for `kalux_reviews_v1` to go in the one
deployment:

| # | Must show | If not |
|---|---|---|
| 1 | Step 4 gave a handle and step 5 ended accepted: Shield took the record's plaintext as text, as it was handed out | The record path does not work as built. The pinned adapter also describes an input that asks Shield to pick the record itself; that would be the next thing to try, in a new slice |
| 2 | The fee in step 5 is `fee_private` | With `fee_public` paid by this account: the private-fee-only rule cannot be kept on that device, and a spend there would name the account. With a fee paid by Shield: the question is not answered; repeat on a call Shield does not pay for |
| 3 | After step 6 the record reads as spent, and step 7 did not go through | A second spend accepted on chain would be a fault far beyond Kalux; report it. A record that never reads as spent means the app must not trust Shield's mark and must follow its own sends |
| 4 | The members step 2 printed include `programName`, `recordName`, `recordPlaintext` and `spent` or `status`, and step 3 printed `"credits.aleo"` and `"credits"` | `checkRecordInput` and `spendableRecords` are changed to the names and values Shield uses, before any page relies on them |
| 5 | Step 3 printed `"string"`, a public nonce and a private owner | `checkRecordText` is changed to what Shield hands out, before any page relies on it |

Also worth writing down, though nothing waits on it: what Shield's prompt showed for the record
(Kalux's pages must not promise more than that), whether Shield asked before handing out
plaintexts each time, the status words in step 5, and how step 7 failed (it decides what a page
says when a record was already spent).

## What to send back

Fill this in and put it in the pull request or the plan. Nothing in it is secret; the transaction
id is public. An error message that shows a record's contents is not copied; write down only that
it did. Shield or the page may print the same error in full elsewhere in the console: do not
copy those lines either.

| Question | Answer |
|---|---|
| Shield version, browser, computer or phone | |
| Step 1: did the connect prompt list `credits.aleo`? | |
| Step 2: member names printed | |
| Step 2: did Shield ask before handing out plaintexts? | |
| Step 3: the program and record name Shield gave, and the five answers | |
| Step 4: what the prompt showed (program, function, record, amount, fee, private or not, who pays) | |
| Step 4: a handle, or the error's name and message | |
| Step 5: status words seen, final status, transaction id | |
| Step 5: `fee_private` or `fee_public`, and who paid | |
| Step 6: spent mark, how long it took, records added | |
| Step 7: where it stopped, the error's name and message | |
| Step 8, if done: the same answers for the phone | |
