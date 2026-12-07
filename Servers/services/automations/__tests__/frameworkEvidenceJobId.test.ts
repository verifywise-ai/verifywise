/**
 * The framework evidence suggestions job id must pass BullMQ's own job
 * option validation: BullMQ refuses a custom id containing ":" unless it has
 * exactly three parts, and an id it refuses means no run is ever queued.
 * The queue is faked (no Redis), but its add() builds a real BullMQ Job and
 * runs the real validation on it, as Queue.add does before writing.
 */

const added: Array<{ name: string; opts: { jobId?: string } }> = [];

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
  });

  it("is accepted by BullMQ's job option validation", async () => {
    await expect(enqueueFrameworkEvidenceSuggestions(data)).resolves.toBeDefined();
    expect(added).toEqual([
      expect.objectContaining({
        name: "framework_evidence_suggestions",
        opts: expect.objectContaining({ jobId: "framework-evidence-12-345-1" }),
      }),
    ]);
  });

  it("is one id per organization, use case and framework, whatever the mode", () => {
    expect(frameworkEvidenceJobId(data)).toBe(
      frameworkEvidenceJobId({ ...data, mode: "analyze_and_match" } as typeof data),
    );
    expect(frameworkEvidenceJobId(data)).not.toBe(
      frameworkEvidenceJobId({ ...data, frameworkId: 5 }),
    );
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
