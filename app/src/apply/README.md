# Applying to a job

Both sides of an application, as functions over the vault, the letters port and the names
program. The pages are in `components/apply`; the words in `components/apply/copy.ts`.

| File | What |
|---|---|
| `service.ts` | Drafting (exactly what will be sent), applying, retrying, giving up; the business reading its applications; what the pages read |
| `applying.ts` | The app's own vault collection `applying`: applications sealed and handed to Shield, not yet on chain, and the title of each posting applied to |
| `view.ts` | Rows for "Your applications" and for the applications received on one posting |
| `test_support.ts` | Tests only: a business with a posting and its hiring key, a worker, over the messages' fake chain |
| `apply.test.ts` | The logic over the fake chain and the fake wallet |

## How it works

The applicant: core's `application` message (the posting, the applicant's registered name, a
note of up to 2,000 bytes, the resume facts they tick) is sealed by crypto's application exchange
to the posting's hiring key and sent as one letter (or pages, when long) of the letters program to
the account that posted the job, under the posting's application lookup id. It goes through the
messages' letters port, which is the wallet's one write path. Just before sealing, the posting is
read from the chain again (the page may have been open a while). Before anything is sealed the app
refuses a posting that is not open, a business name the poster no longer holds, and a posting
this account has applied to (core's applied marker in the vault's `applications` collection,
written when the application is sealed, before Shield is asked). A retry sends the same sealed
bytes, never a new seal. The application shows as sent only once the chain accepted every call.
Sending and giving up hold a Web Lock named for the application, so a second tab's Try again or
Give up is refused while the first sends. Once an attempt may have landed (Shield's answer was
unknown, or a page landed) the entry says so for good, and giving up then keeps the marker.

The business: every letter under one of its postings' lookup ids is opened with that posting's
hiring key, in the browser. The name in it is looked up on the names program and must be held by
a person's account. Core's applicant list drops a letter it already holds (the same one-time key).
A second application under a name already on the list is kept, beside the first, and marked.
Junk under the lookup id, a parcel naming another posting, a reserved name, a business's name or
the business's own name is set aside. A name found held by nobody, or by a business, is
remembered while the page is open: letters under it are not looked up again and do not count
toward the eight lookups of one read. Each accepted application becomes a conversation in
messages, shown on the business's side as "an application that says it is from" the name, never
as confirmed (`messages/seen.ts`), so the business cannot write in it yet (see below).

## What is not stopped (rule K-04)

- **A second account.** Applying once is this app's rule, kept in the applicant's vault. The
  letters program takes any letter from anyone, so a person with a second account, or another app,
  can apply again.
- **The sender.** A record does not say who sent it. The business checks that the name in an
  application is registered to a person, not that the name's holder sent it.
- **Writing on under the name.** Whoever wrote an application holds the conversation's key, so it
  can keep writing in that conversation under the name, and the business reads it there. Nothing
  confirms the name's holder wrote it, so the pages never say the name wrote it, and replying to
  applications is being built. The check that would allow it: the name's own account signs
  (Shield's `signMessage`) the posting id and the application's one-time public key, carried in the
  application and checked against the name's holder. That is Joshua's decision.
- **Two applications under one name.** Someone can apply under another person's name before or
  after them. Both are kept and the later one is marked; either may be the real one.
- **Closed postings.** This app sends nothing to a posting that is closed, ended or removed (read
  again just before sealing). The letters program delivers to any address, so a letter from
  another app, or sent before the posting closed, still arrives and is listed. Once the posting
  slice keeps a posting's closed state, applications read after closing can be marked.
- **Who can tell someone applied.** A posting's application id is worked out from its public id,
  with no secret. Shield's proving service sees the private inputs of `send` (the signing account,
  the poster's address and that id), so it can tell which account applied to which posting; it
  sees only the sealed text, never what was written. The applicant's own copy of a one-letter
  application carries the id too, so anyone who can read the applicant's letters can list the
  postings they applied to, and anyone who can read the business's letters can count the
  applications per posting.
- **Two tabs without Web Locks.** In a browser without them nothing stops two tabs sending the same
  sealed bytes; the business drops the second as a duplicate, but the fee is paid twice.
- **Junk.** Anyone can send letters under a posting's lookup id. Each is opened and set aside, which
  costs the business's browser some work; parcels already dealt with are not opened again while the
  page is open.
- **A second device.** A sent application is in the applicant's vault. Pages leave no copy for their
  sender, and a short letter's copy is not yet read back into "Your applications", so another
  device knows of an application only from a saved copy of the vault.
- **The hiring key.** Applications to a posting open only with the key made when it was posted. It
  is kept in the business's vault; on a device without it the page says so.

While the letters program is absent from chain's program table, every page renders and says
applying opens when it is live; a write is refused before Shield is asked.
