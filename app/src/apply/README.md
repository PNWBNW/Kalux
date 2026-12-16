# Applying to a job

Both sides of an application, as functions over the vault, the letters port and the names
program. The pages are in `components/apply`; the words in `components/apply/copy.ts`, with those
for resume facts in `facts_copy.ts` and for credentials in `credentials_copy.ts`.

| File | What |
|---|---|
| `service.ts` | Drafting (exactly what will be sent), applying, retrying, giving up; the business reading its applications; what the pages read |
| `applying.ts` | The app's own vault collection `applying`: applications sealed and handed to Shield, not yet on chain, and the title of each posting applied to |
| `view.ts` | Rows for "Your applications" and for the applications received on one posting, each received one with its attached facts checked by the reader's check and the other applications on the posting under the same root |
| `room.ts` | How much room one hello record has left, in bytes, before anything is sealed: what each resume fact costs, what the attached credentials take, how many more facts fit, and what to leave off when it does not fit |
| `credentials.ts` | Credentials in an application: the kept ones to pick from, their bound presentations made from the vault, and the business's check of each against the hello's sender |
| `interview.ts` | The interview message (the hand-off's part 6): `sendInterview` from the business's side of a conversation an application began, `interviewOpen`, `interviewProblems` (core's text rules: when and where one line of 200 bytes, the note 2,000), `interviewGoes` (one letter, or maybe pages) |
| `test_support.ts` | Tests only: a business with a posting and its hiring key, a worker, over the messages' fake chain |
| `apply.test.ts` | The logic over the fake chain and the fake wallet |
| `facts.test.ts` | Applying with 0, 1 and many resume facts over the fake chain: the business checks them, the same root links two applications, a changed disclosure shows as failed, the room is refused before sealing, lock and reopen |
| `credentials.test.ts` | Applying with credentials over the fake chain and a scripted explorer: checked against the sender, set apart when bound to another account or none, a fifth refused, too long refused with what to drop, the room equal to the draft, lock and reopen, credentials that do not read, one credential sent twice |
| `interview.test.ts` | The interview over the fake chain: one approval, sealed, read back exactly by the applicant, a time and a place of 200 bytes with a note of 350 in one letter, the application at "interview" on both sides; each field refused beside a twin that goes; only the business's side of an open application |
| `damaged_rows.test.ts` | The page data with one row that will not open (the resume, the credentials, an applicant list, a conversation; DAMAGED and ROLLED_BACK): the rest still reads, and any other error still throws |
| `facts_shield.test.ts` | Facts and credentials through the wallet's real write path and fake Shield, with the letters program put in chain's table for that test only |

## How it works

The applicant: core's `application` message (the posting, the applicant's registered name, a
note of up to 2,000 bytes, and a disclosure of the resume facts they pick, or none) is sealed by crypto's application exchange
to the posting's hybrid hiring key (P-256 and ML-KEM-768, published with the posting) and sent as
one record of the letters program's `hello` function to the account that posted the job, under the
posting's application lookup id. Shield asks the person to sign it, and the program writes their
account into the record as its sender. The parcel is the applicant's hybrid answer to the hiring
key (1,122 bytes) followed by the sealed envelope; an application must fit one hello record
(7,936 bytes), and one that does not is refused before anything is sealed. It goes through the
messages' letters port, which is the wallet's one write path. Just before sealing, the posting is
read from the chain again (the page may have been open a while). Before anything is sealed the app
refuses a posting that is not open, a business name the poster no longer holds, a hiring key
without its ML-KEM part, and a posting
this account has applied to (core's applied marker in the vault's `applications` collection,
written when the application is sealed, before Shield is asked). A retry sends the same sealed
bytes, never a new seal. The application shows as sent only once the chain accepted every call.
Sending and giving up hold a Web Lock named for the application, so a second tab's Try again or
Give up is refused while the first sends. Once an attempt may have landed (Shield's answer was
unknown, or a page landed) the entry says so for good, and giving up then keeps the marker.

The business: every hello record under one of its postings' lookup ids is opened with that
posting's hiring key (its P-256 pair and ML-KEM seed, in the vault's keys collection), in the
browser. The name in it is looked up on the names program: it must be held by a person's account,
and that account must be the record's sender. An application whose sender does not hold the name
it carries is refused as forged. Core's applicant list drops one it already holds (the same
one-time key). A second application from the name's account is kept, beside the first, and
marked. Junk under the lookup id, a parcel naming another posting, a reserved name, a business's
name or the business's own name is set aside. A name found held by nobody, or by a business, is
remembered while the page is open: letters under it are not looked up again and do not count
toward the eight lookups of one read. Each accepted application becomes a connected conversation
in messages, under the pair key of the applicant's answer, shown as an application from the name:
the business can reply in it.

