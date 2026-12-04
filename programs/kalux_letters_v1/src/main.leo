// kalux_letters_v1: the post box. A letter is a private record owned by its recipient, carrying
// bytes the app has already sealed under a key only the two parties hold. This program has no
// mapping and no on-chain code: it writes nothing public, so there is nothing on chain to count,
// limit or moderate.
//
// Three shapes of record:
//   Letter  a whole short message, up to LETTER_BYTES of sealed bytes.
//   Page    one page of a longer message, up to PAGE_BYTES each, up to MAX_PAGES pages, all
//           under the same lookup id and told apart by their page number.
//   Hello   the first message of a conversation, or the answer to one, up to PAGE_BYTES, and
//           the account that signed it (`from`).
//
// Packed bytes: a byte string cut into 31-byte chunks, each chunk one field (its bytes read as a
// little-endian unsigned integer), unused fields 0field, the true length beside it. The program
// checks the length against the capacity and treats the fields as opaque: it does not check that
// each field holds 31 bytes or that the fields past the length are zero. The app does, on every
// read.
//
// A lookup id is 32 bytes, packed by the same rule into two fields (31 bytes, then 1 byte). It
// lets the recipient's app find the next message of a conversation without opening the rest.
//
// Nothing in a Letter or a Page names its sender. A Hello does: `hello` sets `from` to the
// transaction's signer (`std::ctx::signer()`), which no input can choose, and `hello` refuses any
// caller but the signer: a program in the middle is refused. Without that, any program could call
// `hello` from inside one of its own functions, with a recipient and bytes its author chose, and
// the record would name whoever signed that transaction, though they never wrote the hello. So
// whoever holds a Hello holds a record, made by this program, naming the account that signed it
// and called `hello` directly: proof of who sent the first message, which the recipient keeps and
// could show. That is the point of it, and its cost.
//
// The program has no admin function. The constructor's @admin annotation names the account that
// may upgrade it during the beta; an upgrade could change what `send`, `send_page`, `send_many`
// and `hello` do with future letters (for example whom a copy goes to, or what `from` is set to),
// never their inputs or outputs. The
// app's pinned-edition check is what notices an upgrade (programs/README.md, "The admin").

// The zero address. Nobody holds its key, so a letter to it could never be read.
const NOBODY: address = aleo1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3ljyzc;

const LETTER_FIELDS: u32 = 32u32;
const LETTER_BYTES: u16 = 992u16;  // 32 fields of 31 bytes
const PAGE_FIELDS: u32 = 256u32;
const PAGE_BYTES: u16 = 7936u16;   // 256 fields of 31 bytes
const MAX_PAGES: u8 = 16u8;

fn has_lookup(lookup: [field; 2]) -> bool {
    return lookup[0u32] != 0field || lookup[1u32] != 0field;
}

program kalux_letters_v1.aleo {
    // A whole short message.
    record Letter {
        owner: address,
        lookup: [field; 2],
        length: u16,
        body: [field; 32],
    }

    // One page of a longer message. `page` counts from 0; `pages` is how many there are.
    record Page {
        owner: address,
        lookup: [field; 2],
        page: u8,
        pages: u8,
        length: u16,
        body: [field; 256],
    }

    // The first message of a conversation, or the answer to one: like a Page, and it names the
    // account that sent it. `from` is set here, to the transaction's signer; no caller can choose
    // it, and `hello` refuses any caller but the signer: a program in the middle is refused.
    record Hello {
        owner: address,
        from: address,
        lookup: [field; 2],
        length: u16,
        body: [field; 256],
    }

    // A short message to `to`, and the same letter to the signer, so the sender's own history
    // can be read back on any device.
    fn send(to: address, lookup: [field; 2], length: u16, body: [field; 32]) -> (Letter, Letter) {
        assert_neq(to, NOBODY);
        assert(has_lookup(lookup));
        assert(length >= 1u16 && length <= LETTER_BYTES);
        return (
            Letter { owner: to, lookup: lookup, length: length, body: body },
            Letter { owner: std::ctx::signer(), lookup: lookup, length: length, body: body },
        );
    }

    // One page of a longer message to `to`. No copy comes back to the sender.
    fn send_page(to: address, lookup: [field; 2], page: u8, pages: u8, length: u16, body: [field; 256]) -> Page {
        assert_neq(to, NOBODY);
        assert(has_lookup(lookup));
        assert(pages >= 1u8 && pages <= MAX_PAGES);
        assert(page < pages);
        assert(length >= 1u16 && length <= PAGE_BYTES);
        return Page { owner: to, lookup: lookup, page: page, pages: pages, length: length, body: body };
    }

    // The same short message to eight accounts, and one copy to the signer. With fewer than
    // eight recipients the app fills the unused places with the signer's own address; records'
    // owners are encrypted, so nothing on chain shows how many of the eight are real.
    fn send_many(to: [address; 8], lookup: [field; 2], length: u16, body: [field; 32]) -> (Letter, Letter, Letter, Letter, Letter, Letter, Letter, Letter, Letter) {
        for i: u32 in 0u32..8u32 {
            assert_neq(to[i], NOBODY);
        }
        assert(has_lookup(lookup));
        assert(length >= 1u16 && length <= LETTER_BYTES);
        return (
            Letter { owner: to[0u32], lookup: lookup, length: length, body: body },
            Letter { owner: to[1u32], lookup: lookup, length: length, body: body },
            Letter { owner: to[2u32], lookup: lookup, length: length, body: body },
            Letter { owner: to[3u32], lookup: lookup, length: length, body: body },
            Letter { owner: to[4u32], lookup: lookup, length: length, body: body },
            Letter { owner: to[5u32], lookup: lookup, length: length, body: body },
            Letter { owner: to[6u32], lookup: lookup, length: length, body: body },
            Letter { owner: to[7u32], lookup: lookup, length: length, body: body },
            Letter { owner: std::ctx::signer(), lookup: lookup, length: length, body: body },
        );
    }

    // A signed first message (or answer) to `to`, and the same record to the signer, so the
    // sender's own history can be read back on any device. Both name the signer as `from`. Only a
    // direct call from the signing account works: a program in the middle is refused, so no
    // program can make a hello in the name of whoever signs a transaction of its own.
    fn hello(to: address, lookup: [field; 2], length: u16, body: [field; 256]) -> (Hello, Hello) {
        assert_neq(to, NOBODY);
        assert(has_lookup(lookup));
        assert(length >= 1u16 && length <= PAGE_BYTES);
        let signer: address = std::ctx::signer();
        assert_eq(std::ctx::caller(), signer);
        return (
            Hello { owner: to, from: signer, lookup: lookup, length: length, body: body },
            Hello { owner: signer, from: signer, lookup: lookup, length: length, body: body },
        );
    }

    @admin(address = "aleo1z0hm7szzffq864307fvz3hc69xnyaqzy7dftdjcrf0lgnsc5my8sjuwd5z")
    constructor() {}
}
