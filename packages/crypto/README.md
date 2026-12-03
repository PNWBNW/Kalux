# @kalux/crypto

The cryptographic floor of Kalux: what messages, applications and disclosures are built on.

This package is the lowest layer (rule K-08). It has no network, no storage and no DOM. It uses
`@noble/hashes` for BLAKE3 and the platform's WebCrypto (`globalThis.crypto`) and compression
streams for everything else, which browsers and Node 22 both have. Everything public is exported
from `src/index.ts`.

It has not been reviewed by anyone outside the project.

## What is here

| File | What it holds |
|---|---|
| `tags.ts` | Every domain tag, and `taggedHash` |
| `bytes.ts`, `encoding.ts` | Constant-time comparison, random bytes, UTF-8, hex, base64url |
| `kdf.ts` | HKDF-SHA256 through WebCrypto (internal) |
| `compress.ts` | Packing a message before it is sealed, with a hard limit on unpacking (internal) |
| `lookup.ts` | Lookup ids: where a message of a conversation is found |
| `envelope.ts` | `seal` and `open` |
| `point.ts` | P-256 public keys as 33-byte points, and their validation |
| `keys.ts` | Key pairs: making, saving, loading |
| `agreement.ts` | The pair key two parties agree by ECDH |
| `application.ts` | Applying to a posting: the one-time key exchange and the applied marker |
| `canonical.ts` | Canonical bytes of a small typed record |
| `merkle.ts` | Merkle root, proof and verification |
| `disclosure.ts` | Committing to a list of facts and showing some of them |
| `errors.ts` | `Result` and `CryptoError` |

## Notation

- `‖` joins bytes end to end. `u32be(n)` is `n` as four bytes, big end first. `utf8(s)` is the
  UTF-8 of `s`. `len x` is the length of `x` in bytes.
- `tag(NAME)` is the domain tag called `NAME` in `src/tags.ts`. Every tag is the text `KALUX::`,
  then its name, then `::v1`. The tags are written out in that file and nowhere else, this file
  included; a test holds that.
- `taggedHash(NAME, f1, ..., fn)` = BLAKE3( utf8(tag(NAME)) ‖ 0x00 ‖ u32be(len f1) ‖ f1 ‖ ... ‖
  u32be(len fn) ‖ fn ), 32 bytes.
- `HKDF(ikm, NAME, info)` is HKDF-SHA256 (RFC 5869) with input key `ikm`, salt utf8(tag(NAME)) and
  the given info, 32 bytes out.

## Exports and how each value is built

### Domain tags

| Export | For |
|---|---|
| `TAGS`, `Tag`, `TagName`, `TAG_SHAPE` | The table of tags, their types, and the shape each has |
| `taggedHash(tag, ...fields)` | The one way to hash under a tag. Refuses a tag that is not in the table |

A tag names what a hash or a key is for. Values made under different tags cannot be confused, and
a value made by another app under another tag cannot verify, open or collide here. A change to how
a value is built gets a new tag, never an edit under the old one.

| Tag name | Used as |
|---|---|
| `ENVELOPE_KEY` | HKDF salt for a conversation's envelope keys |
| `ENVELOPE_AAD` | First bytes of an envelope's associated data |
| `LOOKUP` | Lookup ids of a conversation |
| `CONVERSATION_PAIR` | HKDF salt for the pair key of two accounts |
| `APPLICATION_PAIR` | HKDF salt for the pair key of an application |
| `APPLICATION_KEY` | HKDF salt for the key an application is sealed under |
| `APPLICATION_LOOKUP` | The lookup id every application to a posting is sent under |
| `APPLIED_MARKER` | An applicant's own "I have applied" marker |
| `FACT_SALT` | The salt of one fact |
| `FACT_LEAF` | One salted fact |
| `MERKLE_LEAF`, `MERKLE_NODE`, `MERKLE_ROOT` | The three kinds of hash in a Merkle tree |

### Lookup ids

