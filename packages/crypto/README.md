# @kalux/crypto

The cryptographic floor of Kalux: what messages, applications and disclosures are built on.

This package is the lowest layer (rule K-08). It has no network, no storage and no DOM. It uses
`@noble/hashes` for BLAKE3, SHA3-256 and SHA-256, `@noble/post-quantum` for ML-KEM-768, and the platform's WebCrypto (`globalThis.crypto`) and compression
streams for everything else, which browsers and Node 22 both have. Everything public is exported
from `src/index.ts`.

It has not been reviewed by anyone outside the project.

## What is here

| File | What it holds |
|---|---|
| `tags.ts` | Every domain tag, and `taggedHash` |
| `sha3.ts` | `sha3_256`: plain SHA3-256, for values a Leo program also computes (a name's key in `@kalux/chain`) |
| `bytes.ts`, `encoding.ts` | Constant-time comparison, random bytes, UTF-8, hex, base64url |
| `kdf.ts` | HKDF-SHA256 through WebCrypto (internal) |
| `compress.ts` | `pack` and `unpack`: the packed form of a message before it is sealed, and of a posting's body; a hard limit on unpacking |
| `lookup.ts` | Lookup ids: where a message of a conversation is found |
| `envelope.ts` | `seal` and `open` |
| `point.ts` | P-256 public keys as 33-byte points, and their validation |
| `keys.ts` | Key pairs: making, saving, loading |
| `agreement.ts` | The pair key two parties agree by ECDH |
| `hybrid.ts` | The hybrid pair key: P-256 ECDH and ML-KEM-768 together, with its offer and answer |
| `application.ts` | Applying to a posting: the hybrid one-time key exchange and the applied marker |
| `opportunity.ts` | Responding to an opportunity: the same exchange under its own purpose and tags, the poster's lookup id, trying every key, and the responded marker |
| `canonical.ts` | Canonical bytes of a small typed record |
| `merkle.ts` | Merkle root, proof and verification |
| `disclosure.ts` | Committing to a list of facts and showing some of them |
| `handoff_export.ts` | The hand-off export: an accepted offer's terms sealed into a file for a partner app, its code, its locator and its text form |
| `errors.ts` | `Result` and `CryptoError` |

Outside `src`, and used by nothing in it: `test-support/eager_inflate.ts` is a stand-in
decompression stream for the tests (see Tests), `scripts/known_answers.py` derives the known
answers without this package, `scripts/handoff_export_vectors.py` derives the hand-off export's
vectors (`src/handoff_export.vectors.json`) the same way, and `scripts/response_keys.measure.ts` (with
`scripts/measure.config.ts`) times trying response keys, outside `pnpm test`.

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
| `HYBRID_CONVERSATION_PAIR` | HKDF salt for the hybrid (P-256 and ML-KEM) pair key of two accounts |
| `HYBRID_APPLICATION_PAIR` | HKDF salt for the hybrid pair key of an application and a posting's hiring key |
| `HYBRID_ENCAPS` | HKDF salt for the ML-KEM encapsulation randomness of a derived answer |
| `APPLICATION_KEY` | HKDF salt for the key an application is sealed under |
| `APPLICATION_LOOKUP` | The lookup id every application to a posting is sent under |
| `APPLIED_MARKER` | An applicant's own "I have applied" marker |
| `FACT_SALT` | The salt of one fact |
| `FACT_LEAF` | One salted fact |
| `MERKLE_LEAF`, `MERKLE_NODE`, `MERKLE_ROOT` | The three kinds of hash in a Merkle tree |
| `MARK_EVIDENCE` | The prefix of a business mark's evidence commitment, hashed with `sha3_256`, not `taggedHash` (`@kalux/core`, `business_mark.ts`) |
| `CREDENTIAL_HOLDER` | A worker's holder commitment: their account's address text and the lock of their secret (`@kalux/core`, `credential_id.ts`) |
| `CREDENTIAL_ID` | A credential's id: the issuer's address text, the holder commitment and the facts' root (`@kalux/core`, `credential_id.ts`) |
| `CREDENTIAL_SECRET` | The lock of a holder commitment: a hash of the worker's 32-byte secret alone, which is all of it the issuer is given (`@kalux/core`, `credential_id.ts`) |
| `HYBRID_OPPORTUNITY_PAIR` | HKDF salt for the hybrid pair key of a response and an opportunity's response key |
| `OPPORTUNITY_KEY` | HKDF salt for the key a response to an opportunity is sealed under |
| `OPPORTUNITY_LOOKUP` | The lookup id every response to one poster's opportunities is sent under |
| `RESPONDED_MARKER` | A responder's own "I have responded" marker |
| `TERMS` | The prefix of an offer's terms hash, hashed with `sha3_256`, not `taggedHash` (`@kalux/core`, `terms.ts`) |
| `HANDOFF_EXPORT` | The start of a hand-off export's PBKDF2 salt, before a zero byte and the file's salt |
| `HANDOFF_LOCATOR` | The prefix of a hand-off export's locator, hashed with `sha3_256`, not `taggedHash` |

### SHA3-256

| Export | For |
|---|---|
| `sha3_256(bytes)`, `SHA3_256_BYTES` (32) | Plain SHA3-256 (FIPS 202). Not used by this package's own constructions; it is the hash `@kalux/chain` shares with `kalux_names_v1`, which computes a name's key with Leo's `SHA3_256` in its circuit |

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
| `MAX_MESSAGE_BYTES` (65536), `MAX_ENVELOPE_BYTES` (65566), `MAX_MESSAGE_DEPTH` (64) | The limits |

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
| `bad_content` | Authentic, but not a packed JSON object, or one whose shape is refused (below) |

Nothing is unpacked before the tag has passed, and no part of a message is ever returned.

A deflated body is refused before inflating if it states more than the limit, and must come to
exactly the length it states. A body that states less than it holds (a decompression bomb) is
stopped part way: it is handed to the platform's inflater 1024 bytes at a time, each slice only
after the output of the one before has been read, and the feed stops when the output passes the
stated length. Deflate grows one byte to 1032 at the very most, so the platform inflates at most
the stated length and one slice's worth more: about 1 MB (1024 x 1032 = 1,056,768 bytes) past a
stated length of 64 KiB at most. The slices matter in a browser. Handed a whole body in one
write, Chromium inflates all of it before the reader can stop it: 50 MB from a 51 KB body.

Two shapes of JSON object are refused, by `open` as `bad_content` and by `seal` as a
`CryptoError`, because the other party chooses what is in a message and the caller's next step
is to store it or merge it:

- Objects and lists nested more than `MAX_MESSAGE_DEPTH` (64) deep, the message itself counted
  as level 1. `JSON.parse` reads a 60 KB message nested 30,000 deep, and `structuredClone` (which
  is how IndexedDB stores a value) then throws on it, in Node 22 and in Chromium 153; in Node 22
  `JSON.stringify` throws too.
- An object with a key named `__proto__`, at any level. `JSON.parse` makes it an ordinary key,
  and `Object.assign` onto another object then changes that object's prototype.

`seal` tests the JSON text it is about to write, so it never makes an envelope `open` refuses.

### Packing

| Export | For |
|---|---|
| `pack(bytes)` | The packed form above: stored with `0x00` in front, or deflated with `0x01` and the length in front, whichever is shorter |
| `unpack(packed, maxBytes)` | The bytes back. Returns `too_large` or `bad_content`, never throws |
| `UnpackFailure` | Its reasons |

The envelope packs a message with these, and `@kalux/chain` packs a posting's body with them, so
the app has one packed form. `unpack` refuses, as `bad_content`: an unknown marker, a header cut
short, a stream that fails or comes to another length than it states, and any byte after the end
of the deflate stream. It refuses as `too_large` a stored body longer than `maxBytes` and a
deflated one that states more, before inflating anything. A bomb is stopped as described above,
one 1024-byte slice at a time.

### Key agreement

| Export | For |
|---|---|
| `generateKeyPair("session" \| "storable")` | A fresh P-256 key pair |
| `exportKeyPair(pair)` | The saved form of a storable pair: `{ publicKey, scalar }` |
| `importKeyPair(saved, kind?)` | A pair back from its saved form, as a session pair unless asked otherwise |
| `parsePublicKey(bytes)`, `isPublicKey(bytes)` | Checks a public key from outside |
| `derivePairKey(mine, theirs, purpose, context?)` | The 32-byte P-256-only pair key. Not exported from the package (only from its own module, for the hybrid code and the tests), so no caller can make a P-256-only conversation |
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

`importKeyPair` checks that the saved scalar belongs to the saved public point, three ways:

1. The scalar is from 1 to n - 1, where n is the order of the curve's group. This is checked
   before the platform sees the key, reading every byte with no branch on any of them.
2. The platform checks the pair when it imports it. Node 22 and Chromium do. Firefox and Safari
   were not tested.
3. The loaded private key is put to the curve's base point G with ECDH. The result is the x
   coordinate of scalar·G, and it must equal the x coordinate of the saved public point. This is
   the package's own check and does not depend on the platform's.

ECDH gives only an x coordinate, so check 3 cannot tell a point from its mirror image (the same
x, the other y, which is the public key of n - scalar). A pair saved with the wrong first byte
is refused by check 2 alone.

### The hybrid pair key

| Export | For |
|---|---|
| `newKemSeed()` | 64 random bytes an ML-KEM key pair is made from. Secret: it goes to the vault |
| `hybridOffer(p256PublicKey, kemSeed, alg?)` | The initiator's half: `alg ‖ P-256 public key ‖ ML-KEM encapsulation key` |
| `answerOffer({ mine, offer, purpose, context? })` | The responder's side. Returns `{ answer, pairKey }` or a reason |
| `completeOffer({ mine, kemSeed, answer, purpose, context?, alg? })` | The initiator's side. Returns the pair key or a reason |
| `answerOfferDerived({ mine, offer, purpose, context? })` | The responder's side with derived encapsulation randomness: `mine` is the saved form `{ publicKey, scalar }`, and the same key pair and offer always give the same answer and pair key |
| `offerTag(offer)`, `OFFER_TAG_BYTES` (16) | The first 16 bytes of SHA-256 of an offer, so an answer can say which offer it answers |
| `parseOffer(bytes)`, `parseAnswer(bytes)` | Check an offer or an answer from outside, every part |
| `HYBRID_ALG`, `HYBRID_DEFAULT_ALG`, `hybridOfferBytes(alg)` | The algorithm ids and the offer's length for each |
| `HybridPurpose`, `HybridFailure`, `ParsedOffer`, `ParsedAnswer`, `AnsweredOffer`, `HybridAlg` | Their types |
| `HYBRID_OFFER_BYTES` (1,218), `HYBRID_ANSWER_BYTES` (1,122), `MAX_HYBRID_BYTES` (1,602), `KEM_SEED_BYTES` (64), `MAX_HYBRID_CONTEXT_BYTES` (128) | Sizes |

Two messages. The initiator makes a P-256 pair and an ML-KEM-768 pair (FIPS 203, from a 64-byte
seed) and sends the offer. The responder checks it, does ECDH with its own P-256 pair,
encapsulates to the encapsulation key, and sends the answer. Both then derive:

```
offer   = alg(1) ‖ initiator P-256(33) ‖ ek                 ek: 1,184 bytes for ML-KEM-768
answer  = alg(1) ‖ responder P-256(33) ‖ ct                 ct: 1,088 bytes for ML-KEM-768
ikm     = 0x01 ‖ u32be(32) ‖ ECDH-P256 shared(32) ‖ 0x02 ‖ u32be(32) ‖ ML-KEM shared(32)
info    = alg(1) ‖ u32be(len context) ‖ context ‖ initiator P-256(33) ‖ responder P-256(33)
          ‖ SHA-256(ek)(32) ‖ SHA-256(ct)(32)
pairKey = HKDF(ikm, HYBRID_CONVERSATION_PAIR, HYBRID_APPLICATION_PAIR or HYBRID_OPPORTUNITY_PAIR, info)
```

Both secrets are in the extract step, so the pair key stays unknown while either one is: an
attacker must break P-256 and ML-KEM. Everything that travelled is in the info in a fixed place,
so no part can be swapped, changed or dropped without changing the key. The encapsulation key and
the ciphertext enter as their SHA-256 digests because WebCrypto's HKDF in Node refuses an info
longer than 1,024 bytes.

The algorithm id is one byte. `1` is P-256 with ML-KEM-768 and the only one accepted. `2` is held
for P-256 with ML-KEM-1024 (encapsulation key and ciphertext 1,568 bytes each) and is refused
today; every size limit in this package and in the programs leaves room for it, so it can be
turned on with an app change only. Any other id is refused, as is any length that is not exactly
the algorithm's, a P-256 part that is not a valid compressed point, and an encapsulation key that
fails FIPS 203's modulus check. There is no P-256-only form: an offer or an answer without its
ML-KEM part is the wrong length and is refused, so nothing can be downgraded to P-256 alone.

ML-KEM's decapsulation does not fail on a changed ciphertext: it gives another shared secret
(implicit rejection). The initiator then has another pair key, and the first message sealed under
the responder's key does not open.

The ML-KEM seed is secret and lives in the vault, beside the P-256 scalar; the decapsulation key is
made from it when needed and overwritten. The pair key is returned as bytes, as `derivePairKey`'s
is, because the vault stores it. This agreement authenticates nobody: who sent an offer or an
answer is for the caller to establish.

`answerOfferDerived` takes the encapsulation's 32 random bytes from HKDF instead of the platform:
`m = HKDF-SHA256(ikm = the responder's P-256 scalar, salt = HYBRID_ENCAPS, info = SHA-256(offer))`.
Everything else is `answerOffer`'s. So a responder that kept its P-256 key pair and the offer can
make the same answer and the same pair key again, on any device, and a retry sends the same bytes.
`m` is secret while the scalar is (it is a pseudorandom function of it); the offer in the info
means no two offers share an `m`; and the HKDF salt keeps it apart from every other use of the
scalar. The known answers include one derived answer (`scripts/known_answers.py`).

### The application exchange

| Export | For |
|---|---|
| `sealApplication({ postingId, hiringKey, application })` | The applicant's side. Returns `{ lookupId, parcel, pairKey, oneTimePublicKey }` |
| `openApplication({ postingId, hiring, kemSeed, parcel })` | The business's side. Returns `{ application, pairKey, oneTimePublicKey }` or a reason |
| `applicationLookupId(postingId)` | Where every application to a posting is addressed |
| `appliedMarker(markerSecret, postingId)` | The applicant's own marker for a posting |
| `SealedApplication`, `OpenedApplication`, `SealApplicationFailure`, `OpenApplicationFailure` | Their types |
| `APPLICATION_OVERHEAD` (1,151), `MAX_APPLICATION_OVERHEAD` (1,631), `MAX_POSTING_ID_BYTES` (128), `MARKER_SECRET_BYTES` (32) | Sizes |

The business makes a hiring key for each posting: a P-256 pair with `generateKeyPair("storable")`
and an ML-KEM seed with `newKemSeed()`. It publishes the hybrid offer of the two as the posting's
hiring key and keeps the pair and the seed in its vault. A posting id is 1 to 128 bytes.

```
one-time pair     = a fresh session key pair, made inside sealApplication
answer, pairKey   = the hybrid pair key above: the one-time pair answers the hiring key,
                    purpose application, context = postingId
applicationKey    = HKDF(pairKey, APPLICATION_KEY, info = empty)   an AES-256-GCM key
lookupId          = taggedHash(APPLICATION_LOOKUP, postingId)
parcel            = answer(1,122) ‖ envelope
```

The envelope is the one above, with `applicationKey` as its key and this `lookupId` in its
associated data. The one-time private key is never readable and is dropped when `sealApplication`
returns. A hiring key that is not an accepted hybrid offer (a P-256 key alone, say) is refused as
`bad_hiring_key`; a parcel without its ML-KEM part is refused. After the application the two talk
with `seal` and `open` under `pairKey`, each side counting from 0, sides from
`sideOf(oneTimePublic, hiringPublic)`. The application is not a slot of that conversation: it has
its own key. The applicant keeps `pairKey` and `oneTimePublicKey` in the vault.

```
marker = taggedHash(APPLIED_MARKER, markerSecret(32), postingId)
```

`markerSecret` is 32 random bytes an account keeps in its vault. The same account and posting
always give the same marker, so the applicant's app can see it has applied before. Without the
secret a marker says nothing about the applicant or the posting.

### Responding to an opportunity

| Export | For |
|---|---|
| `sealResponse({ poster, opportunityId, responseKey, response })` | The responder's side. Returns `{ lookupId, parcel, pairKey, oneTimePublicKey }`, or `bad_response_key` |
| `openResponse({ poster, keys, parcel })` | The poster's side: tries each key it holds. Returns `{ response, opportunityId, keyIndex, pairKey, oneTimePublicKey }` or a reason |
| `opportunityLookupId(poster)` | Where every response to one poster's opportunities is addressed |
| `respondedMarker(markerSecret, poster, opportunityId)` | The responder's own marker for an opportunity |
| `HeldResponseKey`, `SealedResponse`, `OpenedResponse`, `SealResponseFailure`, `OpenResponseFailure` | Their types |
| `RESPONSE_OVERHEAD` (1,151), `MAX_RESPONSE_OVERHEAD` (1,631), `MAX_OPPORTUNITY_ID_BYTES` (64), `ADDRESS_TEXT_BYTES` (63) | Sizes |

An opportunity (`kalux_opportunities_v1`) is named by its poster's account and an id the poster's
app chose; ids are per account. The poster makes a response key for each opportunity as a business
makes a hiring key (a storable P-256 pair and an ML-KEM seed) and publishes the hybrid offer: the
program keeps the P-256 half in the opportunity and the algorithm and encapsulation key in
`response_kems`. `poster` is the account's address text (`aleo1` and 58 characters of the address
alphabet: this package checks that shape, the chain package the checksum). An id is 1 to 64 bytes;
Kalux's are 31, the bytes of the program's `id: field` (`@kalux/core`).

