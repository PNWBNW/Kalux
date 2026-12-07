#!/usr/bin/env node
// Writes or checks the reservation batch file and its manifest (README.md, cli.ts).
// Takes no key and uses no network.
//
//   node scripts/deploy/reservation_batches.mjs --help

import { run } from "./ts.mjs";

await run("reservationBatches");
