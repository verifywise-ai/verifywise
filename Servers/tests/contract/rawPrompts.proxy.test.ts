/**
 * The two ways past the raw prompt routes that the full app has to close.
 *
 * 1. The general proxy at /api/ai-gateway forwards what it is given to the gateway's
 *    /internal/*, where the original prompts are read. Whatever spelling of the path gets
 *    through, the gateway refuses it, because the request carries x-verifywise-proxy or no
 *    internal key (AIGateway/tests/unit/test_unit_raw_prompt_routes.py). That is shown here
 *    with the real http-proxy-middleware over real sockets. Jest maps that library to a
 *    mock and cannot load its ES modules, so the proxy runs in a plain Node process.
 * 2. Answers given before the raw prompt routes are reached must not be stored either.
 *
 * And the paths the frontend calls have to be the ones that are served: its own repository
 * module is run here, against this app and the proxy.
 *
 * Runs under `npm run test:unit` (no Postgres required).
 */
import { spawn, type ChildProcess } from "node:child_process";
import http from "node:http";
import net from "node:net";
import { join } from "node:path";

import "./testEnv";

const mockMay = jest.fn();
jest.mock("../../utils/rolePermissions.utils", () => ({
  ...jest.requireActual("../../utils/rolePermissions.utils"),
  requestHasPermission: () => mockMay(),
}));

const mockCall = jest.fn();
jest.mock("../../../Clients/src/infrastructure/api/networkServices", () => ({
  apiServices: {
    get: (url: string) => mockCall("GET", url),
    post: (url: string) => mockCall("POST", url),
    put: (url: string) => mockCall("PUT", url),
  },
}));

import { noStore } from "../../middleware/noStore.middleware";
import { createTestApp, createTestExpressApp } from "../integration/setup";

const REF = "3f2b8c1e-5d4a-4b6f-9e7d-0a1b2c3d4e5f";
const KEY = "test-internal-key";
const MARKER = "x-verifywise-proxy";

/**
 * routes/aiGateway.route.ts at the path app.ts mounts it, behind the body parser as there.
 * Only the sign-in is replaced, and the settings controller and permission lookup are left
 * out: they need a database and no path here reaches them.
 */
const PROXY = `
const fs = require("node:fs");
const Module = require("node:module");
const ts = require("typescript");
const express = require("express");
require.extensions[".ts"] = (module, file) =>
  module._compile(
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: { module: "commonjs", target: "es2022", esModuleInterop: true },
    }).outputText,
    file,
  );
const pass = (req, res, next) => next();
const signIn = (req, res, next) => {
  Object.assign(req, { userId: 42, organizationId: 7, role: "Admin" });
  next();
};
const replaced = {
  "../middleware/auth.middleware": { __esModule: true, default: signIn },
  "../controllers/aiGatewaySettings.ctrl": { updateGuardrailSettings: pass },
  "../utils/proxyPermissionFlag.utils": { createPermissionFlagMiddleware: () => pass },
};
const load = Module._load;
Module._load = (name, ...rest) => replaced[name] ?? load(name, ...rest);
const app = express();
app.use(express.json());
app.use("/api/ai-gateway", require("./routes/aiGateway.route.ts").default());
const server = app.listen(0, "127.0.0.1", () => console.log("port " + server.address().port));
`;

interface Seen {
  method: string;
  url: string;
  headers: http.IncomingHttpHeaders;
}

let app: http.Server;
let gateway: http.Server;
let proxy: ChildProcess;
let proxyPort: number;
let seen: Seen[] = [];

