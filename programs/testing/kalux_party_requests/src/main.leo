// Test only, never deployed. A second account inside kalux_requests_v1's tests: names it registers
// and answers it gives belong to kalux_party_requests.aleo, not to the test program
// (programs/README.md, "Tests").
import kalux_names_v1.aleo;
import kalux_requests_v1.aleo;

program kalux_party_requests.aleo {
    fn register(name: field, public kind: u8, public field_of_work: u8) -> Final {
        let f: Final = kalux_names_v1.aleo::register(name, kind, field_of_work);
        return final { f.run(); };
    }

    fn release() -> Final {
        let f: Final = kalux_names_v1.aleo::release();
        return final { f.run(); };
    }

    fn post(
        secret: field,
        public field_of_work: u8,
        public answer_key: kalux_requests_v1.aleo::AnswerKey,
        public days: u8,
        public body: kalux_requests_v1.aleo::Body,
    ) -> Final {
        let f: Final = kalux_requests_v1.aleo::post(secret, field_of_work, answer_key, days, body);
        return final { f.run(); };
    }

    fn close(secret: field) -> Final {
        let f: Final = kalux_requests_v1.aleo::close(secret);
        return final { f.run(); };
    }

    fn answer(public request: field, public reply: kalux_requests_v1.aleo::Reply) -> Final {
        let f: Final = kalux_requests_v1.aleo::answer(request, reply);
        return final { f.run(); };
    }

    // A program in the middle: the admin check must refuse this call even when the admin signs.
    fn set_request_fee(public fee: u64) -> Final {
        let f: Final = kalux_requests_v1.aleo::set_request_fee(fee);
        return final { f.run(); };
    }

    @noupgrade
    constructor() {}
}