## Resume facts

The applicant picks facts from their resume with the same picker as Show facts. The page builds the
very disclosure that will go and runs the business's own check on it, so it shows exactly what the
business will see and lists what stays hidden. When the application is sent, the facts are read
from the vault again by their words (a fact changed in another tab is refused, nothing sent), the
resume gets a root if it has none, and the disclosure goes in the body, inside the sealed parcel.
Attaching nothing is allowed.

Room: each fact's entry in a disclosure costs about 360 bytes (its place, a 32-byte salt and six
32-byte hashes, in base64url) plus the base64url of the fact's record; the disclosure's wrapper
costs 109 bytes more. A seven-letter skill is 406 bytes, a typical job about 590, the longest job
the resume takes 2,330. A bare application with a 31-character name and no note is 1,375 bytes of
the 7,936, which leaves room for about 15 short skills or about 10 typical jobs; a 2,000-byte note
leaves room for about 10 and 7. `room.ts` gives the exact count for the facts picked (a test holds
it equal to what the draft measures), the page shows it, and an application that does not fit is
refused before anything is sealed, with the most facts that would fit.

The business opens each application and runs `checkResumeDisclosure` on its disclosure: every
proof against the root, a place or a fact shown twice refused, the full root shown. Facts that pass
are shown as proven to belong to the resume behind that root, never as true; the rest of the resume
stays hidden. A disclosure that fails is shown as failed, and the name and note still read.
Applications on one posting whose disclosures carry the same full root are marked next to each
application: under one name, as parts of one resume; under two or more names, with a warning that
names the others, because one applicant may carry facts from another person's resume, or one
person holds both names. Each set of facts that passes carries a line saying it is not proof that
any fact is true. Applications to two different postings are not compared.

## Credentials

The applicant attaches up to four credentials they keep (the `credentials` collection the
credentials slice writes), each with the fields they tick; a credential's kind and its expiry
always go. Every one is bound: core's `presentCredential` names this account and the credential's
secret, made from the vault with the same code as the Show page (`../credentials/held.ts`). The
presentations go in the application's body (`credentials`, absent when there are none), inside
the sealed parcel. Before sending, the page runs the check the business's app runs, on the very
presentations that will go, with this account as the sender. A name warning can differ: the
business compares issuer names with the names it knows, and the applicant's preview uses this
account's. When the application is sent they are made from the vault again; one no longer
kept, picked twice, or with no field ticked is refused before anything is sealed.

Room, in bytes: a bound credential takes about 1,000 bytes with one short field, about 1,300
with two, about 2,300 for an employment with five fields and no summary, and up to about 4,200 with
every field at its longest and a 1,000-byte summary (a test holds the first and the last). The list adds 17 bytes and
a comma between two. The count of four (core's `MAX_APPLICATION_CREDENTIALS`) is a ceiling only:
four two-field skills fit beside a 31-character name, two of the longest do not. `room.ts`
measures the application exactly as the draft does (a test holds them equal) and, when it does not
fit, says what to leave off: each single credential or fact whose removal alone makes it fit, the
smallest loss first, or, when none does, the fewest together, the one that saves most first. The
page shows that line inside the refusal, before Shield is asked.

The business runs the reader's check (`../credentials/reader.ts`, the Check page's code) on each
credential of an application it opened, with `where: "application"` and the hello's sender (the
conversation's other account) as the account it must be bound to. Each report says "Checked" only
for an active credential within its expiry, issued to that account; one replaced or withdrawn, or
past its expiry, says so first. One issued to another account, or not tied to any, is set apart,
below the others. One that fails is shown as failed, and the rest of the application still reads.
This app never attaches one credential twice, but another app can: a repeat (the same issuer and
id as an earlier one, `repeatsOf`) is shown once, with a line naming the first, so it reads as one
vouch. On the applicant's side, credentials that do not read are said not to read, never that
none is kept.
While the credentials or names program is absent from chain's table, each says the check cannot
read yet, on both sides.

