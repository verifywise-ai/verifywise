/**
 * The webhooks article of the user guide: its two receivers are started as they
 * are printed and get requests signed by our own signer.
 */
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { ChildProcess, spawn, SpawnOptions } from "child_process";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { AddressInfo, connect, createServer } from "net";
import { tmpdir } from "os";
import { join } from "path";
import { webhooksContent } from "../../../../shared/user-guide-content/content/integrations/webhooks";
import { newWebhookSecret, signStandardWebhook } from "../signWebhook";
import { WEBHOOK_EVENT_TYPES } from "../webhookEvents";
import { webhookBody } from "../webhookPayload";

const codeOf = (language: string): string => {
  const found = webhooksContent.blocks.filter(
    (block) => block.type === "code" && block.language === language,
  );
  expect(found).toHaveLength(1);
  return (found[0] as { code: string }).code;
};

const event = {
  id: "evt_01JG2V6T0M3X8N4Q5R7S9W1YZA",
  event_type: "risk.updated",
  record_type: "risk",
  record_id: 42,
  changed_fields: ["risk_owner"],
  actor_type: "user" as const,
  actor_id: 7,
  subject_type: null,
  subject_id: null,
  occurred_at: new Date("2026-12-31T10:15:00.000Z"),
};
const body = webhookBody(event, 1);
const secret = newWebhookSecret();
const otherSecret = newWebhookSecret();

const now = () => Math.floor(Date.now() / 1000);
const sign = (secrets: string[], timestamp = now(), signedBody = body) =>
  signStandardWebhook({ id: event.id, timestamp, body: signedBody }, secrets);

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => resolve(port));
    });
  });

const isListening = (port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = connect(port, "127.0.0.1", () => {
      socket.end();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });

/** The status of a request written by hand, as fetch refuses to send some headers. */
const postRaw = (port: number, headers: Record<string, string>) =>
  new Promise<number>((resolve, reject) => {
    const lines = Object.entries({ Host: "localhost", Connection: "close", ...headers });
    const socket = connect(port, "127.0.0.1", () =>
      socket.write(
        `POST / HTTP/1.1\r\n${lines.map(([name, value]) => `${name}: ${value}\r\n`).join("")}\r\n`,
      ),
    );
    socket.setTimeout(3_000, () => socket.destroy(new Error("No answer")));
    socket.once("data", (chunk) => {
      resolve(Number(chunk.toString().split(" ")[1]));
      socket.destroy();
    });
    socket.once("error", reject);
  });

const without = (headers: Record<string, string>, name: string) =>
  Object.fromEntries(Object.entries(headers).filter(([key]) => key !== name));

const MAX_BODY_BYTES = 1024 * 1024;

describe("the webhooks article", () => {
  it("lists every event type, in the order of the form", () => {
    const types = webhooksContent.blocks.flatMap((block) =>
      block.type === "table" ? block.rows.flatMap((row) => row.types?.split(", ") ?? []) : [],
    );
    expect(types).toEqual(WEBHOOK_EVENT_TYPES);
  });

  it("shows a body as we send it", () => {
    expect(JSON.stringify(JSON.parse(codeOf("json")))).toBe(body);
  });
});

const startNode = (file: string, options: SpawnOptions) => spawn(process.execPath, [file], options);
const startPython = (file: string, options: SpawnOptions) => spawn("python3", [file], options);

describe.each([
  // Node answers 400 to a length that is no number before the program sees the request.
  ["Node.js", startNode, "javascript", "receiver.js", 400],
  ["Python", startPython, "python", "receiver.py", 401],
])("the %s receiver of the article", (_name, start, language, fileName, badLengthStatus) => {
  let folder: string;
  let receiver: ChildProcess;
  let port: number;
  let output = "";

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "webhooks-guide-"));
    const file = join(folder, fileName);
    writeFileSync(file, codeOf(language));
    port = await freePort();
    receiver = start(file, {
      env: { PATH: process.env.PATH, PORT: String(port), WEBHOOK_SECRET: secret },
    });
    receiver.on("error", (error) => (output += error.message));
    receiver.stdout?.on("data", (chunk) => (output += chunk));
    receiver.stderr?.on("data", (chunk) => (output += chunk));
    for (let tries = 0; !(await isListening(port)); tries++) {
      if (tries === 100) throw new Error(`The receiver did not start: ${output}`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }, 20_000);

  afterAll(() => {
    receiver?.kill();
    expect(output).not.toContain("Traceback");
    rmSync(folder, { recursive: true, force: true });
  });

  const post = async (headers: Record<string, string>, sentBody = body) =>
    (await fetch(`http://127.0.0.1:${port}/`, { method: "POST", headers, body: sentBody })).status;

  it("accepts a request we signed", async () => {
    expect(await post(sign([secret]))).toBe(204);
  });

  it("accepts a body with other than ASCII characters", async () => {
    const text = JSON.stringify({ id: event.id, type: "Müller 株式会社" });
    expect(await post(sign([secret], now(), text), text)).toBe(204);
  });

  it("accepts either secret while one is being replaced", async () => {
    expect(await post(sign([secret, otherSecret]))).toBe(204);
    expect(await post(sign([otherSecret, secret]))).toBe(204);
  });

  it.each([
    ["a changed body", () => post(sign([secret]), body.replace("42", "43"))],
    ["a formatted body", () => post(sign([secret]), JSON.stringify(JSON.parse(body), null, 2))],
    ["another secret", () => post(sign([otherSecret]))],
    ["an old timestamp", () => post(sign([secret], now() - 6 * 60))],
    ["a timestamp in the future", () => post(sign([secret], now() + 6 * 60))],
    [
      "a new timestamp on an old signature",
      () => post({ ...sign([secret], now() - 6 * 60), "webhook-timestamp": String(now()) }),
    ],
    [
      "a timestamp that is no number",
      () => post({ ...sign([secret]), "webhook-timestamp": "soon" }),
    ],
    ["another event id", () => post({ ...sign([secret]), "webhook-id": "evt_other" })],
    ["an unreadable signature", () => post({ ...sign([secret]), "webhook-signature": "v1, é" })],
    ["a timestamp of 400 digits", () => post(sign([secret], BigInt("9".repeat(400)) as never))],
    ["no id", () => post(without(sign([secret]), "webhook-id"))],
    ["no timestamp", () => post(without(sign([secret]), "webhook-timestamp"))],
    ["no signature", () => post(without(sign([secret]), "webhook-signature"))],
    ["none of our headers", () => post({})],
  ])("refuses %s", async (_label, send) => {
    expect(await send()).toBe(401);
  });

  it.each(["ten", "-5"])("refuses the length %s", async (length) => {
    expect(await postRaw(port, { ...sign([secret]), "Content-Length": length })).toBe(
      badLengthStatus,
    );
  });

  it("accepts a signed body at the limit of 1 MB and refuses one byte more", async () => {
    // JSON may end in spaces.
    const filled = body.padEnd(MAX_BODY_BYTES, " ");
    expect(await post(sign([secret], now(), filled), filled)).toBe(204);
    expect(await post(sign([secret], now(), `${filled} `), `${filled} `)).toBe(413);
  });
});
