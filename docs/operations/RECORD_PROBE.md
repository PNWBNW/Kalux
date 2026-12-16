# The record probe: spending a record through Shield, once, on testnet

A written procedure, not code. **Joshua sends it himself, from his own testnet account. No
session sends it, and nothing in this repository can.** It costs three or four small testnet
transactions, and one more sent to the account from another account before starting.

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

The hand-off (`docs/architecture/HANDOFF.md`, part 14, question 4) needs four more things seen
before `kalux_reviews_v1` is deployed, steps 9 to 12:

- **(a) Two records in one call** (step 9). `accept_extended` spends an offer and a slip together,
  and Kalux's write path sends up to two records in one call (slice H6). Probed with `join` of
  `credits.aleo`, which spends two private credits records, with a private fee from a third. If
  Shield cannot, no offer can be accepted past its first deadline.
- **(b) The sender and the transaction** (step 10): whether a record Shield lists carries its
  sender (the account that made it), a transaction id or a transition id, for a record another
  account sent. Part 8 of the hand-off forbids a partner app from reading a record's sender
  "where the wallet offers it"; this says whether it does.
- **(c) The narrow grant** (step 12): whether Shield keeps an app to a `recordAccess` grant that
  names records and members and leaves `$sender` out, the grant part 8 has a partner ask for.
  Where Shield does not, a partner app is given every record of the reviews program (part 14,
  question 9).
- **(d) The form of a record** (step 11) as Shield returns it, so part 8's fixture can be written
  in that form.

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
  Shield offers; this document does not know Shield's screens. Steps 1 to 7 leave three (the
  1,000 microcredits, the rest of the spent record, and the rest of the record that paid the fee),
  which is what step 9 needs: two to join and a third, the largest, for its private fee.
- **One private credits record that another account sent to this one**, for step 10: for
  example 0.001 credit by `transfer_private` from a second account of his own, sent before
  starting. A record the account sent itself names itself as sender, which does not answer the
  question.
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

Steps 9 to 12 are the hand-off's (part 14, question 4). Type them in the same console, after
step 7: they use `shield`, `address` and `said` from the steps before.

**9. Two records in one call, with a private fee from a third (question 4a).** `join` of
`credits.aleo` spends two private records of the account and makes one holding their sum. The
two smallest are joined, so the largest is left for the fee:

```js
const unspentNow = (list) => list.filter((r) => r.spent === false || String(r.status).toLowerCase() === "unspent");
const amount = (r) => BigInt(/microcredits:\s*(\d+)u64/.exec(r.recordPlaintext ?? "")?.[1] ?? "0");
const ready = unspentNow(await shield.requestRecords("credits.aleo", true));
ready.length;
const [one, two] = [...ready].sort((a, b) => (amount(a) < amount(b) ? -1 : amount(a) > amount(b) ? 1 : 0));
const joined = await shield.executeTransaction({ network: "testnet", program: "credits.aleo", function: "join", inputs: [one.recordPlaintext, two.recordPlaintext], privateFee: true }).then((ok) => ok, (error) => (console.log([error?.name, said(error)]), null));
joined;
```

`ready.length` must be 3 or more; if it is less, stop and get private credits first. Shield opens
its prompt: note what it shows, as in step 4 (does it show two records, the fee, private or not,
who pays), then approve. If `joined` is `null`, write down the error's name and message as
printed and stop: that is the answer to question 4a. Otherwise follow it as in step 5, and on the
explorer look for: accepted; one transition, `credits.aleo` `join`, with two record inputs; and a
fee of `fee_private`. Then:

```js
const afterJoin = await shield.requestRecords("credits.aleo", true);
[one, two].map((r) => afterJoin.filter((a) => a.recordPlaintext === r.recordPlaintext).map((a) => [a.spent, a.status]));
unspentNow(afterJoin).some((a) => amount(a) === amount(one) + amount(two));
```

The first line prints the spent mark of each joined record; the second whether a new unspent
record holds their sum (`true` expected). Neither prints an amount.

**10. The sender and the transaction on a listed record (question 4b).**

```js
const listedNow = await shield.requestRecords("credits.aleo", true);
const keysOf = (o, at = "") => Object.entries(o ?? {}).flatMap(([k, v]) => (v && typeof v === "object" && !Array.isArray(v) ? [at + k, ...keysOf(v, `${at}${k}.`)] : [at + k]));
const at = (o, path) => path.split(".").reduce((x, k) => x?.[k], o);
const meta = /sender|signer|transaction|transition|tx|commitment|tag|index|height|block/i;
const kindOf = (v) => (typeof v !== "string" ? typeof v : /^aleo1[a-z0-9]{58}$/.test(v) ? (v === address ? "this account" : "another account") : /^at1/.test(v) ? "a transaction id" : /^au1/.test(v) ? "a transition id" : "other text");
[...new Set(listedNow.flatMap((r) => keysOf(r)))];
[...new Set(listedNow.flatMap((r) => keysOf(r).filter((k) => meta.test(k)).map((k) => `${k}: ${kindOf(at(r, k))}`)))];
listedNow.some((r) => /sender/i.test(r.recordPlaintext ?? ""));
```

The first list is every member name Shield gives a record, nested ones with a dot (step 2 printed
the top level only). The second gives, for each name that could be a sender, a transaction, a
transition or a place on chain, what kind of value it holds (an account, this one or another; a
transaction id; a transition id; other text), never the value. The last line says whether the
plaintext itself names a sender. For the record another account sent, "another account" beside a
name means Shield hands an app that record's sender.

