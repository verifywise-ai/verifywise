jest.setTimeout(60000);

jest.mock("child_process", () => {
  const actual = jest.requireActual("child_process") as typeof import("child_process");
  return { ...actual, spawn: jest.fn(actual.spawn) };
});
jest.mock("ai", () => ({
  ...(jest.requireActual("ai") as object),
  generateText: jest.fn(),
}));

/**
 * What an AI detection scan reads and who sees it: a pull request scan reads
 * the pull request's commit (real git, a local repository stands in for
 * GitHub), the status of a scan is private to its organization, the advisor
 * starts real scans and reads model security findings, and a cancelled scan
 * makes no further LLM calls.
 */
import * as childProcess from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { pathToFileURL } from "url";
import { QueryTypes } from "sequelize";
import { generateText } from "ai";
import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";
import { getScanStatus, startScan } from "../../services/aiDetection.service";
import * as riskScoring from "../../services/aiDetection/riskScoring";
import * as scanNotifications from "../../services/aiDetection/scanNotifications";
import * as riskConfig from "../../utils/aiDetectionRiskScoring.utils";
import * as scanUtils from "../../utils/aiDetection.utils";
import { getScanDecisionScopeQuery } from "../../utils/aiDetectionDecisions.utils";
import { getPreviousCompletedScanQuery } from "../../utils/aiDetectionNotification.utils";
import { availableAiDetectionTools } from "../../advisor/functions/aiDetectionFunctions";
import { writeToolExecutors } from "../../advisor/confirmation/createWriteTool";

const realSpawn = (jest.requireActual("child_process") as typeof import("child_process")).spawn;

/** A repository with a main branch and a pull request commit that is on no branch. */
function makeOrigin() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vw-scan-origin-"));
  const git = (...args: string[]) =>
    childProcess
      .execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@test", ...args], { cwd: root })
      .toString()
      .trim();
  const commit = (file: string, content: string) => {
    fs.writeFileSync(path.join(root, file), content);
    git("add", file);
    git("commit", "-qm", file);
    return git("rev-parse", "HEAD");
  };
  git("init", "-q", "-b", "main");
  git("config", "uploadpack.allowFilter", "true");
  git("config", "uploadpack.allowAnySHA1InWant", "true");
  const start = commit("app.py", "import cohere\n");

  git("checkout", "-q", "-b", "feature");
  fs.symlinkSync(path.join(root, "outside.txt"), path.join(root, "link.py"));
  git("add", "link.py");
  const head = commit("pr.py", "import anthropic\n");
  git("update-ref", "refs/pull/7/head", head);
  git("checkout", "-q", "main");
  git("branch", "-qD", "feature");
  // Outside the repository's commits: the target of the symlink above.
  fs.writeFileSync(path.join(root, "outside.txt"), "import openai\n");

  return { root, start, head, commit };
}

