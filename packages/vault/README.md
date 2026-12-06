# @kalux/vault

The encrypted account store. Everything Kalux knows about a person on a device lives here, sealed,
in the browser's IndexedDB. There is no server account: nothing is sent or checked anywhere else,
and a lost passphrase is replaced only with the recovery key, if one was made.

- No runtime dependency. The cipher work is the browser's WebCrypto; storage is IndexedDB.
- No network (rule K-08). Nothing in `src/` names `fetch`, `XMLHttpRequest`, `WebSocket`,
  `localStorage` or `sessionStorage`; `src/boundary.test.ts` reads the source to prove it.
- The only place in Kalux that opens IndexedDB (rule K-07), in one file: `src/store_indexeddb.ts`.
- Everything public is exported from `src/index.ts`. The package's `exports` map offers nothing
  else, so the modules that handle keys cannot be imported from outside.

## The scheme in one paragraph

Each account has one random AES-256-GCM **data key**. The data key seals the account's data. The
person's **unlock secret** (their username and passphrase together) never seals data: stretched with
PBKDF2-SHA256, it only **wraps** the data key. A recovery key, and later a wallet unlock, each add
another wrapped copy of the same data key. These copies are the **key slots**. Changing a
passphrase or adding a slot wraps 32 bytes again and seals no data again. The data key never
leaves this package in plaintext and is never stored unwrapped, with one exception the person
chooses: "stay logged in".

## Names

| What | Value |
|---|---|
| IndexedDB database | `kalux` (version 1) |
| Format tag, first line of every ciphertext's associated data | `kalux-vault`, then `v1` |
| Account id (vault id) prefix | `kalux:acct:v1:` |
| Unlock secret prefix | `kalux:secret:v1` |
| Saved-account file | extension `.kalux`, format `kalux-account`, version 1 |

## The construction, in order

### 1. Who the account is

1. **Username.** What the person types is normalised: Unicode NFKC, trimmed, lower-cased, NFKC
   again. A username is 3 to 32 letters, combining marks, digits, dots, dashes or underscores; an
   email address (up to 254 characters) is accepted too. Refused anywhere inside it: control
   characters, format characters, line separators, everything Unicode says to ignore when drawing
   (zero-width characters, fillers, every variation selector), and code points that are no
   character (private use, unassigned, half of a surrogate pair). So a username cannot differ
   from another only by something that draws nothing. Letters of different scripts that look
   alike (a Latin `a` and a Cyrillic one) are different letters and give different accounts;
   nothing here folds them together.
2. **Role.** `worker`, `business` or `customer`. Anything else is refused with `BAD_VALUE`
   before an id is made.
3. **Vault id.** `kalux:acct:v1:` followed by the first 32 hex characters of
   `SHA-256("kalux:acct:v1:" + role + ":" + username)`. A person finds their account by typing the
   username again; no list of usernames is kept.
4. **Unlock secret.** The text `kalux:secret:v1`, a newline, the username, a newline, the
   passphrase (NFKC, nothing trimmed). A username cannot hold a newline, so the parts cannot be
   shifted into each other. The passphrase alone opens nothing.

### 2. Creating an account

1. A new passphrase must pass `checkNewPassphrase`: at least 12 characters, a letter and a space or
   symbol, not built on a common password or the username, not one character repeated.
2. A random 256-bit AES-GCM data key is generated.
3. **Passphrase slot.** A random 16-byte salt is drawn.
   `wrapping key = PBKDF2-SHA256(unlock secret, salt, 600,000 rounds)`, an AES-256-GCM key that can
   only wrap and unwrap. The data key is wrapped with it (AES-256-GCM, fresh random 12-byte nonce)
   with the associated data of the slot `passphrase` (below).
4. The data key is unwrapped from that slot again as a **non-extractable** `CryptoKey`. That copy
   is the session's key. The extractable original is dropped.
5. An empty **head** is sealed under the data key (below) with count 1.
6. The account record (the slots) and the head are stored in one IndexedDB transaction, which is
   refused if an account with that id is already there, or if the username already holds an
   account the role rule rules out. The look and the write are that one transaction, so two
   accounts made at the same moment, in one tab or two, cannot both pass.

### 3. What every ciphertext is bound to