| Export | For |
|---|---|
| `lookupId(pairKey, slot)` | The 32-byte id a message is sent and found under |
| `Slot`, `Side`, `otherSide` | A slot is `{ writer, counter }`; a side is `"low"` or `"high"` |
| `PAIR_KEY_BYTES` (32), `LOOKUP_ID_BYTES` (32), `MAX_COUNTER` (4294967295) | Sizes and the counter's range |

```
lookupId = taggedHash(LOOKUP, pairKey(32), side(1), u32be(counter))
side     = 0x01 for "low", 0x02 for "high"
```

"low" is the party whose public key sorts first (see `sideOf`). Only the two holders of the pair
key can compute an id. Each side counts its own messages from 0, and the side is hashed in, so the
two directions never share an id.

### The envelope

| Export | For |
|---|---|
| `seal(pairKey, slot, message)` | Seals a JSON object. Returns `{ lookupId, envelope }` |
| `open(pairKey, slot, envelope)` | Opens it. Returns the object or a reason. Never throws |
| `OpenFailure`, `Sealed`, `JsonObject` | Their types |
| `ENVELOPE_VERSION` (1), `NONCE_BYTES` (12), `GCM_TAG_BYTES` (16), `ENVELOPE_OVERHEAD` (29) | The layout's sizes |
| `MAX_MESSAGE_BYTES` (65536), `MAX_ENVELOPE_BYTES` (65566) | The limits |

```
key      = HKDF(pairKey, ENVELOPE_KEY, info = side(1))          an AES-256-GCM key
aad      = utf8(tag(ENVELOPE_AAD)) ‖ 0x00 ‖ version(1) ‖ lookupId(32)
json     = utf8(JSON.stringify(message))
packed   = 0x00 ‖ json                                          stored, or
           0x01 ‖ u32be(len json) ‖ deflate-raw(json)           deflated, when that is shorter
envelope = version(1) ‖ nonce(12) ‖ AES-256-GCM(key, nonce, packed, aad)
```

The version is `0x01`. The nonce is 12 fresh random bytes for every seal, so sealing the same
message twice gives two different envelopes. The ciphertext ends with GCM's 16-byte tag. `slot.writer`
is the side that wrote the message: a reader passes the other party's side.

What `open` checks, in order, and what it returns when a check fails:

| Reason | When |
|---|---|
| `bad_arguments` | The pair key is not 32 bytes or the slot is not one |
| `malformed` | Not bytes, or shorter than 30 bytes |
| `too_large` | Longer than `MAX_ENVELOPE_BYTES`, or a deflated body that states more than `MAX_MESSAGE_BYTES` |
| `unsupported_version` | The first byte is not `0x01` |
| `not_authentic` | GCM's tag fails: the wrong key, side or counter, or any changed bit |
| `bad_content` | Authentic, but not a packed JSON object |

Nothing is unpacked before the tag has passed. A deflated body is refused before inflating if it
states more than the limit, is read in pieces and dropped as soon as it passes its stated length,
and must come to exactly that length. So a small envelope cannot be made to fill memory, and no
part of a message is ever returned.

### Key agreement

| Export | For |
|---|---|
| `generateKeyPair("session" \| "storable")` | A fresh P-256 key pair |
| `exportKeyPair(pair)` | The saved form of a storable pair: `{ publicKey, scalar }` |
| `importKeyPair(saved, kind?)` | A pair back from its saved form, as a session pair unless asked otherwise |
| `parsePublicKey(bytes)`, `isPublicKey(bytes)` | Checks a public key from outside |
| `derivePairKey(mine, theirs, purpose, context?)` | The 32-byte pair key, the same for both parties |
| `sideOf(mine, theirs)` | Which side I am: `"low"` when my public key sorts first |
| `KeyPair`, `SavedKeyPair`, `KeyPairKind`, `PairPurpose`, `PointFailure`, `AgreementFailure` | Their types |
| `PUBLIC_KEY_BYTES` (33), `PRIVATE_SCALAR_BYTES` (32), `MAX_CONTEXT_BYTES` (128) | Sizes |