## The interview message

The business answers an application with a time, a place and a note: core's `interview` message,
sent sealed in the conversation the application began, from the form on that conversation's page
(`components/apply/Interview.tsx`). It is offered on the business's side only, while the two are
connected and the application is sent, seen or already at an interview. One approval when the
sealed message fits one letter, as a time, a place and a short note do; a long note may go as
pages, one approval each, and the form says so before it is sent. The other side sees the three
texts in the conversation, `where` as text with a button that copies it, never as a link, whatever
it holds; the pages ask phones not to turn numbers or addresses into links. Kalux hosts nothing
else: no call, no calendar entry, no reminder.

## What is not stopped (rule K-04)

- **A second account.** Applying once is this app's rule, kept in the applicant's vault. The
  letters program takes any letter from anyone, so a person with a second account, or another app,
  can apply again.
- **Not deniable.** An application is signed, and the record names the applicant's account as its
  sender. That is how the business knows the name's holder sent it. The cost: the business keeps a
  record proving which account applied, so the applicant cannot deny it later.
- **Two applications from one name.** The name's account can apply twice from another device or
  another app. Both are kept and the later one is marked.
- **Long applications.** An application goes as one hello record. A note with many resume facts
  or long credentials can be too long for it; the page says how many more facts fit and what to
  leave off, and refuses before anything is sealed.
- **What a credential proves.** That its issuer committed to the words shown and that the chain
  holds it under the issuer's account and name, issued to the account that sent the application.
  Not that the words are true. A business can keep the presentation and show it to others: it is
  bound to the applicant's account, so it names them wherever it goes.
- **Linked applications.** Every application with facts carries the resume's root until the
  applicant changes the resume or makes a new root. Businesses who compare roots can tell they were
  shown parts of one resume. The Apply panel says so and offers "Make a new root". A fact sent
  under both the old and the new root still reads the same, so its words can link the two.
- **Whose facts.** The facts carry no name. This app attaches only the applicant's own resume, but
  another app could attach facts shown from someone else's resume. The business's page says so,
  and warns next to applications under different names that share a root.
- **Closed postings.** This app sends nothing to a posting that is closed, ended or removed (read
  again just before sealing). The letters program delivers to any address, so a letter from
  another app, or sent before the posting closed, still arrives and is listed. Once the posting
  slice keeps a posting's closed state, applications read after closing can be marked.
- **Who can tell someone applied.** A posting's application id is worked out from its public id,
  with no secret. Shield's proving service sees the private inputs of `hello` (the signing account,
  the poster's address and that id), so it can tell which account applied to which posting; it
  sees only the sealed text, never what was written. The applicant's own copy of an
  application carries the id too, so anyone who can read the applicant's letters can list the
  postings they applied to, and anyone who can read the business's letters can count the
  applications per posting.
- **Two tabs without Web Locks.** In a browser without them nothing stops two tabs sending the same
  sealed bytes; the business drops the second as a duplicate, but the fee is paid twice.
- **Junk.** Anyone can send records under a posting's lookup id. Each is opened and set aside, which
  costs the business's browser some work; parcels already dealt with are not opened again while the
  page is open.
- **A second device.** A sent application is in the applicant's vault. The program gives the
  applicant a copy of the record, but the copy is not yet read back into "Your applications", so
  another device knows of an application only from a saved copy of the vault.
- **The hiring key.** Applications to a posting open only with the key made when it was posted. It
  is kept in the business's vault; on a device without it the page says so.

While the letters program is absent from chain's program table, every page renders and says
applying opens when it is live; a write is refused before Shield is asked.