```
context         = utf8(poster)(63) ‖ opportunityId
answer, pairKey = the hybrid pair key above: a one-time pair answers the response key,
                  purpose opportunity, this context
responseKey     = HKDF(pairKey, OPPORTUNITY_KEY, info = empty)   an AES-256-GCM key
lookupId        = taggedHash(OPPORTUNITY_LOOKUP, utf8(poster))
parcel          = answer(1,122) ‖ envelope
marker          = taggedHash(RESPONDED_MARKER, markerSecret(32), utf8(poster), opportunityId)
```

The envelope is the one above, with `responseKey` as its key and this `lookupId` in its associated
data. utf8(poster) is always 63 bytes, so the context's two parts cannot run into each other. The
purpose and the three tags are the opportunity's own, so an application parcel never opens as a
response and a response never opens as an application, even under the same key and id (tested).

**The lookup id is per poster** (the design's O-10): every response to any of one account's
opportunities goes under the same id. Whoever proves the hello that carries it (Shield's proving
service) learns which poster a business wrote to, not which of its opportunities. The poster's app
gives `openResponse` every response key it holds for its opportunities (an opportunity's earlier
keys too, after an update replaced one) and the key that opens the parcel says which opportunity it
answers, since the context binds the poster and the id: the right key held under another id does
not open it. A key that is not the parcel's costs one ECDH, one ML-KEM key made from its seed and
one decapsulation, one HKDF and one failed AES-GCM check; the parcel is refused as `not_authentic`
when no key opens it. Whether the opened response names the opportunity whose key opened it is the
caller's check (`@kalux/core`'s `opportunity_response` message).