A public key is the compressed point of SEC 1: `0x02 ‖ x(32)` when y is even, `0x03 ‖ x(32)` when
y is odd. A key from outside is accepted only when its length is 33, its first byte is `0x02` or
`0x03`, x is below the field prime (not reduced), and x³ - 3x + b is a square mod p. That refuses
the identity (which SEC 1 writes as the single byte `0x00`), the 65-byte and hybrid forms, and
every x with no point on the curve. P-256 has cofactor 1, so a point on the curve needs no further
subgroup check. WebCrypto checks the point again when it is imported for ECDH.

```
shared  = ECDH-P256(my private key, their public key)           the x coordinate, 32 bytes
pairKey = HKDF(shared, CONVERSATION_PAIR,
               info = low(33) ‖ high(33) ‖ u32be(len context) ‖ context)
```

`low` and `high` are the two public keys in bytewise order of their 33-byte form. `context` is
optional bytes both sides know (a posting id, say), 128 at most and empty by default; it gives one
pair a separate key for each conversation. `"conversation"` is the only purpose so far; each
purpose has its own tag as the salt.

Which keys can be read out, and why:

| Key | Readable | Why |
|---|---|---|
| A public key | Yes | It is public |
| A session pair's private key | No | Made non-extractable. Used for one-time keys, and for a saved key once it is loaded |
| A storable pair's private key | Yes, by `exportKeyPair` | It must be written to the vault to outlive the session, and WebCrypto only gives up the bytes of a key made extractable |
| The ECDH shared secret | Held as bytes for the length of one call, then overwritten | WebCrypto returns it as bytes to be fed to HKDF |
| A pair key | Yes: it is returned as 32 bytes | It is hashed into lookup ids, and the vault stores it (an applicant has nothing else to get back to the conversation with) |
| An AES-256-GCM key | No | Derived non-extractable for each call |

Whoever calls `exportKeyPair` holds a secret: hand `scalar` to the vault and overwrite it.

### The application exchange

| Export | For |
|---|---|
| `sealApplication({ postingId, hiringPublicKey, application })` | The applicant's side. Returns `{ lookupId, parcel, pairKey, oneTimePublicKey }` |
| `openApplication({ postingId, hiring, parcel })` | The business's side. Returns `{ application, pairKey, oneTimePublicKey }` or a reason |
| `applicationLookupId(postingId)` | Where every application to a posting is addressed |
| `appliedMarker(markerSecret, postingId)` | The applicant's own marker for a posting |
| `SealedApplication`, `OpenedApplication`, `SealApplicationFailure`, `OpenApplicationFailure` | Their types |
| `APPLICATION_OVERHEAD` (62), `MAX_POSTING_ID_BYTES` (128), `MARKER_SECRET_BYTES` (32) | Sizes |

The business makes a hiring key pair for each posting with `generateKeyPair("storable")`, puts the
public key in the posting and keeps the pair in its vault. A posting id is 1 to 128 bytes.

```
one-time pair  = a fresh session key pair, made inside sealApplication
shared         = ECDH-P256(one-time private, hiring public)
               = ECDH-P256(hiring private, one-time public)
pairKey        = HKDF(shared, APPLICATION_PAIR,
                      info = u32be(len postingId) ‖ postingId ‖ oneTimePublic(33) ‖ hiringPublic(33))
applicationKey = HKDF(pairKey, APPLICATION_KEY, info = empty)   an AES-256-GCM key
lookupId       = taggedHash(APPLICATION_LOOKUP, postingId)
parcel         = oneTimePublic(33) ‖ envelope
```

The envelope is the one above, with `applicationKey` as its key and this `lookupId` in its
associated data. The one-time private key is never readable and is dropped when `sealApplication`
returns. After the application the two talk with `seal` and `open` under `pairKey`, each side
counting from 0, sides from `sideOf(oneTimePublic, hiringPublic)`. The application is not a slot of
that conversation: it has its own key. The applicant keeps `pairKey` and `oneTimePublicKey` in the
vault.

```
marker = taggedHash(APPLIED_MARKER, markerSecret(32), postingId)
```

