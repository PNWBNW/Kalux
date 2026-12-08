// kalux_requests_v1: customers' requests for work, one field of work each, and businesses'
// sealed answers.
//
// What this program can and cannot do without a server (programs/README.md, kalux_requests_v1):
//
//   - A request is listed under exactly one field of work, and only an account holding a business
//     name registered in that field (kalux_names_v1) can answer it. That is enforced here.
//   - A request's words are NOT sealed to that field: there is no key only a field's businesses
//     hold, and nobody to hand one out. Anyone who reads the chain can read a request's body. The
//     app shows a request only on its field's board, and it must keep anything that names the
//     customer out of the body.
//   - The customer's account is never stored and never an input: a request is keyed by its id,
//     the hash of a secret only the customer holds (`request_id`, below), computed in the circuit
//     from that secret, which is a private input. Closing it takes the same secret. A transaction
//     still shows who paid its fee when the fee is public.
//   - An answer is sealed by the business's app to the answer key the request carries (a public
//     key made for this one request, sized for a hybrid key: P-256 plus ML-KEM), and stored here.
//     Only the holder of the private half can read it. Which business answered which request, and
//     when, is public.
//
//   post     a new request, keyed by the hash of the customer's secret
//   close    closes it for good; takes the secret, never the account
//   answer   a business in the request's field answers it, once, while it is open
//   remove   the admin's moderation tool: the request stays on chain, marked removed
//
// The board is read by index without a server: `board_count[0u8]` and `board_at[i]` for every
// request, `field_count[f]` and `field_at` for one field of work, and `answer_count[id]` and
// `answer_at` for the businesses that answered one request.
//
// The admin is the program's owner, the account that deployed it, which the constructor's @admin
// annotation fixes. Its functions accept only a direct call from that account.
//
// No fee in v1: fee amounts and where fees go are not decided. This program imports no token
// program and moves no money. `settings[REQUEST_FEE]` is 0 today and `post` requires it to be 0.

import kalux_names_v1.aleo;

// kalux_names_v1's kind for a business.
const KIND_BUSINESS: u8 = 1u8;

// A request's status.
const OPEN: u8 = 1u8;
const CLOSED: u8 = 2u8;
const REMOVED: u8 = 3u8;

// One block every 3 seconds is 28,800 blocks a day. A request is open for 1 to 30 of those days.
// While blocks come faster than one every 3 seconds, as they do on testnet (about 2.2 seconds on
// 2026-12-08, so a day of blocks is about 17 hours), a request is open for fewer 24-hour days.
const BLOCKS_PER_DAY: u32 = 28_800u32;
const MAX_DAYS: u8 = 30u8;

// The body: title, area and description, packed and compressed by the app.
const BODY_BYTES: u16 = 1488u16; // 48 fields of 31 bytes

// The answer key: a P-256 public key and an ML-KEM encapsulation key (1,568 bytes for
// ML-KEM-1024), as the app lays them out. At least a P-256 key, at most 52 fields.
const MIN_KEY_BYTES: u16 = 33u16;
const KEY_BYTES: u16 = 1612u16; // 52 fields of 31 bytes

// An answer: bytes the business's app sealed to the answer key.
const REPLY_BYTES: u16 = 2976u16; // 96 fields of 31 bytes

// "KALUX::REQUEST_ID::v1" in ASCII: the domain tag of a request's id.
const REQUEST_ID_TAG: [u8; 21] = [
    75u8, 65u8, 76u8, 85u8, 88u8, 58u8, 58u8, 82u8, 69u8, 81u8, 85u8, 69u8, 83u8, 84u8, 95u8, 73u8,
    68u8, 58u8, 58u8, 118u8, 49u8,
];

// Keys of `settings`.
const REQUEST_FEE: u8 = 0u8;   // must be 0 for `post` to run