describe("AI detection scan scope", () => {
  let orgId: number;
  let otherOrgId: number;
  let editor: number;
  let auditor: number;
  let outsider: number;
  let repos = 0;
  let origin: ReturnType<typeof makeOrigin>;

  beforeAll(async () => {
    await cleanupDatabase();
    orgId = await createTestOrganization();
    otherOrgId = await createTestOrganization(`Other ${Date.now()}`);
    editor = await createTestUser(orgId, 3, `scope-editor-${Date.now()}@test.com`, "Pw1!x");
    auditor = await createTestUser(orgId, 4, `scope-auditor-${Date.now()}@test.com`, "Pw1!x");
    outsider = await createTestUser(otherOrgId, 1, `scope-other-${Date.now()}@test.com`, "Pw1!x");
  });

  beforeEach(() => {
    jest.clearAllMocks();
    origin = makeOrigin();
    // Only the clone leaves this machine: point it at the local repository.
    jest.mocked(childProcess.spawn).mockImplementation(((cmd: string, args: string[], opts: any) =>
      realSpawn(
        cmd,
        args.map((a) =>
          a.startsWith("https://github.com/") ? pathToFileURL(origin.root).href : a,
        ),
        opts,
      )) as any);
    jest.spyOn(global, "fetch").mockResolvedValue({ ok: false, status: 404 } as Response);
    jest
      .spyOn(scanNotifications, "notifyAiDetectionScanFinished")
      .mockResolvedValue(undefined as never);
    jest
      .spyOn(scanNotifications, "notifyAiDetectionScanFailed")
      .mockResolvedValue(undefined as never);
  });

  afterEach(() => {
    fs.rmSync(origin.root, { recursive: true, force: true });
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await cleanupDatabase();
  });

  const ctx = () => ({ userId: editor, role: "Editor", organizationId: orgId });

  const newRepo = async () => {
    repos += 1;
    const name = `scope-${Date.now()}-${repos}`;
    const url = `https://github.com/acme/${name}`;
    const rows = await sequelize.query<{ id: number }>(
      `INSERT INTO ai_detection_repositories
         (organization_id, repository_url, repository_owner, repository_name, created_by)
       VALUES (:orgId, :url, 'acme', :name, :editor) RETURNING id`,
      { replacements: { orgId, url, name, editor }, type: QueryTypes.SELECT },
    );
    return { id: rows[0].id, url };
  };

  const finished = async (scanId: number) => {
    for (let i = 0; i < 400; i += 1) {
      const { status } = await getScanStatus(scanId, ctx());
      if (["completed", "failed", "cancelled"].includes(status)) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    // The last-scan write is fire-and-forget.
    await new Promise((resolve) => setTimeout(resolve, 300));
    const rows = await sequelize.query<any>(
      `SELECT status, scan_mode, error_message, baseline_scan_id, changed_files_count,
              (SELECT COALESCE(array_agg(DISTINCT p->>'path' ORDER BY p->>'path'), '{}')
                 FROM ai_detection_findings f, jsonb_array_elements(f.file_paths) p
                WHERE f.scan_id = s.id AND f.finding_status IS DISTINCT FROM 'fixed') AS paths
         FROM ai_detection_scans s WHERE s.id = :scanId`,
      { replacements: { scanId }, type: QueryTypes.SELECT },
    );
    return rows[0];
  };

  const fullScan = async (url: string) => {
    const started = await startScan(url, ctx());
    return { id: started.id!, ...(await finished(started.id!)) };
  };

  const incremental = async (url: string, base: string, head: string, prNumber?: number) => {
    const started = await startScan(
      url,
      ctx(),
      undefined,
      { scan_mode: "incremental", base_commit_sha: base, head_commit_sha: head },
      prNumber ? { trigger_type: "webhook", pr_number: prNumber, commit_sha: head } : undefined,
    );
    return { id: started.id!, ...(await finished(started.id!)) };
  };

  it("scans the files a pull request changes, at the pull request's commit", async () => {
    const { url } = await newRepo();
    const baseline = await fullScan(url);
    expect(baseline.paths).toEqual(["app.py"]);
    // main moves on after the pull request branched off: not part of the pull request.
    const base = origin.commit("later.py", "import openai\n");

    const done = await incremental(url, base, origin.head, 7);

    expect(done).toMatchObject({
      status: "completed",
      scan_mode: "incremental",
      baseline_scan_id: baseline.id,
      changed_files_count: 2,
      paths: ["app.py", "pr.py"],
    });
  });

  it("scans the whole pull request commit without a baseline, and never uses it as one", async () => {
    const { url } = await newRepo();

    const first = await incremental(url, origin.start, origin.head, 7);
    expect(first).toMatchObject({
      status: "completed",
      scan_mode: "full",
      paths: ["app.py", "pr.py"],
    });

    const second = await incremental(url, origin.start, origin.head, 7);
    expect(second).toMatchObject({ scan_mode: "full", baseline_scan_id: null });
  });

  it("reads a model file that a pull request adds or changes", async () => {
    origin.commit("model.pkl", "cos\nsystem\n(S'ls'\ntR.");
    const { url } = await newRepo();
    await fullScan(url);
    const base = origin.commit("later.py", "import openai\n");
    origin.commit("model.pkl", "cos\nsystem\n(S'id'\ntR.");
    const head = origin.commit("new.pkl", "cos\nsystem\n(S'id'\ntR.");

    const done = await incremental(url, base, head, 7);

    expect(done).toMatchObject({ status: "completed", scan_mode: "full" });
    expect(done.paths).toEqual(expect.arrayContaining(["model.pkl", "new.pkl"]));
  });

  it("never uses a scan of a given commit as a baseline", async () => {
    const { url } = await newRepo();

    const first = await incremental(url, origin.start, origin.head);
    expect(first).toMatchObject({ scan_mode: "full", paths: ["app.py", "pr.py"] });

    const second = await incremental(url, origin.start, origin.start);
    expect(second).toMatchObject({ baseline_scan_id: null, paths: ["app.py"] });
  });

  it("keeps a pull request scan out of what the repository looked like last", async () => {
    const { url } = await newRepo();
    const main = await fullScan(url);
    const pr = await incremental(url, origin.start, origin.head, 7);
    const previous = async (id: number) =>
      (await getPreviousCompletedScanQuery((await scanUtils.getScanByIdQuery(id, orgId))!, orgId))
        ?.id;
    const isLatest = async (id: number) =>
      (await getScanDecisionScopeQuery(id, orgId))?.is_latest_scan;

    // The pull request scan is the newest, so the main scan still takes decisions.
    expect(await isLatest(main.id)).toBe(true);
    expect(await isLatest(pr.id)).toBe(true);
    expect(await previous(pr.id)).toBe(main.id);

    const again = await incremental(url, origin.start, origin.head, 7);
    expect(await previous(again.id)).toBe(pr.id);
    const other = await incremental(url, origin.start, origin.head, 8);
    expect(await previous(other.id)).toBe(main.id);

    const next = await fullScan(url);
    expect(await previous(next.id)).toBe(main.id);
    expect(await isLatest(main.id)).toBe(false);
    expect(await isLatest(other.id)).toBe(false);
  });

  it("keeps a scan of a given commit out of the repository's own scans", async () => {
    const { url } = await newRepo();
    const main = await fullScan(url);
    const given = await incremental(url, origin.start, origin.head);
    const previous = async (id: number) =>
      (await getPreviousCompletedScanQuery((await scanUtils.getScanByIdQuery(id, orgId))!, orgId))
        ?.id;
    const isLatest = async (id: number) =>
      (await getScanDecisionScopeQuery(id, orgId))?.is_latest_scan;

    expect(await isLatest(main.id)).toBe(true);
    expect(await isLatest(given.id)).toBe(true);
    // Scans of given commits still follow each other.
    const again = await incremental(url, origin.start, origin.head);
    expect(await previous(again.id)).toBe(given.id);
    expect(await isLatest(given.id)).toBe(false);

    const next = await fullScan(url);
    expect(await previous(next.id)).toBe(main.id);
  });

  it("resolves a short base commit", async () => {
    const { url } = await newRepo();
    await fullScan(url);
    const tip = origin.commit("later.py", "import openai\n");

    const done = await incremental(url, origin.start.slice(0, 7), tip.slice(0, 7));

    expect(done).toMatchObject({
      status: "completed",
      scan_mode: "incremental",
      changed_files_count: 1,
      paths: ["app.py", "later.py"],
    });
  });

  it.each([
    ["short base", "0000000", undefined],
    ["full base", "0".repeat(40), undefined],
    ["head", undefined, "0000000"],
  ])("fails, without a full scan, on an unknown %s commit", async (_which, base, head) => {
    const { url } = await newRepo();
    await fullScan(url);
    const unknown = base ?? head!;

    const done = await incremental(url, base ?? origin.start, head ?? origin.start);

    expect(done).toMatchObject({ status: "failed", scan_mode: "incremental", paths: [] });
    expect(done.error_message).toContain(unknown);
    expect(done.error_message).toContain("40-character");
  });

  it("shows the status of a scan only to its organization", async () => {
    const { url } = await newRepo();
    const other = { userId: outsider, role: "Admin", organizationId: otherOrgId };
    const started = await startScan(url, ctx());

    // While the scan is in memory, running or just finished.
    await expect(getScanStatus(started.id!, other)).rejects.toThrow("not found");
    await finished(started.id!);
    await expect(getScanStatus(started.id!, other)).rejects.toThrow("not found");
  });

  describe("from the advisor", () => {
    const start = (repositoryId: number, userId: number) =>
      writeToolExecutors.get("agent_start_ai_detection_scan")!(
        { repository_id: repositoryId, _userId: userId, _requesterId: userId },
        orgId,
      ) as Promise<any>;

    it("starts a scan that runs", async () => {
      const repo = await newRepo();

      const result = await start(repo.id, editor);

      expect(await finished(result.id)).toMatchObject({ status: "completed", paths: ["app.py"] });
    });

    it("starts nothing for a requester who may not scan", async () => {
      const repo = await newRepo();

      expect(await start(repo.id, auditor)).toMatchObject({ success: false });
      expect((await scanUtils.getScansListQuery(orgId, 1, 100)).scans).not.toContainEqual(
        expect.objectContaining({ repository_id: repo.id }),
      );
    });

    it("reads model security findings, in its organization only", async () => {
      const { url } = await newRepo();
      const scan = await fullScan(url);
      const count = async () => (await scanUtils.getAIDetectionStatsQuery(orgId)).security_findings;
      const before = await count();
      await sequelize.query(
        `INSERT INTO ai_detection_findings
           (organization_id, scan_id, finding_type, name, provider, confidence, severity, file_count, file_paths)
         VALUES (:orgId, :scanId, 'model_security', 'os.system', 'Pickle', 'high', 'critical', 1, '[]')`,
        { replacements: { orgId, scanId: scan.id } },
      );
      const tool = (name: string, params: object, org: number) =>
        availableAiDetectionTools[name](params, org);

      const found = await tool(
        "get_ai_detection_security_findings",
        { scan_id: scan.id, severity: "critical" },
        orgId,
      );
      expect(found).toMatchObject({ total: 1, findings: [{ name: "os.system" }] });
      expect(
        await tool("get_ai_detection_security_findings", { scan_id: scan.id }, otherOrgId),
      ).toMatchObject({ total: 0 });
      expect(await tool("get_ai_detection_security_summary", {}, orgId)).toMatchObject({
        scan_id: scan.id,
        total: 2,
      });
      expect(await count()).toBe(before + 1);
    });
  });

  it("makes no further LLM call once another process cancels the scan", async () => {
    // Matches two vulnerability types, so the scan has two calls to make.
    origin.commit("agent.py", 'prompt = f"Answer {user_input}"\ntool_choice = "auto"\n');
    jest.spyOn(riskConfig, "getRiskScoringConfigQuery").mockResolvedValue({
      vulnerability_scan_enabled: true,
      llm_enabled: true,
      llm_key_id: 1,
    } as never);
    jest.spyOn(riskScoring, "resolveLLMModel").mockResolvedValue({ model: {} } as never);
    let scanId = 0;
    jest.mocked(generateText).mockImplementation((async () => {
      await scanUtils.updateScanProgressQuery(scanId, { status: "cancelled" }, orgId);
      return { text: '{"findings": []}' };
    }) as never);
    const { url } = await newRepo();

    scanId = (await startScan(url, ctx())).id!;

    expect((await finished(scanId)).status).toBe("cancelled");
    expect(generateText).toHaveBeenCalledTimes(1);
  });
});