Every seal and every wrap is AES-256-GCM with a fresh random 12-byte nonce and a 128-bit tag. The
associated data is these lines joined by a newline:

```
kalux-vault
v1
<vault id>
<purpose>      head | data | slot
<name>         the collection's name (data) or the slot's name (slot); no fifth line for the head
```

Each part is checked against a strict pattern that allows no newline, so two different sets of
parts never give the same bytes. A ciphertext made for one account, one collection, one slot or
one format version does not open as another, and a blob made by any other app does not open at
all: its tag was computed over other associated data.

### 4. The stored shapes

**Account record** (object store `accounts`, keyed by vault id), all in the clear:

```
{ format: "kalux-vault", version: 1, id, rev,
  slots: {
    passphrase: { kdf: { name: "PBKDF2-SHA256", iterations, salt }, wrapped: { nonce, data } },
    recovery?:  { kdf: { name: "HKDF-SHA256", salt }, wrapped: { nonce, data }, createdAt },
    external?:  { "<label>": { kdf: { name: "HKDF-SHA256", salt }, wrapped, createdAt } } } }
```

`rev` goes up by one on every change to the slots. A change is stored only if the record still
has the `rev` that was read, so two changes cannot overwrite each other. It is this device's own
counter and nothing more: it is a whole number from 0 to 2^40, it starts again at 0 after that,
and the `rev` in a saved file is never used.

No key covers the record as a whole. Each slot's wrapped key is authenticated, and a changed salt
or round count gives another wrapping key, so the slot stops opening. `rev`, each slot's
`createdAt`, a label, and which slots are present are plain values that anyone who can write to
storage can change. A record whose shape this app does not read (see "An account record that
cannot be read") is treated as no account by unlock.

**Rows** (object store `blobs`, keyed by `<vault id>/<row>`): `{ row, v: 1, nonce, data }` with
the nonce and ciphertext as bytes. One row is the head (`row: "head"`). Each other row is one
collection, under a random 32-hex-character row id.

**Head**, sealed under the data key with the `head` associated data. Its plaintext is JSON:

```
{ seq, username, role, collections: [[name, row id, nonce of its current ciphertext, kind], ...] }
```

`seq` goes up by one with every write. `kind` is `json` or `bytes`.

**Collection**, sealed under the data key with the `data` associated data and its own name. The
plaintext is the UTF-8 JSON text of the value, or the raw bytes.

### 5. Reading

1. The head row is read and opened. Its username and role must hash to the vault id it is stored
   under.
2. The collection's row is read together with the head row. If the head moved in between, the read
   starts again after a short random pause.
3. The row must exist and carry exactly the nonce the head names, then it must open under the
   data key with that collection's associated data.

### 6. Writing

Every write is a transaction, including a single `write`:

1. Under the account's lock (a queue in this tab, plus the browser's Web Locks across tabs where it
   has them), the head is read and checked.
2. The caller's function runs over the current values and stages its changes.
3. Each changed collection is sealed with a fresh nonce. A new head is sealed, naming the new
   nonces, with `seq` one higher.
4. The changed rows, the removed rows and the new head are stored in **one IndexedDB transaction**,
   and only if the stored head still has the nonce read in step 1. The browser applies a
   transaction whole or not at all, so a crash or a full disk leaves what was there before.
5. If the head had moved (another tab without Web Locks), nothing is stored and the write starts
   again from the new head, up to 16 times with a short random pause, then fails with `BUSY`. Two
   writes that race both land; neither undoes the other.

The caller's function in step 2 has 30 seconds. After that the transaction is given up with
`TIMED_OUT` and nothing of it is stored. This is what happens to a function that waits on one of
the session's own write methods (`write`, `update`, `remove`, `transaction`): those wait for the
transaction they were called from, so the wait could never end. Inside a transaction, write
through the `tx` it was given.

### 7. Recovery key and added slots

- **Recovery key.** 16 random bytes and one check byte (the first byte of the SHA-256 of the 16),
  shown once as 28 characters of Crockford base32 in seven groups of four. It is never stored. Its slot holds the data key wrapped under
  `HKDF-SHA256(the 16 bytes, random 16-byte salt, info = the slot's associated data)`, with the
  associated data of the slot `recovery`. Making or removing one takes the passphrase. There is one
  recovery slot: a new key replaces the old, whose code stops working.
