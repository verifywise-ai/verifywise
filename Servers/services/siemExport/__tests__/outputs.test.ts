import { InMemoryLogRecordExporter } from "@opentelemetry/sdk-logs";
import type { LogRecordExporter, ReadableLogRecord } from "@opentelemetry/sdk-logs";
import { ExportResultCode } from "@opentelemetry/core";
import { EventEmitter } from "events";
import { chunkLines, createOutputs, OTLP_CHUNK_RECORDS } from "../outputs";
import { readSiemConfig } from "../config";

const base = readSiemConfig({});
const line = (n: number, severity = "INFO") =>
  JSON.stringify({
    event_type: "gateway.call",
    organization_id: 7,
    source_table: "ai_gateway_spend_logs",
    source_id: n,
    severity,
  });

describe("stdout output", () => {
  it("writes each line with a newline", async () => {
    const chunks: string[] = [];
    const [out] = createOutputs(base, {
      write: (c) => (chunks.push(c), true),
    });
    await out.send(["a", "b"]);
    expect(out.name).toBe("stdout");
    expect(chunks.join("")).toBe("a\nb\n");
  });

  it("waits for drain when write returns false", async () => {
    let drain: () => void = () => undefined;
    let resolved = false;
    const [out] = createOutputs(base, {
      write: () => false,
      once: (_e, cb) => {
        if (_e === "drain") drain = cb as () => void;
      },
    });
    const p = out.send(["a"]).then(() => (resolved = true));
    await new Promise((r) => setImmediate(r));
    expect(resolved).toBe(false);
    drain();
    await p;
    expect(resolved).toBe(true);
  });

  describe("backpressure listeners", () => {
    const setup = () => {
      const em = new EventEmitter();
      const [out] = createOutputs(base, {
        write: () => false,
        once: (e, cb) => em.once(e, cb),
        off: (e, cb) => em.off(e, cb),
      });
      return { em, out };
    };

    it("removes the error listener after drain", async () => {
      const { em, out } = setup();
      const p = out.send(["a"]);
      await new Promise((r) => setImmediate(r));
      em.emit("drain");
      await p;
      expect(em.listenerCount("drain")).toBe(0);
      expect(em.listenerCount("error")).toBe(0);
    });

    it("rejects on error and removes the drain listener", async () => {
      const { em, out } = setup();
      const p = out.send(["a"]);
      await new Promise((r) => setImmediate(r));
      em.emit("error", new Error("boom"));
      await expect(p).rejects.toThrow("boom");
      expect(em.listenerCount("drain")).toBe(0);
      expect(em.listenerCount("error")).toBe(0);
    });
  });
});

describe("otlp output", () => {
  const cfg = { ...base, stdout: false, otlpEndpoint: "http://collector:4318" };

  it("emits one record per line with attributes and parsed body", async () => {
    const exporter = new InMemoryLogRecordExporter();
    const outs = createOutputs(cfg, { exporter });
    expect(outs).toHaveLength(1);
    await outs[0].send([line(1), line(2, "WARNING")]);
    const recs = exporter.getFinishedLogRecords();
    expect(recs).toHaveLength(2);
    expect(recs[0].attributes).toMatchObject({
      "vw.event_type": "gateway.call",
      "vw.organization_id": 7,
      "vw.source_table": "ai_gateway_spend_logs",
      "vw.source_id": 1,
    });
    expect((recs[0].body as { source_id: number }).source_id).toBe(1);
    expect(recs[1].severityText).toBe("WARNING");
    await outs[0].shutdown();
  });

  it("rejects when the exporter reports failure", async () => {
    const failing: LogRecordExporter = {
      export: (_l: ReadableLogRecord[], cb) =>
        cb({ code: ExportResultCode.FAILED, error: new Error("boom") }),
      shutdown: async () => undefined,
      forceFlush: async () => undefined,
    };
    const [out] = createOutputs(cfg, { exporter: failing });
    await expect(out.send([line(1)])).rejects.toThrow(/boom/);
  });

  it("does not leak records of a failed batch into the next send", async () => {
    let fail = true;
    const seen: number[] = [];
    const flaky: LogRecordExporter = {
      export: (l, cb) => {
        seen.push(l.length);
        cb(fail ? { code: ExportResultCode.FAILED } : { code: ExportResultCode.SUCCESS });
      },
      shutdown: async () => undefined,
      forceFlush: async () => undefined,
    };
    const [out] = createOutputs(cfg, { exporter: flaky });
    await expect(out.send([line(1)])).rejects.toThrow();
    fail = false;
    await out.send([line(2)]);
    expect(seen).toEqual([1, 1]);
  });

  it("exports a large batch in chunks and stops at the first failed chunk", async () => {
    const seen: number[] = [];
    const exporter: LogRecordExporter = {
      export: (l, cb) => {
        seen.push(l.length);
        cb(
          seen.length === 2
            ? { code: ExportResultCode.FAILED }
            : { code: ExportResultCode.SUCCESS },
        );
      },
      shutdown: async () => undefined,
      forceFlush: async () => undefined,
    };
    const [out] = createOutputs(cfg, { exporter });
    const lines = Array.from({ length: OTLP_CHUNK_RECORDS * 3 }, (_, i) => line(i + 1));
    await expect(out.send(lines)).rejects.toThrow();
    expect(seen).toEqual([OTLP_CHUNK_RECORDS, OTLP_CHUNK_RECORDS]);
  });
});

describe("chunkLines", () => {
  it("cuts at the record count", () => {
    expect(chunkLines(["a", "b", "c", "d", "e"], 2, 1000)).toEqual([["a", "b"], ["c", "d"], ["e"]]);
  });

  it("cuts at the byte size, keeping an oversized line on its own", () => {
    const big = "x".repeat(10);
    expect(chunkLines(["aaa", "bbb", big, "c"], 100, 7)).toEqual([["aaa", "bbb"], [big], ["c"]]);
  });

  it("returns no chunk for no lines", () => {
    expect(chunkLines([], 10, 10)).toEqual([]);
  });
});

it("creates both outputs when both are configured", () => {
  const outs = createOutputs(
    { ...base, otlpEndpoint: "http://c:4318" },
    { write: () => true, exporter: new InMemoryLogRecordExporter() },
  );
  expect(outs.map((o) => o.name)).toEqual(["stdout", "otlp"]);
});
