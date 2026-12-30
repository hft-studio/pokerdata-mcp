import { test } from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildHeaders, forwardLine, runBridge, VERSION } from "../lib/index.js";

function fakeFetch(status, body, seen = []) {
  return async (url, init) => {
    seen.push({ url, init });
    return { status, text: async () => (typeof body === "string" ? body : JSON.stringify(body)) };
  };
}

test("buildHeaders adds the key only when given", () => {
  assert.equal(buildHeaders().Authorization, undefined);
  assert.equal(buildHeaders("  ").Authorization, undefined);
  assert.equal(buildHeaders(" pdk_x ").Authorization, "Bearer pdk_x");
  assert.equal(buildHeaders()["User-Agent"], `pokerdata-mcp/${VERSION}`);
});

test("forwardLine posts the line and returns the reply", async () => {
  const seen = [];
  const line = '{"jsonrpc":"2.0","id":1,"method":"tools/list"}';
  const reply = await forwardLine(line, {
    url: "https://example.test/mcp",
    key: "pdk_k",
    fetch: fakeFetch(200, { jsonrpc: "2.0", id: 1, result: { tools: [] } }, seen),
  });
  assert.deepEqual(reply, { jsonrpc: "2.0", id: 1, result: { tools: [] } });
  assert.equal(seen[0].url, "https://example.test/mcp");
  assert.equal(seen[0].init.method, "POST");
  assert.equal(seen[0].init.body, line);
  assert.equal(seen[0].init.headers.Authorization, "Bearer pdk_k");
});

test("forwardLine answers a parse error", async () => {
  const reply = await forwardLine("not json", { fetch: fakeFetch(200, {}) });
  assert.deepEqual(reply, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
});

test("forwardLine returns nothing for a 202 notification", async () => {
  const reply = await forwardLine('{"jsonrpc":"2.0","method":"notifications/initialized"}', {
    fetch: fakeFetch(202, ""),
  });
  assert.equal(reply, undefined);
});

test("forwardLine gives the caller's id back to an id-null error", async () => {
  const reply = await forwardLine('{"jsonrpc":"2.0","id":7,"method":"x"}', {
    fetch: fakeFetch(401, { jsonrpc: "2.0", id: null, error: { code: -32001, message: "sign in" } }),
  });
  assert.equal(reply.id, 7);
  assert.equal(reply.error.message, "sign in");
});

test("forwardLine reports a network failure and a non-JSON body", async () => {
  const down = await forwardLine('{"jsonrpc":"2.0","id":2,"method":"x"}', {
    url: "https://down.test",
    fetch: async () => {
      throw new Error("ECONNREFUSED");
    },
  });
  assert.equal(down.id, 2);
  assert.match(down.error.message, /Could not reach https:\/\/down\.test: ECONNREFUSED/);

  const html = await forwardLine('{"jsonrpc":"2.0","id":3,"method":"x"}', {
    fetch: fakeFetch(502, "<html>bad gateway</html>"),
  });
  assert.equal(html.id, 3);
  assert.match(html.error.message, /Unexpected 502 response/);
});

test("runBridge keeps replies in order and skips blank lines", async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  let out = "";
  output.on("data", (d) => (out += d));
  const delays = { 1: 30, 2: 0 };
  const fetch = async (_url, init) => {
    const { id } = JSON.parse(init.body);
    await new Promise((r) => setTimeout(r, delays[id]));
    return { status: 200, text: async () => JSON.stringify({ jsonrpc: "2.0", id, result: {} }) };
  };
  const done = runBridge({ input, output, fetch });
  input.write('{"jsonrpc":"2.0","id":1,"method":"a"}\n\n');
  input.end('{"jsonrpc":"2.0","id":2,"method":"b"}\n');
  await done;
  const ids = out.trim().split("\n").map((l) => JSON.parse(l).id);
  assert.deepEqual(ids, [1, 2]);
});

test("the bin bridges stdin to a server and exits 0", async () => {
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const { id } = JSON.parse(body);
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ jsonrpc: "2.0", id, result: { auth: req.headers.authorization } }));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  const bin = fileURLToPath(new URL("../bin/pokerdata-mcp.js", import.meta.url));
  const child = spawn(process.execPath, [bin], {
    env: { ...process.env, POKERDATA_MCP_URL: `http://127.0.0.1:${port}/mcp`, POKERDATA_API_KEY: "pdk_t" },
  });
  let out = "";
  child.stdout.on("data", (d) => (out += d));
  child.stdin.end('{"jsonrpc":"2.0","id":5,"method":"tools/list"}\n');
  const code = await new Promise((r) => child.on("close", r));
  server.close();
  assert.equal(code, 0);
  assert.deepEqual(JSON.parse(out), { jsonrpc: "2.0", id: 5, result: { auth: "Bearer pdk_t" } });
});