- **Reset.** `resetWithRecoveryKey` unwraps the data key from the recovery slot and wraps it under
  a new passphrase. No data is sealed again. A wrong code costs one slow key derivation.
- **Checked before any slot is written.** A reset, a passphrase change and every change to the
  slots first open the account's stored head with the key they are about to wrap. A slot that
  opens but holds some other key (an old record put back in part) is answered with `DAMAGED` and
  nothing is written, so it is never copied over a slot that still works.
- **Added slots** (the extension point for a wallet unlock). `addKeySlot(ctx, credentials, label,
  material)` wraps the data key under `HKDF-SHA256(material, random salt, info)` with the
  associated data of the slot `ext.<label>`. The material is exactly 32 bytes and is not
  stretched, so it must be as unguessable as a key and must be produced again, byte for byte, to
  unlock (`unlockWithKeySlot`). This package takes the bytes and nothing else: it imports no wallet
  code and cannot judge where they came from. At most 8 added slots per account.
- **The session's key cannot be read out.** Every way in (create, unlock, reset, an added slot, a
  saved file, a resumed session) hands the session a non-extractable key, and a session refuses
  to be made with any other (`BAD_VALUE`).

### 8. Stay logged in

Off unless the person ticks it. `rememberSession` stores the session's data key, as the
non-extractable `CryptoKey` it already is, in the object store `session` with the vault id, the
login time and the end time. The end is the login plus 24 hours, never more: resuming keeps the
original login time, and nothing moves the end.

`resumeSession` gives the session back only if all of these hold, and deletes the entry otherwise:
the end equals the login plus 24 hours; the clock reads before the end (at 24 hours exactly it is
over); the clock is not more than 5 minutes behind the login or the last time the entry was used;
the key is a non-extractable AES-256-GCM key; the account is still there and its head opens under
the key. `forgetSession` and `logOut` delete the entry and then look that it went.

These checks catch an entry that has ended or does not agree with itself. They do not catch one
changed with care: the times are plain numbers that no key covers, and whoever can write to this
site's storage can move the login and the end forward together, as often as they like, and keep
the session open (see "What is not protected"). `rememberSession` itself only ever writes the
login plus 24 hours, and refuses a key that could be read out.

Nothing runs while the app is closed, so an ended entry stays in storage until the app is next
opened, and is deleted then. One session is remembered per device; remembering another replaces
it.

### 9. The saved-account file (`.kalux`)

`exportAccount` writes the account exactly as stored, still sealed, as JSON:

```
{ format: "kalux-account", version: 1, account: <the account record>,
  head: { row: "head", v: 1, nonce, data },       bytes as base64
  rows: [ { row, v: 1, nonce, data }, ... ] }
```

`importAccount` checks everything before it writes anything: the format and version; that the
username and role given hash to the file's account id; that the passphrase (or the recovery key)
opens the key slot; that the head opens and belongs to that id; that the file holds exactly the
rows the head names, each with the nonce the head names, each opening as its collection. Then it
stores the whole account in one transaction.

- **The role rule applies**, as when an account is made, and in the same one transaction: a
  business file is refused where the username holds a person's account on this device, and the
  reverse (`ROLE_CONFLICT`).
- **What no key covers is not taken from the file.** The file's `rev` is never used. Opened with
  the passphrase, a passphrase slot made with fewer than 600,000 rounds is made again at 600,000
  before it is stored. Opened with the recovery key there is no passphrase to wrap under, so the
  slot is stored as it came, and the next passphrase change or reset raises it.
- **`replace`.** An account already on the device is refused (`EXISTS`) unless `replace` is set.
  `replace` discards what the device holds for that account. This includes an account the
  file's key does not open: one under another data key, or one that is damaged. It does not
  include an account a newer version of this app wrote, its record or any of its rows: that is
  refused (`NEWER_ON_DEVICE`) whatever the options, after the file's own checks.
- **`acceptOlder`.** When the account on the device opens under the file's key, is in another
  state, and has been written as many times as the file's or more (`seq`), the file is refused
  (`OLDER_THAN_DEVICE`) unless `acceptOlder` is set too. The same state is stored again without
  it.
- **`seq` is a count, not a history.** Take a copy, write three times on the device, write five
  times on another device from the copy: the copy's file has the higher count and replaces the
  device's three writes with `replace` alone. Two copies written apart cannot be told from older
  and newer, and cannot be merged. Before replacing, the app must say that what is on the device
  will be lost.