**11. The form of a record as Shield returns it (question 4d).**

```js
const shape = (text) => text.replace(/aleo1[a-z0-9]{58}/g, "<address>").replace(/-?\d+(u8|u16|u32|u64|u128|i8|i16|i32|i64|i128|field|group|scalar)\b/g, "<$1>");
const keep = new Set(["programName", "recordName", "spent", "status"]);
const mask = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, keep.has(k) ? v : v && typeof v === "object" && !Array.isArray(v) ? mask(v) : `<${Array.isArray(v) ? "list" : typeof v}>`]));
const sample = listedNow.find((r) => typeof r.recordPlaintext === "string");
JSON.stringify(shape(sample.recordPlaintext));
JSON.stringify(mask(sample));
```

The first line prints the plaintext with every address and every number replaced by its type:
its layout, line breaks (`\n`), indentation, member order and visibilities, and no value. The
second prints the listed object with every value but the program, the name and the spent mark
replaced by its type. Both may be copied as printed; check that neither shows an `aleo1`, an
`at1` or a number before copying.

**12. Whether Shield keeps an app to a narrow grant (question 4c).** Connect again with a
`recordAccess` grant (the pinned adapter's `ConnectOptions`, passed as the fourth argument), read
the records, and see what comes back. Each block disconnects first.

```js
const tryGrant = async (recordAccess) => {
  await shield.disconnect();
  const linked = await shield.connect("testnet", "DECRYPT_UPON_REQUEST", ["credits.aleo"], { recordAccess }).then(() => true, (error) => (console.log([error?.name, said(error)]), false));
  if (!linked) return "connect refused";
  const got = await shield.requestRecords("credits.aleo", true).then((list) => list, (error) => (console.log([error?.name, said(error)]), null));
  if (got === null) return "refused";
  return { records: got.length, names: [...new Set(got.flatMap((r) => keysOf(r)))], metadata: [...new Set(got.flatMap((r) => keysOf(r).filter((k) => meta.test(k))))], amountShown: got.some((r) => /microcredits/.test(JSON.stringify(r))) };
};
const named = (fields) => ({ level: "byProgram", programs: [{ program: "credits.aleo", records: [{ recordname: "credits", fields: fields.map((name) => ({ name })) }] }] });
const owner = await tryGrant(named(["$owner"]));
owner;
const partnerLike = await tryGrant(named(["$owner", "microcredits"]));
partnerLike;
const otherRecord = await tryGrant({ level: "byProgram", programs: [{ program: "credits.aleo", records: [{ recordname: "no_such_record", fields: [{ name: "$owner" }] }] }] });
otherRecord;
const none = await tryGrant({ level: "none" });
none;
```

Each connect opens Shield's prompt: note whether it shows the grant (the record and the members
named) and whether Shield refuses the connect (`"connect refused"`, with the error's name and
message in the console). What each line should show if Shield keeps to the grant:

- `owner`, a grant naming the owner only: no `microcredits` anywhere (`amountShown: false`), and
  no sender, transaction or transition among the names.
- `partnerLike`, the owner and the amount and nothing else, as part 8's grant names its members
  and leaves `$sender` out: `amountShown: true`, and still no sender, transaction or transition.
- `otherRecord`, a grant naming only a record `credits.aleo` does not have: no record
  (`records: 0` or `"refused"`). `credits.aleo` has one kind of record, so this is how the probe
  sees whether Shield keeps to the records a grant names.
- `none`: no record, or `"refused"`.

**13. Disconnect.**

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

The hand-off's steps decide these before `kalux_reviews_v1` is deployed (part 14 of
`docs/architecture/HANDOFF.md`):

| # | Must show | If not |
|---|---|---|
| 6 | Step 9 gave a handle and ended accepted, with one `join` of two record inputs and `fee_private`; both joined records read as spent and one new record holds their sum | No offer can be accepted past its first deadline: `accept_extended` cannot be sent through Shield. Joshua decides before the one deployment whether the offer's shape changes (part 14, the note after question 9) |
| 7 | Step 10 written down, whatever it shows | Nothing waits on yes or no. If Shield hands an app a record's sender, a transaction id or a transition id, part 8 says so as a fact and part 10's table of who sees what is checked against it |
| 8 | Step 12: `owner` and `partnerLike` show no member beyond those named and no sender, transaction or transition; `otherRecord` and `none` give no record | Shield does not keep an app to the grant: a partner app is given every record of the reviews program in the account it reads (part 8), and question 9 (where the hand-off records live) is answered knowing it |
| 9 | Step 11 printed both lines | Part 8's fixture is written in Shield's form; if the form is not the one `checkRecordText` reads (row 5), that is changed first |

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
| Step 9: `ready.length`; what the prompt showed; a handle, or the error's name and message | |
| Step 9: status words, final status, transaction id; one `join` with two record inputs; `fee_private` or `fee_public`, and who paid | |
| Step 9: the spent marks of the two joined records, and whether a record holds their sum | |
| Step 10: the member names, and each sender, transaction or transition name with its kind | |
| Step 10: whether the plaintext names a sender | |
| Step 11: the two lines as printed | |
| Step 12: what each connect prompt showed, and the four results (`owner`, `partnerLike`, `otherRecord`, `none`) | |