`markerSecret` is 32 random bytes an account keeps in its vault. The same account and posting
always give the same marker, so the applicant's app can see it has applied before. Without the
secret a marker says nothing about the applicant or the posting.

### Canonical records, Merkle trees and selective disclosure

| Export | For |
|---|---|
| `encodeRecord(record)`, `decodeRecord(bytes)` | A record's canonical bytes, and back |
| `FactRecord`, `FactValue` | `{ kind, fields }`; a value is a string, a bigint, a boolean or bytes |
| `MAX_RECORD_FIELDS` (64), `MAX_VALUE_BYTES` (4096), `MAX_RECORD_BYTES` (16384) | Limits |
| `merkleRoot(items)`, `merkleProof(items, index)` | The root over 32-byte items, and one item's proof |
| `verifyMerkleProof(item, index, count, path, root)` | Checks a proof. Never throws |
| `HASH_BYTES` (32), `MAX_LEAVES` (65536), `MAX_PROOF_STEPS` (16) | Limits |
| `newFactSeed()` | 32 random bytes for one commitment |
| `commitFacts(facts, seed)` | `{ root, count }` |
| `discloseFacts(facts, seed, indexes)` | What to hand over to show the chosen facts |
| `verifyDisclosure(root, disclosure)` | The facts shown, or a reason. Never throws |
| `FactCommitment`, `Disclosure`, `DisclosedFact`, `VerifiedFact`, `DisclosureFailure` | Their types |
| `FACT_SEED_BYTES` (32), `FACT_SALT_BYTES` (32) | Sizes |

```
record = 0x01 ‖ u32be(len kind) ‖ kind ‖ u32be(number of fields)
         ‖ for each field, in ascending order of name:
             u32be(len name) ‖ name ‖ type(1) ‖ u32be(len value) ‖ value

type 0x01 text     UTF-8 of the string in Unicode form NFC
     0x02 integer  8 bytes, big end first, two's complement
     0x03 boolean  one byte, 0x00 or 0x01
     0x04 bytes    as they are
```

A kind or a name is 1 to 64 characters: a lower-case letter, then lower-case letters, digits and
underscores. `decodeRecord` accepts only bytes that `encodeRecord` would write, so a record has
one byte string.

```
leaf(i) = taggedHash(MERKLE_LEAF, item(i))
node    = taggedHash(MERKLE_NODE, left(32), right(32))
root    = taggedHash(MERKLE_ROOT, u32be(count), top(32))
```

Leaves are paired left to right, level by level. A node with no partner at the end of a level
moves up as it is, and is never paired with itself. `top` is the one node left. A proof is the
sibling hashes from the leaf's level up. `verifyMerkleProof` takes the index and the count and
walks the one path those two allow. A leaf and an inner node are hashed under different tags, and
the count is in the root, so an inner node cannot be passed off as an item, nor a subtree as the
whole tree.

```
bytes(i) = encodeRecord(fact i)
salt(i)  = taggedHash(FACT_SALT, seed(32), u32be(i))
item(i)  = taggedHash(FACT_LEAF, salt(i), bytes(i))
root     = merkleRoot(item(0), ..., item(n - 1))
```

To show fact i the holder gives its index, `salt(i)`, `bytes(i)` and the Merkle proof of
`item(i)`. The verifier rebuilds the item from the salt and the bytes and checks the proof against
a root it already holds. One bad fact fails the whole disclosure. A disclosure shows the count of
facts and hashes that cover the others; because every fact has its own 32-byte salt, a hidden fact
cannot be guessed and checked.

### Small utilities

| Export | For |
|---|---|
| `equalBytes(a, b)` | Comparison in time that depends only on the lengths |
| `compareBytes(a, b)` | Bytewise order, for public values |
| `concatBytes(...parts)` | Joining |
| `randomBytes(n)` | Bytes from the platform's cryptographic random source |
| `utf8(text)`, `utf8ToText(bytes)` | Strict UTF-8: no half surrogate pairs in, null for invalid bytes out |
| `toHex`, `fromHex` | Lower-case hex. The decoder returns null for anything else |
| `toBase64Url`, `fromBase64Url` | Unpadded base64url. The decoder returns null for padding, the other alphabet, or spare bits that are not zero |
| `MAX_ENCODED_CHARS` | The longest text a decoder reads |
| `Bytes` | `Uint8Array` over a plain `ArrayBuffer` |