## Why one sealed blob per collection, not one for the whole account

Each collection is sealed on its own and the head ties them together.

- A write seals and stores only what changed. One blob would mean sealing every message, listing
  and photo again to change one setting, and holding all of it in memory as plaintext to do so.
- Damage is contained: a row that will not open costs one collection, and the error says so.
- Bytes (a photo) are stored as bytes, not as base64 inside JSON.

What separate blobs would otherwise give away or allow, the head closes: a row moved to another
collection or account fails its associated data; a row put back to an older ciphertext has a
nonce the head does not name; a deleted row is still named; collection names are inside the head,
so storage shows random row ids. The cost that remains: how many collections an account has, and
the size of each, can be seen in storage (see below).

Collections are named with 1 to 64 lower-case letters, digits, dots, dashes or underscores. An
account holds at most 2,048, because the head lists them all and is sealed again on every write.

## The role rule

One username holds a person's accounts (a worker and a customer account, under one passphrase or
two) or a business, never a business with either. `roleConflict` says what the rule is;
`createAccount` and `importAccount` enforce it, in the store's own transaction: the write happens
only if none of the accounts that rule it out is stored at that moment. Anything stored under an
account's id counts, readable or not.

This is a **device-local check**. It looks at which accounts exist under that username in this
browser's storage and nowhere else. There is no server, so another device, another browser or a
cleared profile knows nothing of it, and anyone can make the other kind of account there. It
keeps one device tidy; it is not a guarantee about the person.

## An account record that cannot be read

A record stored under an account's id that this app cannot read (changed by hand, cut short, or
written by a newer version) is a state of its own:

- `unlockAccount` answers `NO_MATCH`, as for no account: nothing in the record can check a
  passphrase. The one exception is a record written by a newer version (below).
- `createAccount` answers `ROLE_CONFLICT` with `conflict: "UNREADABLE"`, and `rolesHeld` lists
  the role. Nothing is written over what is there.
- `removeUnreadableAccount(ctx, { username, role })` removes it, so the username can be used
  again. It takes no passphrase because nothing could check one, and it removes only a record
  that does not read: an account a passphrase can still open gets `NOTHING_UNREADABLE`. A record
  that says a newer version wrote it is left alone (`NEWER_VERSION`). The account's rows and
  its remembered session go with it. The wrapped keys were in the record, so nothing but a
  session still open could have read those rows; a saved file is the only way back.
- `importAccount` with `replace` and a saved file of the account is the other way out, and the
  one that keeps the data. Not over a record a newer version wrote: that is refused
  (`NEWER_ON_DEVICE`), with `replace` or without.

### Written by a newer version

A record whose `format` is this app's and whose `version` is a whole number above this one's says
a newer version of this app wrote it. This version cannot read it and never removes or replaces
it. At login it is told apart from no account **only for someone who knows the passphrase**:

1. If the record names the id it is stored under and its passphrase slot still has the shape this
   version reads (`PBKDF2-SHA256`, a 16-byte salt, a wrapped key) at this version's rounds
   (600,000), the unlock secret is derived at those rounds, exactly as for a slot of this version.
   A slot at any other rounds is not tried: its wait would differ from the decoy's, so a wrong
   passphrase on it would show that an account is there. A newer version that changes the rounds
   gets `NO_MATCH` here, like any other slot this version cannot check (step 4).
2. The wrapped key is tried under the slot's associated data with the record's version number in
   the version line, then with this version's (a newer version may have kept the slot as it was).
   AES-GCM checks the tag, so an unwrap that succeeds proves the secret. The key is dropped.
3. If it opened, `unlockAccount` answers `NEWER_VERSION` and `unlockAll` does too, or, when other
   accounts of the username opened, lists the role in `newer`. If it did not, the answer is
   `NO_MATCH`, after the same one derivation a wrong passphrase costs on an account of this version.
4. A newer record with no slot of that shape and those rounds is answered as no account:
   `NO_MATCH`, with the decoy.

A newer version may also leave the account record at this version and write its rows in its own
format. A stored row whose `v` is a whole number above this version's marks the account as a newer
version's too:

- At login, when the passphrase opens a record of this version but the account's head does not
  open, the head row is looked at. If a newer version wrote it, the answer is `NEWER_VERSION`, not
  `DAMAGED`. This comes after the slot opened, so it tells a stranger nothing.
- `importAccount` refuses to put a saved file over an account any of whose rows a newer version
  wrote (`NEWER_ON_DEVICE`), with `replace` or without, as for a newer record.

The record's version alone, which anyone can read from storage, is never used to answer the login
calls. Answering from it would tell whoever types a username that this device holds an account
under it, which is what the one `NO_MATCH` answer is there to keep from the login form. A later
version that wants this one to say "newer version" at login keeps its passphrase slot in the shape
above, at 600,000 rounds, bound to its own version number or to 1.

## What is protected

| Threat | Answer |
|---|---|
| Someone copies the device's storage, or a `.kalux` file | They hold ciphertext and wrapped keys. To read anything they must guess the username and passphrase, at 600,000 PBKDF2 rounds a guess. |
| Storage changed by hand: a flipped bit in a slot's wrapped key, salt or round count, in the head or in a collection | AES-GCM refuses it. Reads fail with `DAMAGED`; a damaged slot is `NO_MATCH`. The record's other fields are not covered (below). |
| A blob moved to another account, another collection or another slot | Refused: the associated data binds all three and the format version. |
| A collection put back to an older ciphertext, or deleted | Refused with `ROLLED_BACK`: the head names the one current nonce. |
| The whole account put back to an older state while a session is open | Refused with `ROLLED_BACK`: the session remembers the highest `seq` it has seen. |
| A file or blob from another app, or from another account | Refused before anything is stored. Tested with a real blob from the bookkeeping app Kalux was built beside. |
| Two tabs, or two writes in one tab, at once | Serialised, and the store's compare-and-write refuses the loser, which starts again. Nothing is lost. |
| A crash or a full disk during a write | The IndexedDB transaction did not commit: the old state stands, whole. |
| A login form telling a stranger which usernames have accounts | `unlockAccount`, `unlockAll`, `changePassphrase`, `deleteAccount` and the recovery-key calls give one answer, `NO_MATCH`, for a wrong passphrase, a wrong username, a wrong role and no such account, at about the cost of one key derivation each (a decoy runs when there was nothing to try). `DAMAGED` and `NEWER_VERSION` come only after the secret opened the key slot. This covers that answer and its timing only (below). |
| A recovery slot that opens but holds another key, used to reset the passphrase | Refused with `DAMAGED` before anything is written; the passphrase slot stays as it was. |
| App code, or a file, asking for fewer key-derivation rounds | Not possible through the public API: `vaultContext` takes no round count, every new slot is made with 600,000, and a passphrase file with fewer is raised on the way in. |
| A page script reading the remembered key, or an open session's | The key is non-extractable: `exportKey` and `wrapKey` refuse it. A session cannot be made with a key that is not. |
| A doctored record asking for billions of key-derivation rounds | Refused above 6,000,000 before any round runs. |

## What is not protected

Said plainly, because a page must never claim a protection that is not built (rule K-04).

- **A device or browser profile in someone else's hands while "stay logged in" is on.** The
  account is as good as unlocked until the 24 hours end. Non-extractable stops a script reading
  the key out; it is not encryption at rest. The browser writes the key's bytes into its own
  profile files, so someone who copies the profile can open the account, on another machine and
  after the 24 hours too: the limit is enforced by this app's code and the device's clock, not by
  the key. The bytes can also stay on disk after Log out until the browser tidies its files.
- **A malicious browser extension, or any script running in the page** (an injected script, a
  compromised dependency of the app). While the account is open it can read whatever the app
  reads, call this package's functions, use the key to decrypt without extracting it, and watch
  the passphrase being typed. The vault cannot tell it from the app.
- **A keylogger or other malware on the device**, or someone watching the screen. It gets the
  username and passphrase, and with a copy of storage, everything.
- **Offline guessing.** A copy of storage or a `.kalux` file can be guessed at with no lockout and
  no limit but the cost of PBKDF2. A weak passphrase falls. The rules and the meter push toward a
  strong one; they cannot make one.
- **The whole account put back to an older copy while no session is open.** Nothing outside the
  stored data remembers what was newest, so the next unlock accepts it. This includes the account
  record: an old record put back brings back an old passphrase or a removed recovery key.