**Trying every key, measured** (`scripts/response_keys.measure.ts`, 2026-12-07, Node 22.23.4, one
core of a 2.1 GHz Xeon, 200 runs each, a 1,000-byte note): ten keys on a parcel none of them opens,
median 21.5 ms (slowest 38.3 ms); ten keys where the tenth opens, 21.9 ms; the first of ten opens,
2.8 ms; one key, 2.8 ms. So about 2.2 ms a key on that machine: a poster holding the default ten
keys spends about 22 ms on each hello under its lookup id, and one holding every key the vault
keeps (1,000 opportunities, open or closed, with up to 16 keys each: 16,000) about 35 seconds. Not
measured in a browser or on a phone. `openResponse` tries the keys in the order the caller gives
and stops at the first that opens the parcel; it does not order them or stop early on its own.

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
salt(i)  = taggedHash(FACT_SALT, seed(32), u32be(i), bytes(i))
item(i)  = taggedHash(FACT_LEAF, salt(i), bytes(i))
root     = merkleRoot(item(0), ..., item(n - 1))
```

To show fact i the holder gives its index, `salt(i)`, `bytes(i)` and the Merkle proof of
`item(i)`. The verifier rebuilds the item from the salt and the bytes and checks the proof against
a root it already holds. One bad fact fails the whole disclosure. A disclosure shows the count of
facts and hashes that cover the others.

A salt is made from the seed, the place and the fact itself. The salt handed over with one fact
is therefore the salt of that fact at that place and of nothing else: it says nothing about the
seed, nor about the salt of any other fact, at that place or another. So a hidden fact cannot be
guessed and checked, however few values it could take, and that stays true if the seed is used
for a second list (which it should not be: see Known limits).

`merkleRoot`, `merkleProof`, `commitFacts` and `discloseFacts` refuse a list with a hole in it
(a sparse array), and `verifyMerkleProof` and `verifyDisclosure` return a failure for a path or a
list of facts with one. A hole can survive a structured clone, so a proof that came through
`postMessage` or IndexedDB can have one.

### The hand-off export

The words of an accepted offer's terms, sealed into a small file the person carries to a partner
app (`docs/architecture/HANDOFF.md`, part 7, is the format, published for partner apps to read).
The file is opened with the hand-off value of the reader's own record and a code shown once.
This package seals and opens it and knows nothing of the terms format; `@kalux/core` reads the
terms. Nothing here keeps a file or a code, and nothing sends one anywhere.

| Export | For |
|---|---|
| `sealHandoffExport(handoff, terms)` | The file and a fresh canonical code. Draws a new code, file salt and nonce every time |
| `openHandoffExport(handoff, typedCode, file)` | Checks 2 to 5 of part 7, in order; the terms bytes, or a reason. Never throws |
| `newHandoffCode()`, `canonicalHandoffCode(typed)`, `showHandoffCode(code)` | A code: drawn, made canonical from what was typed (or null), shown in groups of four |
| `handoffLocator(handoff, fileSalt)` | The 8-byte locator a partner app finds the record a file belongs to by |
| `handoffExportText(file)`, `readHandoffExportText(text)` | The text form, and the file back from it (or null) |
| `OpenHandoffFailure` | Its reasons |
| `HANDOFF_CODE_LENGTH` (16), `HANDOFF_CODE_ALPHABET` | The code: sixteen characters of the recovery key's alphabet |
| `HANDOFF_EXPORT_VERSION` (1), `HANDOFF_EXPORT_ROUNDS` (600,000), `HANDOFF_EXPORT_HEADER_BYTES` (45), `HANDOFF_FILE_SALT_BYTES` (16), `HANDOFF_FILE_NONCE_BYTES` (12), `HANDOFF_LOCATOR_BYTES` (8) | The layout |
| `HANDOFF_PADDED_SIZES` (1,024, 4,096, 8,192, 20,480), `HANDOFF_EXPORT_SIZES` (1,085, 4,157, 8,253, 20,541), `MAX_HANDOFF_TERMS_BYTES` (20,478), `HANDOFF_TEXT_PREFIX` | The four sizes and the text form |

```
code     = HANDOFF_CODE_LENGTH characters of 0123456789ABCDEFGHJKMNPQRSTVWXYZ, drawn at random
password = hand-off value as 32 bytes, little-endian ‖ the canonical code as ASCII
key      = PBKDF2-HMAC-SHA256(password, utf8(tag(HANDOFF_EXPORT)) ‖ 0x00 ‖ file_salt, 600,000 rounds, 32 bytes)
locator  = first 8 bytes of SHA3-256( utf8(tag(HANDOFF_LOCATOR)) ‖ hand-off value as 32 bytes LE ‖ file_salt )
padded   = u16be(len terms) ‖ terms ‖ zero bytes, to the smallest of 1,024, 4,096, 8,192 and 20,480
           that is at least len terms + 2
