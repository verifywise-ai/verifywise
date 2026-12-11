/**
 * The framework evidence suggestions job id must pass BullMQ's own job
 * option validation: BullMQ refuses a custom id containing ":" unless it has
 * exactly three parts, and an id it refuses means no run is ever queued.
 * The queue is faked (no Redis), but its add() builds a real BullMQ Job and
 * runs the real validation on it, as Queue.add does before writing.
 */

const added: Array<{ name: string; opts: { jobId?: string } }> = [];
/** Ids the fake queue still holds: BullMQ ignores add() for such an id. */
const held = new Set<string>();

jest.mock("bullmq", () => {
  const actual = jest.requireActual("bullmq");
  const fakeQueue = {
    opts: {},
    qualifiedName: "bull:automation-actions",
    keys: {},
    toKey: (type: string) => `bull:automation-actions:${type}`,
    client: Promise.resolve({}),
    trace: async (_a: unknown, _b: unknown, _c: unknown, fn: () => unknown) => fn(),
  };
  class Queue {
    constructor() {}
    on() {
      return this;
    }
    async add(name: string, data: unknown, opts: { jobId?: string }) {
      const job = new actual.Job(fakeQueue, name, data, opts);
      job.validateOptions(job.asJSON());
      if (opts.jobId && held.has(opts.jobId)) return job; // ignored, as BullMQ does
      if (opts.jobId) held.add(opts.jobId);
      added.push({ name, opts });
      return job;
    }
  }
  return { ...actual, Queue };
});
jest.mock("../../../database/redis", () => ({ REDIS_URL: "redis://localhost:6379" }));

import { Job } from "bullmq";
import { enqueueFrameworkEvidenceSuggestions, frameworkEvidenceJobId } from "../automationProducer";

const data = {
  organizationId: 12,
  projectId: 345,
  frameworkId: 1,
  userId: 7,
  role: "Admin",
  mode: "match" as const,
  runToken: "0b9c2a52-8d0e-4c47-9d63-4c7f3f1f2a11",
};

describe("framework evidence suggestions job id", () => {
  beforeEach(() => {
    added.length = 0;
    held.clear();
  });

  it("is accepted by BullMQ's job option validation", async () => {
    await expect(enqueueFrameworkEvidenceSuggestions(data)).resolves.toBeDefined();
    expect(added).toEqual([
      expect.objectContaining({
        name: "framework_evidence_suggestions",
        opts: expect.objectContaining({
          jobId: "framework-evidence-12-345-1-0b9c2a52-8d0e-4c47-9d63-4c7f3f1f2a11",
        }),
      }),
    ]);
  });

  it("queues a second run after a first whose job BullMQ still holds", async () => {
    // The first run's job finished or stalled but is still in the queue.
    await enqueueFrameworkEvidenceSuggestions(data);
    await enqueueFrameworkEvidenceSuggestions({
      ...data,
      runToken: "7d1e5f3a-2b4c-4e6f-8a9b-0c1d2e3f4a5b",
    });
    expect(added).toHaveLength(2);
    expect(new Set(added.map((a) => a.opts.jobId)).size).toBe(2);
  });

  it("names the organization, use case, framework and run", () => {
    expect(frameworkEvidenceJobId(data)).toBe(
      "framework-evidence-12-345-1-0b9c2a52-8d0e-4c47-9d63-4c7f3f1f2a11",
    );
    expect(frameworkEvidenceJobId(data)).not.toContain(":");
  });

  it("would have been refused in the old colon-separated form", () => {
    // Guards the test itself: the fake queue really runs BullMQ's check.
    const queue = {
      opts: {},
      qualifiedName: "q",
      keys: {},
      toKey: (t: string) => t,
      client: Promise.resolve({}),
    };
    const job = new Job(queue as never, "n", {}, { jobId: "framework-evidence:12:345:1:match" });
    expect(() => job.validateOptions(job.asJSON())).toThrow("Custom Id cannot contain :");
  });
});
