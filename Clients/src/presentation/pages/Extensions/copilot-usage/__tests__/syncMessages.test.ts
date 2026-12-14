import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import CustomException from "../../../../../infrastructure/exceptions/customException";
import type { ExtensionRun } from "../../../../../application/repository/extensionSync.repository";
import {
  COPILOT_SYNC_MESSAGES,
  describeCopilotRun,
  MISSING_STEPS,
  RUN_REASONS,
  UNKNOWN_REASON,
} from "../syncMessages";

const t = (key: string) => key;
const run = (changes: Partial<ExtensionRun>): ExtensionRun => ({
  id: 1,
  kind: "manual",
  status: "completed",
  code: null,
  counts: {},
  message: null,
  started_at: "2026-12-12T09:00:00Z",
  completed_at: "2026-12-12T09:10:00Z",
  is_live: false,
  ...changes,
});
const refused = (data: unknown) =>
  new CustomException("Bad Request", 400, { message: "Bad Request", data });

it("has a text for each code and never repeats the server's", () => {
  const message = "Raw server text";
  expect(COPILOT_SYNC_MESSAGES.run(run({}), t)).toBeNull();
  expect(COPILOT_SYNC_MESSAGES.run(run({ code: "time_limit", message }), t)).toBe(
    RUN_REASONS.time_limit,
  );
  expect(COPILOT_SYNC_MESSAGES.run(run({ status: "failed", message }), t)).toBe(UNKNOWN_REASON);
  expect(COPILOT_SYNC_MESSAGES.run(run({ code: "toString", message }), t)).toBe(UNKNOWN_REASON);
});

it("shows only the missing steps it knows", () => {
  const message = "Raw server text";
  expect(COPILOT_SYNC_MESSAGES.refusal(refused({ message, code: "team_missing" }), t)).toBe(
    "Add a team first",
  );
  for (const data of [{ message, code: "toString" }, { message }, message, "Add a team first"]) {
    expect(COPILOT_SYNC_MESSAGES.refusal(refused(data), t)).toBeNull();
  }
  expect(COPILOT_SYNC_MESSAGES.refusal(new Error("network"), t)).toBeNull();
});

it("says what a completed run checked and what not", () => {
  const counts = { prompts_read: 12, prompts_checked: 11, prompts_not_checked: 1 };
  expect(describeCopilotRun(run({ counts }), t, "en")).toBe(
    "Sync completed: 11 prompts checked, 1 prompt not checked",
  );
  expect(describeCopilotRun(run({}), t, "en")).toBe("Sync completed. No prompts were checked.");
});

// The two packages do not import each other, so this is what keeps the texts in step.
const SERVER = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../../../../Servers/extensions/copilot-usage",
);
it.skipIf(!existsSync(SERVER))("knows every code and every missing step of the server", () => {
  const sync = readFileSync(resolve(SERVER, "sync.ts"), "utf8");
  const errors = readFileSync(resolve(SERVER, "syncErrors.ts"), "utf8");
  const codes = [
    ...sync
      .split("COMPLETED_MESSAGES:")[1]
      .split("};")[0]
      .matchAll(/^ {2}(\w+):/gm),
    ...errors
      .split("const MESSAGES = {")[1]
      .split("} as const")[0]
      .matchAll(/^ {2}(\w+):/gm),
  ].map(([, code]) => code);
  expect(codes).toHaveLength(10);
  for (const code of codes) expect(RUN_REASONS).toHaveProperty(code);
  const steps = [...sync.matchAll(/notReady\(\s*"(\w+)",\s*"([^"]+)"/g)];
  expect(Object.fromEntries(steps.map(([, code, reason]) => [code, reason]))).toEqual(
    MISSING_STEPS,
  );
});
