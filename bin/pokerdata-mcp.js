#!/usr/bin/env node
// stdio bridge to the hosted PokerData MCP server (see lib/index.js).
//
// POKERDATA_API_KEY  pdk_ key (the free Starter key works). Required: without
//                    it the server answers every request with a sign-in prompt.
// POKERDATA_MCP_URL  optional override of the endpoint.

import { runBridge } from "../lib/index.js";

// Do not call process.exit when input closes: when stdout is a pipe, writes
// are async and exiting would cut off any reply still buffered (e.g. a
// tools/list larger than 64 KB). Once the queue settles and stdout drains,
// the event loop empties and Node exits on its own with this code.
runBridge({
  url: process.env.POKERDATA_MCP_URL,
  key: process.env.POKERDATA_API_KEY,
}).then(() => {
  process.exitCode = 0;
});
