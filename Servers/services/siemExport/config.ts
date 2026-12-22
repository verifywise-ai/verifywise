export class SiemConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SiemConfigError";
  }
}

export interface SiemConfig {
  enabled: boolean;
  stdout: boolean;
  otlpEndpoint: string | null;
  otlpHeaders: Record<string, string>;
  includePrompts: boolean;
  lagSeconds: number;
  maxRowsPerSource: number;
  maxRowsPerRun: number;
  maxSecondsPerRun: number;
  startFrom: "newest" | "beginning";
}

type Env = Record<string, string | undefined>;

function readBool(env: Env, name: string, fallback: boolean): boolean {
  const raw = env[name]?.trim().toLowerCase();
  if (!raw) return fallback;
  if (raw === "true") return true;
  if (raw === "false") return false;
  throw new SiemConfigError(`${name} must be "true" or "false"`);
}

function readInt(env: Env, name: string, fallback: number, min: number): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  if (!/^\d+$/.test(raw) || Number(raw) < min) {
    throw new SiemConfigError(`${name} must be a whole number of at least ${min}`);
  }
  return Number(raw);
}

function readEndpoint(env: Env): string | null {
  const raw = env.SIEM_EXPORT_OTLP_ENDPOINT?.trim();
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new SiemConfigError("SIEM_EXPORT_OTLP_ENDPOINT must be an http or https URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new SiemConfigError("SIEM_EXPORT_OTLP_ENDPOINT must be an http or https URL");
  }
  return raw.replace(/\/+$/, "");
}

// Values may hold tokens, so errors name the variable only.
function readHeaders(env: Env): Record<string, string> {
  const raw = env.SIEM_EXPORT_OTLP_HEADERS?.trim();
  if (!raw) return {};
  const headers: Record<string, string> = {};
  for (const part of raw.split(",")) {
    const pair = part.trim();
    if (!pair) continue;
    const eq = pair.indexOf("=");
    const key = eq > 0 ? pair.slice(0, eq).trim() : "";
    if (!key) {
      throw new SiemConfigError(
        'SIEM_EXPORT_OTLP_HEADERS must look like "name=value,name2=value2"',
      );
    }
    headers[key] = pair.slice(eq + 1).trim();
  }
  return headers;
}

export function readSiemConfig(env: Env = process.env): SiemConfig {
  const startRaw = env.SIEM_EXPORT_START_FROM?.trim().toLowerCase() || "newest";
  if (startRaw !== "newest" && startRaw !== "beginning") {
    throw new SiemConfigError('SIEM_EXPORT_START_FROM must be "newest" or "beginning"');
  }
  const config: SiemConfig = {
    enabled: readBool(env, "SIEM_EXPORT_ENABLED", false),
    stdout: readBool(env, "SIEM_EXPORT_STDOUT", true),
    otlpEndpoint: readEndpoint(env),
    otlpHeaders: readHeaders(env),
    includePrompts: readBool(env, "SIEM_EXPORT_INCLUDE_PROMPTS", false),
    lagSeconds: readInt(env, "SIEM_EXPORT_LAG_SECONDS", 120, 0),
    maxRowsPerSource: readInt(env, "SIEM_EXPORT_MAX_ROWS_PER_SOURCE", 2000, 1),
    maxRowsPerRun: readInt(env, "SIEM_EXPORT_MAX_ROWS_PER_RUN", 20000, 1),
    maxSecondsPerRun: readInt(env, "SIEM_EXPORT_MAX_SECONDS_PER_RUN", 45, 1),
    startFrom: startRaw,
  };
  if (config.enabled && !config.stdout && !config.otlpEndpoint) {
    throw new SiemConfigError(
      "SIEM_EXPORT_ENABLED needs an output: set SIEM_EXPORT_STDOUT=true or SIEM_EXPORT_OTLP_ENDPOINT",
    );
  }
  return config;
}
