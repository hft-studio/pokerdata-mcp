// stdio bridge to the hosted PokerData MCP server.
//
// Reads newline-delimited JSON-RPC from an input stream, POSTs each message
// to https://pokerdata.io/api/mcp and writes the reply to an output stream.
// The server does all the work; this module only exists for MCP clients that
// speak stdio. bin/pokerdata-mcp.js runs it on stdin/stdout.

import { createInterface } from "node:readline";
import { readFileSync } from "node:fs";

export const DEFAULT_URL = "https://pokerdata.io/api/mcp";

export const VERSION = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
).version;

/**
 * Build the request headers for the hosted server.
 * @param {string} [key] pdk_ API key; omitted when empty.
 */
export function buildHeaders(key) {
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    "User-Agent": `pokerdata-mcp/${VERSION}`,
  };
  const k = (key || "").trim();
  if (k) headers.Authorization = `Bearer ${k}`;
  return headers;
}

function errorReply(msg, code, message) {
  if (!msg || msg.id === undefined || msg.id === null) return undefined;
  return { jsonrpc: "2.0", id: msg.id, error: { code, message } };
}

/**
 * Forward one JSON-RPC line to the server.
 * Resolves to the reply object to write, or undefined when there is none
 * (a notification, or an error for a message without an id).
 * @param {string} line
 * @param {{ url?: string, key?: string, fetch?: typeof fetch }} [options]
 */
export async function forwardLine(line, options = {}) {
  const url = options.url || DEFAULT_URL;
  const doFetch = options.fetch || globalThis.fetch;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } };
  }
  let res;
  try {
    res = await doFetch(url, { method: "POST", headers: buildHeaders(options.key), body: line });
  } catch (err) {
    return errorReply(msg, -32000, `Could not reach ${url}: ${err.message}`);
  }
  if (res.status === 202) return undefined; // notifications get no reply
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return errorReply(msg, -32000, `Unexpected ${res.status} response from ${url}`);
  }
  // Errors raised before the server read the message carry id null; give
  // them back the caller's id so the client can match the reply.
  if (!Array.isArray(body) && body && body.id === null && msg.id !== undefined) {
    body.id = msg.id;
  }
  return body;
}

/**
 * Run the bridge: read lines from `input`, forward them in order, write each
 * reply as one line to `output`. Resolves once input closes and every reply
 * has been written.
 * @param {{ input?: NodeJS.ReadableStream, output?: NodeJS.WritableStream,
 *           url?: string, key?: string, fetch?: typeof fetch }} [options]
 */
export function runBridge(options = {}) {
  const input = options.input || process.stdin;
  const output = options.output || process.stdout;
  const rl = createInterface({ input });
  let queue = Promise.resolve();
  rl.on("line", (line) => {
    if (!line.trim()) return;
    queue = queue.then(async () => {
      const reply = await forwardLine(line, options);
      if (reply !== undefined) output.write(JSON.stringify(reply) + "\n");
    });
  });
  return new Promise((resolve) => {
    rl.on("close", () => queue.then(resolve));
  });
}