head     = "KALUX-HO" ‖ 0x01 ‖ locator(8) ‖ file_salt(16) ‖ file_nonce(12)
file     = head ‖ AES-256-GCM(key, file_nonce, padded, aad = head), the 16-byte tag at the end
text     = "kalux-handoff:" ‖ base64url(file), no padding
```

A file is 1,085, 4,157, 8,253 or 20,541 bytes: its size says which of four ranges the terms are
in, and nothing finer. The rounds are fixed by the version byte and are not in the file. The
code's length is `HANDOFF_CODE_LENGTH`, the one place it is set: the specification says sixteen
(2^80 codes), and Joshua may put ten back (part 14, question 6), which changes that number and
the vector and nothing else. A typed code is made canonical as the recovery key is read: upper
case, white space and dashes dropped, I and L read as 1, O as 0, then exactly sixteen characters
of the alphabet (a U is refused). Sealing and opening derive the key straight into an AES-GCM
key that cannot be read out, as the vault derives its own; the password's bytes are overwritten
once imported. The key as bytes is made only for the test vector, inside the module.

`openHandoffExport` checks, in this order, and stops at the first that fails:

| Reason | Check of part 7 | When |
|---|---|---|
| `bad_arguments` | | The hand-off value is not a field element |
| `bad_size` | 2 | Not bytes, or a size that is not one of the four |
| `bad_header` | 2 | The magic or the version byte is not this format's |
| `other_handoff` | 3 | The locator is not the one this hand-off value and the file's salt make: another hand-off, or a changed locator or salt |
| `not_a_code` | 4 | What was typed is not a code |
| `does_not_open` | 4 | GCM's tag fails: the wrong code, or a changed nonce, sealed byte or tag |
| `bad_padding` | 5 | The stated length fits a smaller size or none, or a byte after the terms is not 0 |

Checks 6 and 7 are the caller's: the terms bytes must hash to the record's `terms` (core's
`termsHash`) before they are read strictly and their kind held to the record's (core's
`decodeTerms`). Until check 6 passes, what `openHandoffExport` returns is not to be trusted:
anyone who knows the hand-off value can make a file that opens under a code of their own. The
encryption only keeps the words private on the way.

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
- **Post-quantum: ML-KEM-768, not 1024.** The hybrid pair key (P-256 with ML-KEM-768) is used for
  conversations, applications and responses to opportunities. ML-KEM-768 is NIST's category 3; ML-KEM-1024 (category 5) has
  an id reserved and room in every limit, but is not accepted yet. `derivePairKey` (P-256 alone)
  is no longer exported from the package. The ML-KEM implementation is
  `@noble/post-quantum` 0.7.1, which has not been audited by a third party.
- **An ML-KEM pair key cannot be made again from the keys alone, unless the answer was derived.** With
  `answerOffer` the responder's encapsulation is random, so the pair key exists only where it was
  derived and stored: a side that loses it and did not keep the ciphertext and its own secrets
  cannot get it back. With `answerOfferDerived` the responder makes it again from its key pair and
  the offer; the initiator still needs its ML-KEM seed and the answer.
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
- **A hostile body can make the platform inflate about 1 MB before it is stopped.** The limit on
  unpacking is the stated length plus one 1024-byte slice's worth of output, 1,056,768 bytes at
  most, after which the stream is cancelled and what it held is the platform's to free. It is not
  the 64 KiB limit on a message. A body that passes the first inflate is inflated once more without
  its last byte (the check for bytes after the end of the stream), under the same limit, so an
  honest body costs two inflates of its own length. Anyone can cause it once for each parcel sent to a posting, and
  a conversation partner once for each envelope. Measured in headless Chromium 153 on 2026-12-03:
  a 51 KB body of 50 MB of zeros was stopped after 1,042,580 bytes. Firefox and Safari were not
  run.
- **Bytes after the end of a deflated body are refused here.** Node 22 ignores them and Chromium
  refuses them, so `unpack` checks for them itself: it inflates the body a second time without
  its last byte, and if that still comes to the stated length, the stream ended early and the
  body is `bad_content`. That second pass costs one more inflate, under the same limit.
- **A message's JSON is read by `JSON.parse`.** A key given twice keeps its last value. Numbers
  are JavaScript numbers. What a message's fields mean is for the caller to check.
- **Length is not hidden.** An envelope is 29 bytes longer than the packed message, and packing
  deflates, so its length follows the message's length and how well it deflates. Padding to a
  fixed size belongs to the code that puts envelopes into records.
- **Random nonces.** A nonce is 96 random bits, not a counter. That is sound while one side's key
  seals far fewer than 2^32 messages; this package does not count them.
- **An application's one-time public key and lookup id are not secret.** The lookup id is the same
  for every applicant to a posting and anyone who knows the posting id can compute it. Both are
  visible to whoever can read the record the parcel travels in.
- **The applied marker is not enforced.** It lets an honest app notice a repeat. Nothing checks
  that a marker was made as described. The same holds for the responded marker.
- **A response's lookup id names its poster.** It is the same for every response to one account's
  opportunities and anyone who knows the account can compute it; whoever reads the record the
  parcel travels in, or proves it, learns which poster was written to, not which opportunity.
- **The poster's cost grows with its keys.** Every hello under its lookup id is tried against
  every response key it holds (about 2.2 ms a key, measured above). Every key held counts,
  closed opportunities' and replaced keys included. Anyone can send one, so a poster can be made
  to spend that much for each hello someone pays a fee to send.
- **A root proves when, not whether.** A commitment shows the facts were fixed when the root was
  made, not that any of them is true. The root and the hashes in a proof are the same for everyone
  they are shown to, so two verifiers can tell they saw the same commitment. Use a fresh seed for
  each commitment that should not be linked to another. A disclosure shows how many facts there
  are.
- **A seed is for one list of facts.** `commitFacts` takes the seed from the caller and cannot
  tell whether it has been used before. If a seed is used again for a changed list, a fact that
  stayed the same at the same place keeps its salt and its leaf hash, so anyone who was shown it
  under the first root can recognise it under the second, whether it is shown there or hidden.
  Facts that changed, moved or were added are not opened by this. Make a new seed with
  `newFactSeed` whenever the list changes.
- **Text is compared after Unicode normalization (NFC)**, as the running platform does it. Two
  platforms with different Unicode versions could disagree about text that uses characters newer
  than the older one knows.
- **`importKeyPair` cannot itself tell a public point from its mirror image.** Its own check
  compares x coordinates, which is all ECDH gives. A saved pair whose public key has the wrong
  first byte is refused by the platform's import in Node 22 and Chromium; on a platform that did
  not check, it would load. Such a pair would still agree the same keys with everyone, because
  key agreement uses x alone and both parties put the public key as saved into the key
  derivation, but it would be refused where the platform does check.
- **Secrets in memory.** Byte arrays holding secrets are overwritten after use where this package
  owns them. Three things cannot be: the JSON text of a message, which is a JavaScript string;
  the private scalar inside the JSON Web Key that WebCrypto takes and gives it in
  (`exportKeyPair`, `importKeyPair`), which is base64url text and also a string; and the slices
  of a message handed to a compression stream that was stopped early (when deflate did not
  shrink the message, or a body was refused), which the stream may still be reading. All three
  last until the platform collects them.
- **Browsers.** The tests run in Node 22. The decompression limit, the key pair checks and the
  round trips were also run by hand in headless Chromium 153. Nothing was run in Firefox or
  Safari.
- **The public key arithmetic is not constant time.** It runs only on public keys. No private
  value goes through it.

## Tests

`pnpm test` runs them. They cover round trips, every bit of an envelope and of a parcel flipped,
wrong keys, counters and sides, invalid public keys given as concrete encodings, the hybrid pair
key (both sides agree, every transcript input changes it, either secret alone gives another key, a
changed ciphertext, unknown and reserved algorithm ids, wrong lengths, a downgrade to P-256 alone), decompression
bombs, messages nested too deep or carrying a `__proto__` key, the application exchange and
hostile parcels built from a posting's public values alone, responses to an opportunity (the right
key among ten, a replaced key kept, another poster, another id, an application parcel and the
reverse, a parcel built by hand from the written construction), Merkle proofs with changed leaves,
salts and roots, leaf-as-node forgeries and sparse lists, a seed used for two lists, the hand-off
export (below), and the uniqueness and shape of every tag.

`handoff_export.test.ts` reproduces the vector of part 7 (the locator, the key, the file and its
SHA-256, the text) and the seven boundary files, from 1,022 bytes of terms in a 1,085-byte file to
the longest terms, 20,182 bytes, in a 20,541-byte one, and opens each again. It refuses a wrong
code, a code with a U, another hand-off value, every byte of the head changed, a changed nonce,
sealed byte and tag, every size that is not one of the four, and the three bad paddings of part 7
(sealed under the right key), each beside a twin that differs only there and is taken. The files
were sealed by `scripts/handoff_export_vectors.py`, written from part 7 alone with Python's
hashes and the `cryptography` package's AES-GCM; `--check` derives them again and looks for the
values part 7 prints in the document. CI does not run it.

The decompression limit is tested by counting bytes. Node's own `DecompressionStream` stops
inflating by itself when nobody reads, so a test against it passes whether or not this package
limits anything. `test-support/eager_inflate.ts` is a stand-in that inflates every write to its
end, as Chromium does, and counts what comes out; the bomb tests put it in place of the
platform's stream and hold the count to the stated length plus one slice.

`known_answers.test.ts` holds fixed values, each also computed outside this package from the
descriptions above with other implementations (the reference BLAKE3, OpenSSL for P-256, HKDF
and AES-GCM, and kyber-py for ML-KEM-768), and opens envelopes and two hybrid parcels (an
application and a response to an opportunity) sealed by that other code. `scripts/known_answers.py` is that
other code; its header says how to run it, and `--check` derives every value again and looks for
each in the test file. It needs three Python packages that are not dependencies of this project,
so CI does not run it. `separation.test.ts` shows that a
value sealed, hashed or agreed the way Hewn does it, with the same keys, does not open or verify
here.