// The request as the board holds it. No account: nothing here names the customer.
export struct Request {
    field_of_work: u8,  // 1 to 255: the one field whose businesses may answer
    posted_at: u32,
    updated_at: u32,
    expires_at: u32,    // no answer from this height on
    status: u8,         // 1 open, 2 closed, 3 removed
}

// The packed body and its true length in bytes.
export struct Body {
    length: u16,
    words: [field; 48],
}

// The public key answers are sealed to, packed, and its true length in bytes.
export struct AnswerKey {
    length: u16,
    words: [field; 52],
}

// The sealed bytes of an answer, packed, and their true length.
export struct Reply {
    length: u16,
    words: [field; 96],
}

// An answer as the board holds it.
export struct Answer {
    business_key: field,  // the key of the answering account's business name in kalux_names_v1
    answered_at: u32,
    length: u16,
    words: [field; 96],
}

// An answer's key: the request and the account that answered it. One answer per account.
export struct AnswerRef {
    request: field,
    business: address,
}

// A key of the per-request index of answers.
export struct AnswerSlot {
    request: field,
    index: u32,
}

// A key of the per-field index.
export struct FieldSlot {
    field_of_work: u8,
    index: u32,
}

// A request's id: the first 31 bytes of SHA3-256 over the tag and the secret's 31 bytes, read as
// a little-endian unsigned integer. Fails when the secret is 0 or has anything set above its 31
// bytes. The id is computed from the secret in the same proof that takes it, so only the holder
// of the secret can post or close a request with that id.
fn request_id(secret: field) -> field {
    assert_neq(secret, 0field);
    let bits: [bool; 253] = Serialize::to_bits_raw(secret);
    for k: u32 in 248u32..253u32 {
        assert(!bits[k]);
    }
    let input: [u8; 52] = [0u8; 52];
    for i: u32 in 0u32..21u32 {
        input[i] = REQUEST_ID_TAG[i];
    }
    for i: u32 in 0u32..31u32 {
        let b: u8 = 0u8;
        for j: u32 in 0u32..8u32 {
            b = b + (bits[i * 8u32 + j] ? (1u8 << j) : 0u8);
        }
        input[21u32 + i] = b;
    }
    let digest: [bool; 256] = SHA3_256::hash_to_bits_raw(input);
    let out: [bool; 253] = [false; 253];
    for i: u32 in 0u32..248u32 {
        out[i] = digest[i];
    }
    return Deserialize::from_bits_raw::[field](out);
}