### Failure

| Export | For |
|---|---|
| `Result`, `Ok`, `Fail` | `{ ok: true, value }` or `{ ok: false, reason }`: what a function returns for input from outside |
| `CryptoError`, `CryptoErrorCode` | What is thrown for the caller's own mistake, with a `code` |

A function that reads something from outside (an envelope, a public key, a parcel, a disclosure,
an encoded string) does not throw on it. A function throws a `CryptoError` only for what the
caller supplied itself: a key of the wrong length, a counter out of range, a message too long to
seal.

## Known limits

- **The conversation key does not rotate.** A pair key is fixed for the life of a conversation.
  Whoever gets it, or either party's private key, can read every message of that conversation,
  past and future. There is no forward secrecy.
- **No post-quantum layer yet.** Key agreement is P-256 only.
- **Nothing on chain is ever deleted.** A sealed message that has been sent stays where it is, so
  the two points above do not fade with time.
- **Key agreement authenticates nobody.** Whoever supplies a public key can agree a key under it.
  That a key belongs to the person it is said to belong to is for the caller to establish. The
  application exchange does not show who applied.
- **Either party can seal as either side.** Both sides' envelope keys come from the pair key. The
  side keeps honest apps' messages apart; it is not proof of which party wrote a message, to the
  other party or to anyone else.
- **Nothing here orders or counts messages.** An envelope opens at its own slot and no other, but
  noticing a missing or repeated counter is the caller's work.
- **Length is not hidden.** An envelope is 29 bytes longer than the packed message, and packing
  deflates, so its length follows the message's length and how well it deflates. Padding to a
  fixed size belongs to the code that puts envelopes into records.
- **Random nonces.** A nonce is 96 random bits, not a counter. That is sound while one side's key
  seals far fewer than 2^32 messages; this package does not count them.
- **An application's one-time public key and lookup id are not secret.** The lookup id is the same
  for every applicant to a posting and anyone who knows the posting id can compute it. Both are
  visible to whoever can read the record the parcel travels in.
- **The applied marker is not enforced.** It lets an honest app notice a repeat. Nothing checks
  that a marker was made as described.
- **A root proves when, not whether.** A commitment shows the facts were fixed when the root was
  made, not that any of them is true. The root and the hashes in a proof are the same for everyone
  they are shown to, so two verifiers can tell they saw the same commitment. Use a fresh seed for
  each commitment that should not be linked to another. A disclosure shows how many facts there
  are.
- **Text is compared after Unicode normalization (NFC)**, as the running platform does it. Two
  platforms with different Unicode versions could disagree about text that uses characters newer
  than the older one knows.
- **`importKeyPair` relies on WebCrypto to check that a saved scalar matches its public point.**
  Node 22 does; this was not tested in each browser.
- **Secrets in memory.** Byte arrays holding secrets are overwritten after use where this package
  owns them. The JSON text of a message is a JavaScript string and cannot be overwritten.
- **The public key arithmetic is not constant time.** It runs only on public keys. No private
  value goes through it.

## Tests

`pnpm test` runs them. They cover round trips, every bit of an envelope and of a parcel flipped,
wrong keys, counters and sides, invalid public keys given as concrete encodings, decompression
bombs, the application exchange, Merkle proofs with changed leaves, salts and roots and
leaf-as-node forgeries, and the uniqueness and shape of every tag. `known_answers.test.ts` holds
fixed values, each also computed outside this package from the descriptions above with other
implementations, and opens envelopes sealed by that other code. `separation.test.ts` shows that a
value sealed, hashed or agreed the way Hewn does it, with the same keys, does not open or verify
here.
