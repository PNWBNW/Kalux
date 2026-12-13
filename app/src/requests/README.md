# Customer requests

A customer's requests for work and a business's answers (docs/plan/PLAN.md slice 11, decision 15), as
functions over the vault, a requests port and chain's `kalux_requests_v1` bindings. The pages are
in `components/requests`; the words in `components/requests/copy.ts`.

| File | What |
|---|---|
| `service.ts` | Drafting a request (exactly what will be public), posting, retrying, giving up, closing; "Your requests" with every answer opened; a business's field, its board page by page, one request, answering once |
| `kept.ts` | The vault collection `requests`: the customer's requests with their secrets and answer keys, the business's answers until they are on chain, the private requests |
| `body.ts` | A request's words (title, area, description) in core's text format, packed into the program's 1,488-byte body |
| `answer_seal.ts` | Sealing an answer to a request's one-time key, and opening it |
| `port.ts` | The one way a requests write leaves: the wallet's write path, always with a private fee |
| `private.ts` | A private request through the messages flow; businesses to pick from the directory's listings |
| `test_support.ts` | Tests only: a fake requests program and names program behind a scripted explorer, and a port whose writes it applies |
| `requests.test.ts` | The logic over the fake chain |

## On the board

The customer writes a title, a field of work, an area and a description. Core checks them (the
area must be a town or a neighbourhood: anything that reads as a street address, a unit or a PO
box is refused) and `draftRequest` packs them exactly as `post` would send them; the page shows
every one of those words as public before anything is made.

`postRequest` then makes, in this order: a 31-byte secret (its SHA3-256, cut to 31 bytes, is the
request's id; only the secret can close it), a P-256 key pair and an ML-KEM-768 seed, and the
answer key, which is crypto's hybrid offer (1,218 bytes: an algorithm byte, the compressed P-256
key, the ML-KEM-768 encapsulation key; the program takes up to 1,612, room for ML-KEM-1024
later). The secret, the key's private halves, the answer key and the packed body are written to
the vault before Shield is asked, so a lock, a reload or a second tab never loses them. A retry
sends the same inputs, never a second request with a second secret, and reads the chain first: a
post that landed while its result was lost is marked posted, never sent again. A post that may
have reached the chain is never forgotten, and that includes one still "asking" (Shield was asked,
and the tab closed or lost the result before it came back); such an entry is always read from the
chain under Your requests. Closing reads the chain first too, and refuses a request that is not
there or no longer open before Shield is asked.

**The fee is private, always.** `port.ts` builds every write with `fee: "private"` and nothing in
this folder can ask for a public one (a test reads each source file here for it). The customer's
account is never an input of `post` or `close`, and a public fee would name it beside the request.
The page cannot see before Shield is asked whether the account holds a private credits record (the
wallet does not read `credits.aleo`), so `privateFee` is asked first: "unavailable" refuses
before anything is made, and the live app answers "unknown", says so on the page, and Shield's own
refusal is shown as "not sent". There is no fallback.

## Answering

A business reads the board of its own field (`myField` reads its name's field from the names
program; `readFieldPage` reads ten at a time, newest first; a request that does not read is a gap
at its place, never a blank page; closed and expired ones are hidden and counted). Before
signing, `answerRequest` refuses: an account that is not a business, a text that is empty or over
800 bytes, a request this device already answered (a marker in the vault), a request that is
closed, removed or past its expiry, a request outside the business's field, and one the chain
already holds an answer to from this account (so a second device is refused too). A retry of a
kept answer makes every one of these checks again before signing; an answer the chain already holds
is marked sent and not sent again. An answer still "asking" is never given up.

**The sealing format.** The answer is crypto's application exchange, reused with its own context:

- context: the bytes of `kalux-request-answer`, a zero byte, the request id (31 bytes, little
  endian), then the key of the answering business's name (31 bytes, little endian), so an answer to
  one request never opens as an answer to another, and an answer sealed for one business never
  opens as another's;
- sealed message: `{ v: 1, kind: "kalux-request-answer", request: "<id in decimal>", from: <the
  business's name>, text }`, sealed with the key the business's hybrid answer to the request's
  answer key gives (P-256 and ML-KEM-768 together);
- reply: the hybrid answer (1,122 bytes) then the sealed envelope, at most 2,976 bytes.

The pair key is wiped once sealed: the business keeps the sealed bytes only until they are on
chain (a retry sends the same bytes), and nothing it keeps opens them. The customer opens each
answer with the request's private halves from the vault, under the business key the program
stored beside it (the key of the name the answering account held). A business that copies another
business's reply bytes from the chain and sends them as its own gets an answer that does not open;
one whose sealed name is not the name of that key is refused as `wrong_name`. Answers are read 20
at a time, newest first, with older ones on demand (`readOlderAnswers`); an answer that does not
open, and an entry of the list that does not read, are listed at their place, never dropped.

## Privately

`sendPrivately` keeps the request and where each copy is, then for each business (up to ten, by
name or picked from the directory's listings in the field) uses only the messages folder's
exported functions: `startConversation`, then `sayHello` with a fixed line that says a private
request follows. The hello is signed in Shield from the customer's account, so the business sees
which account sent it; it carries none of the request's words (a hello is not sealed, and Shield's
proving service sees it). Once the business answers the hello, `forwardPrivate` sends the words
with `sendText`, sealed under the conversation's pair key, so only that business can read them.
Nothing goes on the board and the requests program is not called. Continuing privately after an
answer on the board is the same `startConversation`; the page says first that the hello tells the
business which account posted the request.

## What this does not stop

- A request's words are public to anyone who reads the chain; only answering is limited to its field.
- Sorting by field keeps nobody out: a business name in any field is free.
- Which business answered which request, and when, is public.
- Shield's proving service sees the inputs of `post` and `close`, the secret among them, and the
  sending account.
- Two tabs posting at once are not stopped (no lock): each keeps its own request.