program kalux_requests_v1.aleo {
    // request id => the request.
    mapping requests: field => Request;
    // request id => its body.
    mapping bodies: field => Body;
    // request id => the key its answers are sealed to.
    mapping answer_keys: field => AnswerKey;
    // 0u8 => how many requests were ever posted.
    mapping board_count: u8 => u32;
    // i => the id of the i-th request ever posted, counting from 0.
    mapping board_at: u32 => field;
    // field of work => how many requests were ever posted in it.
    mapping field_count: u8 => u32;
    // (field of work, i) => the id of the i-th request ever posted in that field.
    mapping field_at: FieldSlot => field;
    // (request id, answering account) => the answer.
    mapping answers: AnswerRef => Answer;
    // request id => how many answers it got.
    mapping answer_count: field => u32;
    // (request id, i) => the account that gave its i-th answer.
    mapping answer_at: AnswerSlot => address;
    // REQUEST_FEE, set by the admin. Unset means 0.
    mapping settings: u8 => u64;

    // Posts a request. `secret` is private and never leaves the proof; its hash is the request's
    // id. Nothing names the account that posts.
    fn post(
        private secret: field,
        public field_of_work: u8,
        public answer_key: AnswerKey,
        public days: u8,
        public body: Body,
    ) -> Final {
        let id: field = request_id(secret);
        assert(field_of_work >= 1u8);
        assert(answer_key.length >= MIN_KEY_BYTES && answer_key.length <= KEY_BYTES);
        assert(days >= 1u8 && days <= MAX_DAYS);
        assert(body.length >= 1u16 && body.length <= BODY_BYTES);
        let open_for: u32 = (days as u32) * BLOCKS_PER_DAY;
        return final {
            assert_eq(settings.get_or_use(REQUEST_FEE, 0u64), 0u64);
            assert(!requests.contains(id));
            let height: u32 = std::ctx::block_height();
            requests.set(id, Request {
                field_of_work: field_of_work,
                posted_at: height,
                updated_at: height,
                expires_at: height + open_for,
                status: OPEN,
            });
            bodies.set(id, body);
            answer_keys.set(id, answer_key);
            let n: u32 = board_count.get_or_use(0u8, 0u32);
            board_at.set(n, id);
            board_count.set(0u8, n + 1u32);
            let in_field: u32 = field_count.get_or_use(field_of_work, 0u32);
            field_at.set(FieldSlot { field_of_work: field_of_work, index: in_field }, id);
            field_count.set(field_of_work, in_field + 1u32);
        };
    }

    // Closes an open request for good, expired or not. Takes the secret, so only the customer who
    // holds it can close; the account that signs is not checked and not stored.
    fn close(private secret: field) -> Final {
        let id: field = request_id(secret);
        return final {
            let current: Request = requests.get(id);
            assert_eq(current.status, OPEN);
            requests.set(id, with_status(current, CLOSED, std::ctx::block_height()));
        };
    }

    // Answers an open, unexpired request. The caller must hold a business name registered in the
    // request's field of work, and may answer each request once. `reply` is sealed by the app to
    // the request's answer key; to this program it is opaque bytes.
    fn answer(public request: field, public reply: Reply) -> Final {
        assert(reply.length >= 1u16 && reply.length <= REPLY_BYTES);
        let business: address = std::ctx::caller();
        let at: AnswerRef = AnswerRef { request: request, business: business };
        return final {
            let current: Request = requests.get(request);
            let height: u32 = std::ctx::block_height();
            assert_eq(current.status, OPEN);
            assert(height < current.expires_at);
            // The caller's own name: name_of holds it while the caller owns it.
            let name_key: field = kalux_names_v1.aleo::name_of.get(business);
            let name: kalux_names_v1.aleo::NameInfo = kalux_names_v1.aleo::info.get(name_key);
            assert_eq(name.kind, KIND_BUSINESS);
            assert_eq(name.field_of_work, current.field_of_work);
            assert(!answers.contains(at));
            answers.set(at, Answer {
                business_key: name_key,
                answered_at: height,
                length: reply.length,
                words: reply.words,
            });
            let n: u32 = answer_count.get_or_use(request, 0u32);
            answer_at.set(AnswerSlot { request: request, index: n }, business);
            answer_count.set(request, n + 1u32);
        };
    }

    // Admin: marks a request removed, open or closed. Nobody can answer or close it after.
    fn remove(public request: field) -> Final {
        let admin_caller: address = std::ctx::caller();
        return final {
            assert_eq(admin_caller, std::ctx::program_owner());
            let current: Request = requests.get(request);
            assert_neq(current.status, REMOVED);
            requests.set(request, with_status(current, REMOVED, std::ctx::block_height()));
        };
    }

    // Admin: the request fee. `post` runs only while it is 0, so any other value stops new
    // requests until an upgrade adds a paid path.
    fn set_request_fee(public fee: u64) -> Final {
        let admin_caller: address = std::ctx::caller();
        return final {
            assert_eq(admin_caller, std::ctx::program_owner());
            settings.set(REQUEST_FEE, fee);
        };
    }

    final fn with_status(r: Request, status: u8, height: u32) -> Request {
        return Request {
            field_of_work: r.field_of_work,
            posted_at: r.posted_at,
            updated_at: height,
            expires_at: r.expires_at,
            status: status,
        };
    }

    @admin(address = "aleo1z0hm7szzffq864307fvz3hc69xnyaqzy7dftdjcrf0lgnsc5my8sjuwd5z")
    constructor() {}
}
