import { SeverityNumber } from "@opentelemetry/api-logs";
import { ExportResultCode } from "@opentelemetry/core";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { LoggerProvider } from "@opentelemetry/sdk-logs";
import type {
  LogRecordExporter,
  LogRecordProcessor,
  ReadableLogRecord,
  ReadWriteLogRecord,
} from "@opentelemetry/sdk-logs";
import type { SiemConfig } from "./config";

export interface SiemOutput {
  name: "stdout" | "otlp";
  send(lines: string[]): Promise<void>;
  shutdown(): Promise<void>;
}

/**
 * One OTLP request carries at most this many records and about this many bytes
 * of event lines (before gzip), so a large batch stays under the request size
 * limits of collectors and proxies in front of them.
 */
export const OTLP_CHUNK_RECORDS = 500;
export const OTLP_CHUNK_BYTES = 4 * 1024 * 1024;

type OtlpExporterConfig = NonNullable<ConstructorParameters<typeof OTLPLogExporter>[0]>;

/** Splits lines into chunks of at most `maxRecords` lines and about `maxBytes` bytes. */
export function chunkLines(lines: string[], maxRecords: number, maxBytes: number): string[][] {
  const chunks: string[][] = [];
  let chunk: string[] = [];
  let bytes = 0;
  for (const line of lines) {
    const size = Buffer.byteLength(line);
    if (chunk.length && (chunk.length >= maxRecords || bytes + size > maxBytes)) {
      chunks.push(chunk);
      chunk = [];
      bytes = 0;
    }
    chunk.push(line);
    bytes += size;
  }
  if (chunk.length) chunks.push(chunk);
  return chunks;
}

export interface OutputDeps {
  write?: (chunk: string) => boolean;
  once?: (event: string, listener: (...args: unknown[]) => void) => unknown;
  off?: (event: string, listener: (...args: unknown[]) => void) => unknown;
  exporter?: LogRecordExporter;
}

function createStdoutOutput(deps: OutputDeps): SiemOutput {
  const write = deps.write ?? ((chunk: string) => process.stdout.write(chunk));
  const once =
    deps.once ??
    ((event: string, listener: (...args: unknown[]) => void) =>
      process.stdout.once(event, listener));
  const off =
    deps.off ??
    ((event: string, listener: (...args: unknown[]) => void) =>
      process.stdout.off(event, listener));
  return {
    name: "stdout",
    async send(lines) {
      let needsDrain = false;
      for (const line of lines) {
        if (!write(`${line}\n`)) needsDrain = true;
      }
      if (!needsDrain) return;
      await new Promise<void>((resolve, reject) => {
        const onDrain = () => {
          off("error", onError);
          resolve();
        };
        const onError = (err: unknown) => {
          off("drain", onDrain);
          reject(err instanceof Error ? err : new Error("stdout error"));
        };
        once("drain", onDrain);
        once("error", onError);
      });
    },
    async shutdown() {},
  };
}

// Collects emitted records and exports them directly, so the export result is
// seen. BatchLogRecordProcessor.forceFlush and SimpleLogRecordProcessor swallow
// failed exports (they only call the global error handler).
class CollectingProcessor implements LogRecordProcessor {
  private pending: ReadableLogRecord[] = [];
  constructor(private readonly exporter: LogRecordExporter) {}

  onEmit(record: ReadWriteLogRecord): void {
    this.pending.push(record);
  }

  async forceFlush(): Promise<void> {
    const batch = this.pending;
    this.pending = [];
    if (batch.length === 0) return;
    await new Promise<void>((resolve, reject) => {
      this.exporter.export(batch, (result) => {
        if (result.code === ExportResultCode.SUCCESS) resolve();
        else reject(result.error ?? new Error("OTLP log export failed"));
      });
    });
  }

  async shutdown(): Promise<void> {
    this.pending = [];
    await this.exporter.shutdown();
  }
}

function createOtlpOutput(config: SiemConfig, deps: OutputDeps): SiemOutput {
  const exporter =
    deps.exporter ??
    new OTLPLogExporter({
      url: `${config.otlpEndpoint}/v1/logs`,
      headers: config.otlpHeaders,
      compression: "gzip" as OtlpExporterConfig["compression"],
    });
  const processor = new CollectingProcessor(exporter);
  // Separate provider; never registered as the global one.
  const provider = new LoggerProvider({
    resource: resourceFromAttributes({ "service.name": "verifywise-siem-export" }),
    processors: [processor],
  });
  const logger = provider.getLogger("verifywise-siem-export");
  return {
    name: "otlp",
    // One request per chunk, in order. The first failed chunk rejects the
    // send; chunks already taken are sent again with the batch next run.
    async send(lines) {
      for (const chunk of chunkLines(lines, OTLP_CHUNK_RECORDS, OTLP_CHUNK_BYTES)) {
        for (const line of chunk) {
          const event = JSON.parse(line) as Record<string, unknown>;
          const warning = event.severity === "WARNING";
          logger.emit({
            severityNumber: warning ? SeverityNumber.WARN : SeverityNumber.INFO,
            severityText: warning ? "WARNING" : "INFO",
            body: event as never,
            attributes: {
              "vw.event_type": event.event_type as string,
              "vw.organization_id": event.organization_id as number,
              "vw.source_table": event.source_table as string,
              "vw.source_id": event.source_id as number,
            },
          });
        }
        await processor.forceFlush();
      }
    },
    shutdown: () => provider.shutdown(),
  };
}

export function createOutputs(config: SiemConfig, deps: OutputDeps = {}): SiemOutput[] {
  const outputs: SiemOutput[] = [];
  if (config.stdout) outputs.push(createStdoutOutput(deps));
  if (config.otlpEndpoint) outputs.push(createOtlpOutput(config, deps));
  return outputs;
}