- **The account record's plain fields.** `rev`, each slot's `createdAt`, a slot's label and which
  slots are present are not authenticated. Someone who can write to storage can remove a slot
  (the recovery key stops working), change a date a settings page shows, or make the record
  unreadable so the account no longer unlocks. They cannot make a slot open under a secret it
  was not wrapped under.
- **Whether a username has an account on this device.** The login calls give one answer; other
  things do not. `createAccount` says `ROLE_CONFLICT`, `rolesHeld` answers at once, storage shows
  the account ids, and `unlockWithKeySlot` runs no decoy on a miss (its material is 32 random
  bytes that cannot be guessed at, so there is no guessing to slow). The decoy runs 600,000
  rounds; a slot stored with another count (more, or fewer in a file opened with its recovery
  key) takes a different time from a miss, which shows that an account is there. For a record a newer
  version wrote, a wrong passphrase tries the wrapped key twice (two AES-GCM unwraps of 48 bytes)
  where a slot of this version tries it once: microseconds beside the derivation, but not none.
- **A saved file opened with `replace`.** What the device held for that account is gone. The
  guard is a count of writes, which cannot tell two copies written apart from older and newer
  (section 9).
- **A passphrase change does not change the data key.** Someone who copied storage before the
  change and knows the old passphrase can open their copy, and if they can also write the old
  record back to the device, the old passphrase opens the current data. The same holds for a
  recovery key that was replaced or removed. Protecting against that takes a new account and
  moving the data.
- **Deletion.** A removed collection, account or remembered session is deleted from IndexedDB;
  the browser may keep the bytes on disk until it compacts its files.
- **What storage shows without any key:** that an account exists and its vault id (a hash of role
  and username, which a guesser can test names against); the slots it has, their labels and when
  they were made; the PBKDF2 rounds and salts; how many collections there are, the size of each
  to the byte, and which rows changed between two copies; whether a session is remembered, for
  which account, since when and when it was last used.
- **The clock.** The 24 hours are measured on the device's clock. A clock set back by more than
  5 minutes behind the last use ends the session, but a clock held still, or set back before the
  app next records a use, stretches it.
- **A remembered session whose stored times were changed.** The login and end times are plain
  numbers beside the key. Whoever can write to this site's storage can move both forward
  together and keep the session open for as long as they keep doing it. The check that the end
  is the login plus 24 hours catches an entry where only one was changed, and nothing more. No
  check could do better: whoever can change the entry can also use the key in it.
- **Loss.** The browser may clear a site's storage when space is short unless persistence was
  granted (`requestPersistence`), and people clear their own. A `.kalux` file kept somewhere else
  is the only backup. A lost passphrase with no recovery key cannot be replaced by anyone.
- **Plaintext in memory.** Values are plaintext while the app uses them, and JavaScript cannot
  wipe strings. Locking drops the key; it does not scrub what was already read.
- **The role rule**, beyond this device (above).

## Public API

All from `@kalux/vault`. Expected outcomes are typed results (`{ ok: true, ... }` or
`{ ok: false, reason }`); a thrown `VaultError` (with a `code`) means the stored data or the call
itself is wrong.

**Context**

| Export | What it is |
|---|---|
| `vaultContext({ store, now?, serialise? })` | What every call takes: the store, the clock (`now()` in milliseconds, injected so nothing reads the time on its own) and the write queue. It takes no round count: PBKDF2 for a new slot is 600,000 rounds for every context an app can make, and an `iterations` property on a hand-made context is not read. |
| `IndexedDbStore` | The store in the browser. `MemoryStore` is the same contract in memory, for tests and previews. |
| `VaultStore`, `RememberedSession` | The store contract, for another implementation. `createAccount` and `replaceAccount` take the ids that must not be stored and resolve the ones that stopped them; `removeAccount` takes an optional test of the stored record. Each looks and writes in one step. |
| `createSerialiser`, `Serialise`, `LockManagerLike` | The write queue, replaceable in tests. |

**Identity**

