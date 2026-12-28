jest.setTimeout(60000);

jest.mock("child_process", () => {
  const actual = jest.requireActual("child_process") as typeof import("child_process");
  return { ...actual, spawn: jest.fn(actual.spawn) };
});

/**
 * A cancelled AI detection scan stops, stays cancelled and stores nothing,
 * whether the cancel comes from the advisor or only changes the row, as one
 * from another process does.
 */
import { EventEmitter } from "events";
import * as childProcess from "child_process";
import * as fs from "fs";
import * as path from "path";
import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";
import { deleteScan, getScanStatus, startScan } from "../../services/aiDetection.service";
import * as vulnerabilityAnalyzer from "../../services/aiDetection/vulnerabilityAnalyzer";
import * as scanNotifications from "../../services/aiDetection/scanNotifications";
import * as riskScoring from "../../utils/aiDetectionRiskScoring.utils";
import * as scanUtils from "../../utils/aiDetection.utils";
import "../../advisor/functions/aiDetectionFunctions";
import { writeToolExecutors } from "../../advisor/confirmation/createWriteTool";

describe("cancelling an AI detection scan", () => {
  let orgId: number;
  let editor: number;
  let admin: number;
  let repos = 0;
  /** What happens while the running scan is busy, per test. */
  let during: (() => Promise<unknown>) | null = null;
  let whileDiffing: (() => Promise<unknown>) | null = null;
  let checks: jest.SpyInstance;
  let announced: jest.SpyInstance;

  beforeAll(async () => {
    await cleanupDatabase();
    orgId = await createTestOrganization();
    editor = await createTestUser(orgId, 3, `scan-editor-${Date.now()}@test.com`, "Pw1!x");
    admin = await createTestUser(orgId, 1, `scan-admin-${Date.now()}@test.com`, "Pw1!x");

    // git and GitHub are the only parts of a scan that leave this machine.
    jest.mocked(childProcess.spawn).mockImplementation(((_cmd: string, args: string[]) => {
      const proc: any = new EventEmitter();
      proc.stdout = new EventEmitter();
      proc.stderr = new EventEmitter();
      proc.kill = () => true;
      setImmediate(async () => {
        if (args.includes("clone")) {
          fs.writeFileSync(path.join(args[args.length - 1], "app.py"), "import openai\n");
          fs.writeFileSync(path.join(args[args.length - 1], "util.py"), "x = 1\n");
        }
        if (args[0] === "rev-parse") proc.stdout.emit("data", args[2].split("^")[0]);
        if (args.includes("diff")) {
          await whileDiffing?.();
          proc.stdout.emit("data", "M\tapp.py\n");
        }
        proc.emit("close", 0);
      });
      return proc;
    }) as any);
    jest.spyOn(global, "fetch").mockResolvedValue({ ok: false, status: 404 } as Response);
    checks = jest
      .spyOn(vulnerabilityAnalyzer, "runVulnerabilityChecks")
      .mockImplementation(async () => {
        await during?.();
        return { findings: [], status: "off" };
      });
    announced = jest
      .spyOn(scanNotifications, "notifyAiDetectionScanFinished")
      .mockResolvedValue(undefined as never);
  });

  beforeEach(() => {
    during = null;
    whileDiffing = null;
    jest.clearAllMocks();
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await cleanupDatabase();
  });

  const cancel = (scanId: number) =>
    writeToolExecutors.get("agent_cancel_ai_detection_scan")!(
      { scan_id: scanId, _userId: admin, _requesterId: editor },
      orgId,
    );
  /** As a second backend or the worker sees a cancel: only the row changes. */
  const cancelElsewhere = (scanId: number) =>
    scanUtils.updateScanProgressQuery(scanId, { status: "cancelled" }, orgId);

  const newRepo = async () => {
    repos += 1;
    const name = `app-${Date.now()}-${repos}`;
    await sequelize.query(
      `INSERT INTO ai_detection_repositories
         (organization_id, repository_url, repository_owner, repository_name, created_by)
       VALUES (:orgId, :url, 'acme', :name, :editor)`,
      { replacements: { orgId, url: `https://github.com/acme/${name}`, name, editor } },
    );
    return `https://github.com/acme/${name}`;
  };

  const row = async (scanId: number) =>
    (
      (await sequelize.query(
        `SELECT s.status, s.scan_mode, r.last_scan_status,
                (SELECT COUNT(*)::int FROM ai_detection_findings f WHERE f.scan_id = s.id) AS findings
           FROM ai_detection_scans s
           JOIN ai_detection_repositories r ON r.id = s.repository_id
          WHERE s.id = :scanId`,
        { replacements: { scanId }, type: QueryTypes.SELECT },
      )) as any[]
    )[0];

  const scan = async (
    url: string,
    onStart: (scanId: number) => void = () => {},
    incremental?: Parameters<typeof startScan>[3],
  ) => {
    const ctx = { userId: editor, role: "Editor", organizationId: orgId };
    const started = await startScan(url, ctx, undefined, incremental);
    onStart(started.id!);
    for (let i = 0; i < 200; i += 1) {
      const { status } = await getScanStatus(started.id!, ctx);
      if (["completed", "failed", "cancelled"].includes(status)) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    // The last-scan write is fire-and-forget.
    await new Promise((resolve) => setTimeout(resolve, 300));
    return { id: started.id!, status: (await getScanStatus(started.id!, ctx)).status };
  };

  it("completes a scan nobody cancels, and then refuses to cancel it", async () => {
    const done = await scan(await newRepo());

    expect(done.status).toBe("completed");
    expect(await row(done.id)).toMatchObject({
      status: "completed",
      last_scan_status: "completed",
      findings: 1,
    });
    expect(announced).toHaveBeenCalledTimes(1);
    await expect(cancel(done.id)).rejects.toThrow('Cannot cancel scan with status "completed"');
    expect(await cancelElsewhere(done.id)).toBeNull();
    expect((await row(done.id)).status).toBe("completed");
  });

  it.each([
    ["through the advisor", cancel],
    ["from another process", cancelElsewhere],
  ])("stays cancelled, with no findings, when cancelled %s", async (_how, stop) => {
    let scanId = 0;
    during = () => stop(scanId);

    const done = await scan(await newRepo(), (id) => (scanId = id));

    expect(done.status).toBe("cancelled");
    expect(await row(done.id)).toMatchObject({
      status: "cancelled",
      last_scan_status: "cancelled",
      findings: 0,
    });
    expect(announced).not.toHaveBeenCalled();
  });

  it.each([
    ["before it clones", { status: "cloning" }, 0],
    ["while it clones", { status: "scanning" }, 1],
    ["while it reads the first file", { files_scanned: 1 }, 1],
    ["while it reads the last file", { files_scanned: 2 }, 1],
  ])("goes no further when cancelled %s", async (_when, step, clones) => {
    const write = scanUtils.updateScanProgressQuery;
    const progress = jest
      .spyOn(scanUtils, "updateScanProgressQuery")
      .mockImplementation(async (scanId, input, ...rest) => {
        if (Object.entries(step).every(([key, value]) => (input as any)[key] === value)) {
          await write(scanId, { status: "cancelled" }, orgId);
        }
        return write(scanId, input, ...rest);
      });

    const done = await scan(await newRepo());
    progress.mockRestore();

    expect(await row(done.id)).toMatchObject({ status: "cancelled", findings: 0 });
    const cloned = jest
      .mocked(childProcess.spawn)
      .mock.calls.filter(([, a]) => a.includes("clone"));
    expect(cloned).toHaveLength(clones);
    expect(checks).not.toHaveBeenCalled();
  });

  it("goes no further when cancelled and then deleted", async () => {
    const write = scanUtils.updateScanProgressQuery;
    const progress = jest
      .spyOn(scanUtils, "updateScanProgressQuery")
      .mockImplementation(async (scanId, input, ...rest) => {
        if (input.files_scanned === 1) {
          await write(scanId, { status: "cancelled" }, orgId);
          await deleteScan(scanId, { userId: admin, role: "Admin", organizationId: orgId });
        }
        return write(scanId, input, ...rest);
      });

    const done = await scan(await newRepo());
    progress.mockRestore();

    expect(done.status).toBe("cancelled");
    expect(checks).not.toHaveBeenCalled();
  });

  it("stays cancelled when the running scan then fails", async () => {
    let scanId = 0;
    during = async () => {
      await cancelElsewhere(scanId);
      // Fails the findings write, after the row was cancelled.
      jest
        .spyOn(sequelize, "transaction")
        .mockRejectedValueOnce(new Error("database went away") as never);
    };

    const done = await scan(await newRepo(), (id) => (scanId = id));

    expect(done.status).toBe("cancelled");
    expect(await row(done.id)).toMatchObject({
      status: "cancelled",
      last_scan_status: "cancelled",
    });
  });

  it.each([
    ["through the advisor", cancel],
    ["from another process", cancelElsewhere],
  ])("does not turn an incremental scan cancelled %s into a full one", async (_how, stop) => {
    const url = await newRepo();
    await scan(url);
    // The last thing an incremental scan reads before it stores its findings
    const settings = jest.spyOn(riskScoring, "getRiskScoringConfigQuery").mockClear();
    let scanId = 0;
    whileDiffing = () => stop(scanId);

    const done = await scan(url, (id) => (scanId = id), {
      scan_mode: "incremental",
      base_commit_sha: "a".repeat(40),
      head_commit_sha: "b".repeat(40),
    });

    expect(done.status).toBe("cancelled");
    expect(await row(done.id)).toMatchObject({
      status: "cancelled",
      scan_mode: "incremental",
      findings: 0,
    });
    expect(settings).not.toHaveBeenCalled();
  });

  it("stores nothing for an incremental scan cancelled after its last file", async () => {
    const url = await newRepo();
    await scan(url);
    let scanId = 0;
    const { getRiskScoringConfigQuery } = riskScoring;
    jest.spyOn(riskScoring, "getRiskScoringConfigQuery").mockImplementationOnce(async (org) => {
      await cancelElsewhere(scanId);
      return getRiskScoringConfigQuery(org);
    });

    const done = await scan(url, (id) => (scanId = id), {
      scan_mode: "incremental",
      base_commit_sha: "a".repeat(40),
      head_commit_sha: "b".repeat(40),
    });

    expect(await row(done.id)).toMatchObject({
      status: "cancelled",
      scan_mode: "incremental",
      findings: 0,
    });
  });
});
