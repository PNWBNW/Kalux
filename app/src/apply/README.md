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
messages' letters port, which is the wallet's one write path. Before anything is sealed the app
refuses a posting that is not open, a business name the poster no longer holds, and a posting
this account has applied to (core's applied marker in the vault's `applications` collection,
written when the application is sealed, before Shield is asked). A retry sends the same sealed
bytes, never a new seal. The application shows as sent only once the chain accepted every call.

The business: every letter under one of its postings' lookup ids is opened with that posting's
hiring key, in the browser. The name in it is looked up on the names program and must be held by
a person's account. Core's applicant list drops a letter it already holds (the same one-time key);
this app also drops a second application under a name already on the list. Junk under the lookup
id, a parcel naming another posting, a reserved name, a business's name or the business's own
name is set aside. Each accepted application becomes a conversation in messages, so a reply goes
through messages to the account that holds the name.

## What is not stopped (rule K-04)

- **A second account.** Applying once is this app's rule, kept in the applicant's vault. The
  letters program takes any letter from anyone, so a person with a second account, or another app,
  can apply again.
- **The sender.** A record does not say who sent it. The business checks that the name in an
  application is registered to a person, not that the name's holder sent it. Its reply goes to the
  holder, so someone writing under another person's name never reads the reply.
- **Taking someone's place.** Because the first application under a name is the one kept, someone
  who applies first under another person's name keeps that person's own application to the posting
  out of the list.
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