| Export | What it does |
|---|---|
| `normalizeUsername(raw)`, `isUsername(raw)` | The username as the account knows it, or null. |
| `vaultIdFor(role, username)` | The vault id of a normalised username and role. Throws `BAD_VALUE` for a role that is not one. |
| `ROLES`, `Role`, `isRole` | The three roles. |
| `roleConflict(role, held)`, `mayCreateRole(role, held)`, `rolesHeld(ctx, username)` | The device-local role rule. |
| `checkNewPassphrase(raw, username)`, `passphraseBits(raw)` | The rules for a new passphrase and a conservative strength estimate. |
| `suggestPassphrase()` | Five random words from the BIP-39 English list (55 bits). |

**Accounts**

| Export | What it does |
|---|---|
| `createAccount(ctx, { username, role, passphrase })` | `{ ok, session }`, or `BAD_USERNAME`, `WEAK_PASSPHRASE` (with `problems`), `ROLE_CONFLICT` (with `conflict`: `EXISTS`, `UNREADABLE`, `PERSON_USERNAME` or `BUSINESS_USERNAME`). |
| `unlockAccount(ctx, credentials)` | `{ ok, session }`, or `NO_MATCH`, or `DAMAGED` or `NEWER_VERSION` (each said only after the secret opened the slot). |
| `unlockAll(ctx, { username, passphrase })` | `{ ok, sessions, damaged, newer }`: every account on the device that the pair opens, and the roles whose slot it opened but whose account is damaged or was written by a newer version. With none opened: `NEWER_VERSION`, else `DAMAGED`, else `NO_MATCH`. One derivation runs per role either way. |
| `changePassphrase(ctx, credentials, newPassphrase)` | Wraps the data key again, at 600,000 rounds or the slot's own if it had more. Open sessions stay open; the old passphrase stops opening what is stored. Throws `DAMAGED`, with nothing written, when the passphrase's key does not open the account's data. |
| `deleteAccount(ctx, credentials)` | Removes the slots, the data and the remembered session in one transaction. Takes the passphrase. |
| `removeUnreadableAccount(ctx, { username, role })` | Removes a record this app cannot read: `{ ok }`, or `NOTHING_UNREADABLE`, or `NEWER_VERSION`. Takes no passphrase and removes nothing a passphrase could open. |

**An open account** (`VaultSession`, a type: sessions come from the calls above)

| Member | What it does |
|---|---|
| `id`, `username`, `role`, `loginAt`, `locked` | Who it is and since when. |
| `read(name)`, `readBytes(name)`, `list()` | A JSON value, bytes, or the collection names. `undefined` when there is none. |
| `write(name, value)`, `writeBytes(name, bytes)`, `remove(name)` | One change, atomic. |
| `update(name, change)` | Change a value from what is stored now. Two that race both apply. |
| `transaction(work)` | Several reads and writes as one change: all stored or none. `work` may run more than once, has 30 seconds (`TIMED_OUT`), and must write through its `tx`, never through the session's own write methods. |
| `lock()` | Drops the key. Later calls throw `LOCKED`. |

**Key slots**

| Export | What it does |
|---|---|
| `addRecoveryKey(ctx, credentials)` | `{ ok, code }`: the code to show once. Replaces an earlier key. |
| `removeRecoveryKey(ctx, credentials)` | Its code stops working here. |
| `resetWithRecoveryKey(ctx, { username, role, code, newPassphrase })` | A forgotten passphrase replaced; returns an open session, or `NO_MATCH`, `WEAK_PASSPHRASE`, or `DAMAGED` (the code opened its slot, the key in it does not open the account, nothing was written). |
| `looksLikeRecoveryCode(typed)` | Shape and check byte only, to catch a typo early. |
| `addKeySlot(ctx, credentials, label, material)` | A slot that 32 bytes of key material open. |
| `unlockWithKeySlot(ctx, { username, role, label, material })` | Opens the account with that material. A miss runs no decoy derivation. |
| `removeKeySlot(ctx, credentials, label)`, `describeKeySlots(ctx, session)` | Remove one; list what an account has. |

**Stay logged in**

| Export | What it does |
|---|---|
| `rememberSession(ctx, session)` | Keeps the key until 24 hours after login. `{ ok, expiresAt }` or `LOGIN_TOO_OLD`. Call it only when the person ticked the box. |
| `resumeSession(ctx)` | `{ session, expiresAt }`, or null (and the entry deleted) when it has ended or does not agree with itself. An entry whose times were moved together is not caught. |
| `noteSeen(ctx)` | Records that the session is in use now. |
| `forgetSession(ctx)`, `logOut(ctx, session)` | Delete the entry; resolve false if it could not be confirmed gone. |
| `REMEMBER_MS`, `CLOCK_SLACK_MS` | 24 hours; 5 minutes. |