async function startProxy(gatewayUrl: string): Promise<number> {
  proxy = spawn(process.execPath, ["-e", PROXY], {
    cwd: join(__dirname, "../.."),
    env: { PATH: process.env.PATH, AI_GATEWAY_URL: gatewayUrl, AI_GATEWAY_INTERNAL_KEY: KEY },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  return new Promise((resolve, reject) => {
    const listen = (chunk: Buffer) => {
      output += chunk;
      const port = output.match(/^port (\d+)$/m)?.[1];
      if (port) resolve(Number(port));
    };
    proxy.stdout!.on("data", listen);
    proxy.stderr!.on("data", listen);
    proxy.on("exit", () => reject(new Error(`The proxy did not start: ${output.slice(-2000)}`)));
  });
}

beforeAll(async () => {
  gateway = http.createServer((req, res) => {
    seen.push({ method: req.method!, url: req.url!, headers: req.headers });
    req.resume();
    req.on("end", () => res.end("{}"));
  });
  await new Promise<void>((resolve) => gateway.listen(0, "127.0.0.1", resolve));
  const { port } = gateway.address() as net.AddressInfo;
  proxyPort = await startProxy(`http://127.0.0.1:${port}`);
  app = await createTestApp({
    bypassAuth: true,
    mockUser: { userId: 42, organizationId: 7, role: "Admin" },
  });
}, 30_000);
beforeEach(() => {
  mockMay.mockResolvedValue(false);
  seen = [];
});
afterAll(() => {
  gateway.closeAllConnections();
  gateway.close();
  proxy.kill();
});

/** Sends the path exactly as written, which no HTTP client library does. */
function send(
  port: number,
  method: string,
  path: string,
  headers: string[] = [],
  body = "",
): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, "127.0.0.1");
    let answer = "";
    // The proxy leaves out the body of a request with an Expect header, so the gateway waits
    // for it. What it was sent until then is what counts.
    socket.setTimeout(2000, () => socket.destroy());
    socket.on("data", (chunk) => (answer += chunk));
    socket.on("error", reject);
    socket.on("close", () => resolve(answer));
    const own = headers.some((h) => /^connection:/i.test(h)) ? [] : ["Connection: close"];
    const length = method === "POST" ? [`Content-Length: ${Buffer.byteLength(body)}`] : [];
    socket.write(
      [
        `${method} ${path} HTTP/1.1`,
        "Host: localhost",
        ...own,
        ...headers,
        ...length,
        "",
        body,
      ].join("\r\n"),
    );
  });
}

/** What the gateway refuses on its raw prompt routes. */
const refused = ({ headers }: Seen) => MARKER in headers || headers["x-internal-key"] !== KEY;

const LIST = [
  "/api/ai-gateway/raw-prompts",
  "/api/ai-gateway/raw-prompts/",
  "/api/ai-gateway//raw-prompts",
  "/API/AI-Gateway/raw-prompts",
  "/api/ai-gateway/RAW-PROMPTS",
  "/api/ai-gateway/%72aw-prompts",
  "/api/ai-gateway/raw%2Dprompts",
  "/api/ai-gateway/%2Fraw-prompts",
  "/api/ai-gateway/./raw-prompts",
  "/api/ai-gateway/x/../raw-prompts",
  "/api/ai-gateway/x/%2e%2e/raw-prompts",
  "/api/ai-gateway/x%2f..%2fraw-prompts",
  "/api/ai-gateway/../../internal/raw-prompts",
  "/api/ai-gateway/raw-prompts?limit=1",
  "/api/ai-gateway/raw-prompts%3Flimit=1",
  "/api/ai-gateway/raw-prompts;x=1",
  "/api/ai-gateway/mcp/audit/export/../../../raw-prompts",
];
const FORGED = [
  ["no extra header", []],
  ["an empty marker", ["x-verifywise-proxy:"]],
  ["the marker as a connection header", ["Connection: close, x-verifywise-proxy"]],
  ["the key as a connection header", ["Connection: close, x-internal-key"]],
  ["Expect: 100-continue", ["Expect: 100-continue"]],
  ["a key of its own", ["x-internal-key: guess", "Expect: 100-continue"]],
] as [string, string[]][];

describe("the general AI Gateway proxy and the original prompts", () => {
  it("forwards an ordinary call with the key and the marker (the real proxy runs)", async () => {
    await send(proxyPort, "GET", "/api/ai-gateway/spend");
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe("/internal/spend");
    expect(seen[0].headers).toMatchObject({ "x-internal-key": KEY, [MARKER]: "1" });
  });

  it.each(FORGED)("has every spelling of the path refused, with %s", async (_name, headers) => {
    const requests = LIST.flatMap((path) => {
      const [base, query] = path.split("?");
      const one = `${base.replace(/\/$/, "")}/${REF}/open${query ? `?${query}` : ""}`;
      const type = "Content-Type: application/json";
      return [
        send(proxyPort, "GET", path, headers),
        send(proxyPort, "POST", one, [type, ...headers], '{"log_id":1}'),
      ];
    });
    await Promise.all(requests);
    // Both routes were reached, or there was nothing to refuse.
    expect(seen.map(({ url }) => url)).toEqual(
      expect.arrayContaining([
        "/internal/raw-prompts",
        `/internal/raw-prompts/${REF}/open`,
        "/internal/%72aw-prompts",
      ]),
    );
    expect(seen.filter((request) => !refused(request))).toEqual([]);
  });
});

