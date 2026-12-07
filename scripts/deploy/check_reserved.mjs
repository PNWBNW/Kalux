#!/usr/bin/env node
// Reads the chain for the keys of the reservation batches and reports the ones still missing
// (README.md, cli.ts). Takes no key and sends nothing: reads of public data only.
//
//   node scripts/deploy/check_reserved.mjs --help

import { run } from "./ts.mjs";

await run("checkReservedCommand");