**Saved account**

| Export | What it does |
|---|---|
| `exportAccount(ctx, session)` | The text of a `.kalux` file, still sealed. |
| `importAccount(ctx, { file, username, role, passphrase } or { ..., recoveryCode }, { replace?, acceptOlder? })` | `{ ok, session, replaced }`, or `NOT_A_KALUX_FILE`, `NEWER_VERSION`, `WRONG_ACCOUNT`, `NO_MATCH`, `DAMAGED`, `EXISTS`, `NEWER_ON_DEVICE`, `OLDER_THAN_DEVICE`, `ROLE_CONFLICT` (with `conflict`). `replace` discards what the device holds for that account, unless a newer version wrote it (`NEWER_ON_DEVICE`). |

**Other**

| Export | What it does |
|---|---|
| `persistence()`, `requestPersistence()` | Whether the browser has promised to keep this site's storage, and asking it to. |
| `VaultError`, `VaultErrorCode` | `LOCKED`, `DAMAGED`, `ROLLED_BACK`, `MISSING`, `BUSY`, `BAD_NAME`, `BAD_VALUE`, `WRONG_KIND`, `TOO_MANY`, `TIMED_OUT`. |
| `DB_NAME`, `VAULT_FORMAT`, `FORMAT_VERSION`, `ACCOUNT_ID_PREFIX`, `ACCOUNT_FILE_EXTENSION`, `ACCOUNT_FILE_FORMAT`, `KDF_ITERATIONS`, `MAX_COLLECTIONS`, `KEY_MATERIAL_BYTES`, `MAX_EXTERNAL_SLOTS`, the username and passphrase length limits | The names and limits above. |

## A short example

```ts
import { IndexedDbStore, createAccount, rememberSession, resumeSession, vaultContext } from "@kalux/vault";

const ctx = vaultContext({ store: new IndexedDbStore() });

const made = await createAccount(ctx, { username: "alice", role: "worker", passphrase });
if (!made.ok) return show(made.reason);
await made.session.write("profile", { city: "Leeds" });
await made.session.update<string[]>("saved-listings", (was = []) => [...was, listingId]);
if (stayLoggedInTicked) await rememberSession(ctx, made.session);

// On the next visit:
const resumed = await resumeSession(ctx);
```

## Files

| File | What is in it |
|---|---|
| `format.ts` | This app's names, the name patterns, and the one place associated data is built. |
| `sealed.ts` | The WebCrypto calls: seal, open, wrap, unwrap, PBKDF2, HKDF. |
| `account_id.ts` | Username normalisation, the vault id, the unlock secret, the role rule. |
| `passphrase.ts`, `passphrase_words.ts` | The rules for a new passphrase, the meter, the word-list generator and its list. |
| `record.ts` | The shapes that reach storage and the checks on anything read back. |
| `head.ts` | The sealed list of an account's collections. |
| `key_slots.ts` | Making and opening the wrapped copies of the data key. |
| `accounts.ts` | Create, unlock, change passphrase, delete. |
| `session.ts` | An open account: reads, transactions, rollback checks. |
| `slots.ts`, `recovery_code.ts` | The recovery key and added slots; the code people write down. |
| `remember.ts` | Stay logged in. |
| `account_file.ts` | The `.kalux` file out and in. |
| `store.ts`, `store_indexeddb.ts`, `store_memory.ts` | The store contract and its two implementations. |
| `locks.ts`, `context.ts`, `persistence.ts`, `errors.ts`, `bytes.ts`, `open.ts` | The write queue, the context, storage persistence, the error type, byte helpers, key to session. |
| `test_support.ts`, `*.test.ts` | Tests only (vitest and fake-indexeddb). They reach fewer PBKDF2 rounds through `contextWithTestRounds` in `context.ts`, which `index.ts` does not export. |

The word list in `passphrase_words.ts` is the BIP-39 English list as published in @scure/bip39
2.4.0 (MIT, Copyright (c) 2022 Patricio Palladino, Paul Miller), copied as data.