describe("Cache-Control of answers given before the routes are reached", () => {
  const RAW = "/api/v1/ai-gateway/raw-prompts";
  const JSON_TYPE = "Content-Type: application/json";

  it.each([
    ["a body that is not JSON", 400, "POST", `${RAW}/${REF}/read`, [JSON_TYPE], "{"],
    ["a page of another site", 500, "GET", RAW, ["Origin: https://elsewhere.example"], ""],
    ["a role without the permission", 403, "GET", RAW, [], ""],
    ["another spelling of the path", 403, "GET", "/API/v1/AI-Gateway/Raw-Prompts/", [], ""],
    ["a route that is not there", 404, "GET", `${RAW}/x/y`, [], ""],
  ] as [string, number, string, string, string[], string][])(
    "is no-store for %s",
    async (_name, status, method, path, headers, body) => {
      const answer = await send(
        (app.address() as net.AddressInfo).port,
        method,
        path,
        headers,
        body,
      );
      expect(answer).toMatch(new RegExp(`^HTTP/1.1 ${status} `));
      expect(answer.match(/^cache-control: .*$/gim)).toEqual(["Cache-Control: no-store"]);
      expect(seen).toEqual([]);
    },
  );

  it("is set before anything else can answer, such as the rate limiter", () => {
    const stack = (createTestExpressApp() as any).router.stack;
    expect(stack[0].handle).toBe(noStore);
  });

  it("is no-store for an unexpected error", async () => {
    mockMay.mockRejectedValue(new Error("connection lost"));
    const { port } = app.address() as net.AddressInfo;
    const answer = await send(port, "GET", RAW);
    expect(answer).toMatch(/^HTTP\/1.1 500 /);
    expect(answer).toMatch(/^Cache-Control: no-store\r$/m);
  });
});

describe("the paths the frontend calls", () => {
  // Not an import: tsc would then compile the frontend's sources into this package's build.
  const frontend = jest.requireActual<{
    listOriginalPrompts(filters: object, beforeId: number | null): Promise<unknown>;
    openOriginalPrompt(ref: string, logId?: number): Promise<unknown>;
    getRawPromptStoreStatus(): Promise<unknown>;
    setRawPromptStore(on: boolean): Promise<unknown>;
  }>("../../../Clients/src/application/repository/rawPrompts.repository");

  /** The method and path of one call of the frontend, whose axios adds /api. */
  async function called(call: () => Promise<unknown>): Promise<[string, string]> {
    mockCall.mockReset().mockResolvedValue({ data: { data: {}, enabled: false } });
    await call();
    expect(mockCall).toHaveBeenCalledTimes(1);
    const [method, path] = mockCall.mock.calls[0];
    return [method, `/api${path}`];
  }

  it.each([
    ["the list", () => frontend.listOriginalPrompts({}, null)],
    ["opening one", () => frontend.openOriginalPrompt(REF, 1)],
  ])("are routes of this app for %s, behind the permission", async (_name, call) => {
    const [method, path] = await called(call);
    const { port } = app.address() as net.AddressInfo;
    mockMay.mockClear();
    expect(await send(port, method, path)).toMatch(/^HTTP\/1.1 403 /);
    expect(mockMay).toHaveBeenCalledTimes(1);
    // A path under the general proxy would have reached the gateway, which refuses it.
    expect(path).not.toMatch(/^\/api\/ai-gateway/);
  });

  it.each([
    ["the status", () => frontend.getRawPromptStoreStatus(), "/internal/raw-prompts/status"],
    ["the switch", () => frontend.setRawPromptStore(true), "/internal/guardrails/settings"],
  ])("reach the gateway through the general proxy for %s", async (_name, call, gatewayPath) => {
    const [method, path] = await called(call);
    await send(proxyPort, method, path);
    expect(seen.map(({ url }) => url)).toEqual([gatewayPath]);
  });
});
