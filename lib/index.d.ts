/** Hosted PokerData MCP endpoint. */
export declare const DEFAULT_URL: string;

/** Version of this package. */
export declare const VERSION: string;

export interface BridgeOptions {
  /** MCP endpoint; defaults to https://pokerdata.io/api/mcp. */
  url?: string;
  /** pdk_ API key, sent as a Bearer token. */
  key?: string;
  /** fetch implementation; defaults to the global fetch. */
  fetch?: typeof fetch;
}

export interface RunBridgeOptions extends BridgeOptions {
  /** Where JSON-RPC lines are read from; defaults to process.stdin. */
  input?: NodeJS.ReadableStream;
  /** Where replies are written; defaults to process.stdout. */
  output?: NodeJS.WritableStream;
}

/** JSON-RPC 2.0 message or batch as returned by the server. */
export type JsonRpcReply = Record<string, unknown> | unknown[];

/** Request headers for the hosted server. */
export declare function buildHeaders(key?: string): Record<string, string>;

/**
 * Forward one newline-delimited JSON-RPC message. Resolves to the reply to
 * write, or undefined when there is none (notifications).
 */
export declare function forwardLine(
  line: string,
  options?: BridgeOptions,
): Promise<JsonRpcReply | undefined>;

/** Read lines from input, forward them in order, write replies to output. */
export declare function runBridge(options?: RunBridgeOptions): Promise<void>;
