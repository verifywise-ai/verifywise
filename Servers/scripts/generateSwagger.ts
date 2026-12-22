/**
 * Swagger/OpenAPI Generator
 *
 * Reads all registered route files, extracts endpoints, and generates an OpenAPI 3.0 YAML spec.
 * Run: npm run generate:swagger  (or: npx ts-node scripts/generateSwagger.ts)
 *
 * What it does:
 * 1. Parses the route registration files (REGISTRATION_FILES: app.ts today; legacy
 *    registration modules and routes/v1/index.ts are added as app.ts is decomposed)
 *    to get the base path -> route file mapping.
 * 2. Reads each route file to extract method, path, middleware, and handler name.
 * 3. Infers bearerAuth security for routes protected by authenticateJWT / superAdminOnly.
 * 4. Merges the discovered endpoints into the existing swagger.yaml, preserving rich
 *    metadata (descriptions, request/response schemas, examples) for operations that
 *    already exist.
 * 5. Outputs the merged spec to Servers/swagger.yaml.
 */

import * as fs from "fs";
import * as path from "path";
import YAML from "yamljs";

import {
  API_DEPRECATIONS,
  ApiDeprecation,
  DEPRECATION_NOTICE_PREFIX,
  deprecationNotice,
} from "./apiDeprecations";

const SERVERS_DIR = path.resolve(__dirname, "..");
const APP_FILE = path.join(SERVERS_DIR, "app.ts");
const ROUTES_DIR = path.join(SERVERS_DIR, "routes");
const EXTENSIONS_DIR = path.join(SERVERS_DIR, "extensions");
const SWAGGER_FILE = path.join(SERVERS_DIR, "swagger.yaml");

interface RawEndpoint {
  method: string;
  routePath: string;
  handlerName: string;
  auth: boolean;
  roles: string[];
}

export interface Endpoint extends RawEndpoint {
  path: string;
  openApiPath: string;
  tag: string;
  basePath: string;
  routeFile: string;
}

interface RouteRegistration {
  basePath: string;
  importName: string;
  isFactory: boolean;
  line: number;
  // Absolute path of the file the registration was parsed from. Imports are
  // resolved relative to this file's directory.
  sourceFile: string;
  // Set for registrations expanded from a versioned registry (e.g. "v1");
  // used to derive version-aware OpenAPI tags.
  apiVersion?: string;
}

// Files parsed for route registrations, in mount order. app.ts holds the
// global middleware and the mounts that stay top-level (webhooks, the /v1
// gateway proxy, /api/v1). The legacy registration modules (routes/legacy/)
// are listed in the order app.ts calls their register functions. The v1
// registry (routes/v1/index.ts) is not listed here: it is expanded in place
// when the /api/v1 mount in app.ts is parsed.
const REGISTRATION_FILES = [
  APP_FILE,
  path.join(ROUTES_DIR, "legacy", "coreAuth.routes.ts"),
  path.join(ROUTES_DIR, "legacy", "vendors.routes.ts"),
  path.join(ROUTES_DIR, "legacy", "projectsRisks.routes.ts"),
  path.join(ROUTES_DIR, "legacy", "billingMisc.routes.ts"),
  path.join(ROUTES_DIR, "legacy", "filesData.routes.ts"),
  path.join(ROUTES_DIR, "legacy", "frameworks.routes.ts"),
  path.join(ROUTES_DIR, "legacy", "aiGovernance.routes.ts"),
  path.join(ROUTES_DIR, "legacy", "aiPlatform.routes.ts"),
  path.join(ROUTES_DIR, "legacy", "workflows.routes.ts"),
  path.join(ROUTES_DIR, "legacy", "reporting.routes.ts"),
];

// Versioned API registry (ADR 0001). app.ts mounts this router once at
// /api/v1; its `router.use("/<resource>", <router>)` registrations are
// expanded in place so the generated spec keeps mount order.
const V1_REGISTRY_FILE = path.join(ROUTES_DIR, "v1", "index.ts");
const V1_MOUNT_PATH = "/api/v1";

// ---------------------------------------------------------------------------
// Parse the registration files for route registrations
// ---------------------------------------------------------------------------
export function parseAppFile(): RouteRegistration[] {
  const registrations: RouteRegistration[] = [];

  for (const sourceFile of REGISTRATION_FILES) {
    const content = fs.readFileSync(sourceFile, "utf-8");
    const lines = content.split("\n");

    // Matches:
    //   app.use("/api/users", userRoutes);
    //   app.use("/api/deepeval", deepEvalRoutes());
    //   app.use("/api/automations", automation);
    const useRegex = /app\.use\s*\(\s*"([^"]+)"\s*,\s*(\w+)(?:\s*\(\s*\))?\s*\)/g;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      let match: RegExpExecArray | null;
      while ((match = useRegex.exec(line)) !== null) {
        // The /api/v1 mount is a nested registry router, not a route file:
        // expand its router.use() registrations in place so endpoints keep
        // their runtime mount order and get version-aware tags.
        if (match[1] === V1_MOUNT_PATH && fs.existsSync(V1_REGISTRY_FILE)) {
          registrations.push(...parseVersionedRegistry(V1_MOUNT_PATH, V1_REGISTRY_FILE));
          continue;
        }
        registrations.push({
          basePath: match[1],
          importName: match[2],
          isFactory: line.includes(`${match[2]}()`),
          line: i + 1,
          sourceFile,
        });
      }
    }

    // Inline health endpoints (/health, /health/live, /health/ready) live in
    // app.ts only.
    if (sourceFile === APP_FILE) {
      for (const match of content.matchAll(/app\.get\("(\/health(?:\/[a-z]+)?)"/g)) {
        registrations.push({
          basePath: match[1],
          importName: "_inline_health",
          isFactory: false,
          line: 0,
          sourceFile,
        });
      }
    }
  }

  return registrations;
}

// ---------------------------------------------------------------------------
// Parse a versioned registry (routes/v1/index.ts) for router.use()
// registrations and expand them under the registry's mount path.
// ---------------------------------------------------------------------------
function parseVersionedRegistry(mountPath: string, registryFile: string): RouteRegistration[] {
  const apiVersion = mountPath.replace(/^\/api\//, ""); // "/api/v1" -> "v1"
  const content = fs.readFileSync(registryFile, "utf-8");
  const lines = content.split("\n");
  const registrations: RouteRegistration[] = [];

  // Matches the registry convention:
  //   router.use("/shadow-ai", shadowAiIngestionRoutes);
  const useRegex = /router\.use\s*\(\s*"([^"]+)"\s*,\s*(\w+)(?:\s*\(\s*\))?\s*\)/g;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let match: RegExpExecArray | null;
    while ((match = useRegex.exec(line)) !== null) {
      registrations.push({
        basePath: mountPath + match[1],
        importName: match[2],
        isFactory: line.includes(`${match[2]}()`),
        line: i + 1,
        sourceFile: registryFile,
        apiVersion,
      });
    }
  }

  return registrations;
}

// ---------------------------------------------------------------------------
// Extract the local binding names from an import statement's binding clause.
// Handles default imports, named imports (incl. aliases), and mixed forms:
//   userRoutes                          -> ["userRoutes"]
//   virtualFolderRoutes, { filesFolderRouter } -> ["virtualFolderRoutes", "filesFolderRouter"]
//   { a, b as c }                       -> ["a", "c"]
// ---------------------------------------------------------------------------
function parseImportedNames(bindings: string): string[] {
  const names: string[] = [];
  const namedMatch = bindings.match(/\{([^}]*)\}/);
  const defaultPart = bindings
    .replace(/\{[^}]*\}/, "")
    .replace(/,/g, " ")
    .trim();
  if (defaultPart && !defaultPart.startsWith("*")) {
    names.push(defaultPart);
  }
  if (namedMatch) {
    for (const entry of namedMatch[1].split(",")) {
      const e = entry.trim();
      if (!e) continue;
      const asMatch = e.match(/\bas\s+(\w+)$/);
      names.push(asMatch ? asMatch[1] : e);
    }
  }
  return names;
}

// ---------------------------------------------------------------------------
// Resolve an imported router binding to its route file by parsing the source
// file's own import statements. The specifier is resolved relative to the
// source file's directory, so registration modules outside Servers/ root
// (routes/legacy/*.ts, routes/v1/index.ts) work unchanged. Only resolutions
// that land on an existing .ts file under routes/ or extensions/ are
// accepted; anything else returns null so callers can fall back to the legacy
// heuristics.
// ---------------------------------------------------------------------------
function resolveImportBinding(sourceFile: string, importName: string): string | null {
  const content = fs.readFileSync(sourceFile, "utf-8");
  const sourceDir = path.dirname(sourceFile);
  const importRegex = /import\s+([^;]+?)\s+from\s+"(\.[^"]+)";/g;

  let match: RegExpExecArray | null;
  while ((match = importRegex.exec(content)) !== null) {
    const bindings = match[1];
    const specifier = match[2];
    if (!parseImportedNames(bindings).includes(importName)) continue;

    let resolved = path.resolve(sourceDir, specifier);
    if (resolved.endsWith(".js")) resolved = resolved.slice(0, -3);
    if (resolved.endsWith(".ts")) resolved = resolved.slice(0, -3);
    resolved += ".ts";

    if (!fs.existsSync(resolved)) continue;

    const rel = path.relative(SERVERS_DIR, resolved);
    if (rel.startsWith("routes" + path.sep) || rel.startsWith("extensions" + path.sep)) {
      return resolved;
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// Find the route file that corresponds to an imported router binding.
// Prefers binding-exact import resolution relative to the file the
// registration was parsed from; falls back to the legacy substring heuristics
// (which read sourceFile, i.e. app.ts for the flat mount list).
// ---------------------------------------------------------------------------
export function findRouteFile(importName: string, sourceFile: string = APP_FILE): string | null {
  const resolved = resolveImportBinding(sourceFile, importName);
  if (resolved) return resolved;

  const content = fs.readFileSync(sourceFile, "utf-8");
  // Match imports from either the legacy `./routes/` folder or the newer
  // `./extensions/<key>/` layout — both register Express routers.
  const importPathRegex = /from\s+"\.\/(routes|extensions)\/([^"]+)";/g;

  const allImportLines = content
    .split("\n")
    .filter(
      (line) =>
        line.includes("import") && (line.includes("./routes/") || line.includes("./extensions/")),
    );

  for (const line of allImportLines) {
    if (line.includes(importName)) {
      let subdir: string | undefined;
      let fileRef: string | undefined;
      let match: RegExpExecArray | null;
      importPathRegex.lastIndex = 0;
      while ((match = importPathRegex.exec(line)) !== null) {
        subdir = match[1];
        fileRef = match[2];
      }
      if (!subdir || !fileRef) continue;
      if (fileRef.endsWith(".js")) fileRef = fileRef.slice(0, -3);
      const candidate = path.join(SERVERS_DIR, subdir, fileRef + ".ts");
      if (fs.existsSync(candidate)) return candidate;
    }
  }

  // Fallback: match import name against .route.ts filenames under both
  // ./routes and ./extensions/*/.
  const routeCandidates = fs.readdirSync(ROUTES_DIR).filter((f) => f.endsWith(".route.ts"));
  const extensionCandidates: string[] = [];
  if (fs.existsSync(EXTENSIONS_DIR)) {
    for (const dir of fs.readdirSync(EXTENSIONS_DIR)) {
      const extDir = path.join(EXTENSIONS_DIR, dir);
      if (!fs.statSync(extDir).isDirectory()) continue;
      for (const f of fs.readdirSync(extDir)) {
        if (f.endsWith(".route.ts")) extensionCandidates.push(path.join(dir, f));
      }
    }
  }
  const normalizedImport = importName.toLowerCase().replace("routes", "");
  for (const f of routeCandidates) {
    const baseName = f.replace(".route.ts", "").toLowerCase();
    if (normalizedImport.includes(baseName) || baseName.includes(normalizedImport)) {
      return path.join(ROUTES_DIR, f);
    }
  }
  for (const relPath of extensionCandidates) {
    const baseName = path.basename(relPath).replace(".route.ts", "").toLowerCase();
    if (normalizedImport.includes(baseName) || baseName.includes(normalizedImport)) {
      return path.join(EXTENSIONS_DIR, relPath);
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// Remove single-line comments from route file content
// ---------------------------------------------------------------------------
function removeComments(content: string): string {
  // Naive but sufficient for route files: strip // comments unless preceded by :
  return content.replace(/(^|[^:])\/\/.*$/gm, "$1");
}

// ---------------------------------------------------------------------------
// Parse a route file for endpoints
// ---------------------------------------------------------------------------
export function parseRouteFile(filePath: string): RawEndpoint[] {
  const rawContent = fs.readFileSync(filePath, "utf-8");
  const content = removeComments(rawContent);
  const endpoints: RawEndpoint[] = [];

  // Detect router-level auth middleware
  let routerAuth = false;
  let routerRoles: string[] = [];
  const routerUseRegex = /router\.use\s*\(\s*([^)]+)\s*\)/g;
  let useMatch: RegExpExecArray | null;

  while ((useMatch = routerUseRegex.exec(content)) !== null) {
    const args = useMatch[1];
    if (args.includes("authenticateJWT") || args.includes("superAdminOnly")) {
      routerAuth = true;
    }
    const authRoles = extractRoles(args);
    for (const r of authRoles) {
      if (!routerRoles.includes(r)) routerRoles.push(r);
    }
  }

  const routeCallRegex = /router\.(get|post|put|patch|delete)\s*\(/g;
  let routeMatch: RegExpExecArray | null;

  while ((routeMatch = routeCallRegex.exec(content)) !== null) {
    const method = routeMatch[1];
    const startIdx = routeMatch.index + routeMatch[0].length;

    // Balance parentheses to find the matching closing )
    let depth = 1;
    let endIdx = startIdx;
    while (endIdx < content.length && depth > 0) {
      if (content[endIdx] === "(") depth++;
      if (content[endIdx] === ")") depth--;
      endIdx++;
    }

    const innerContent = content.substring(startIdx, endIdx - 1).trim();
    const pathMatch = innerContent.match(/^"([^"]*)"/);
    if (!pathMatch) continue;

    const routePath = pathMatch[1];
    const argsStr = innerContent.substring(pathMatch[0].length);

    const args = splitArgs(argsStr);
    const middlewarePatterns = [
      "authenticateJWT",
      "superAdminOnly",
      "authorize",
      "multer",
      "upload.",
      "express",
      "jsonParser",
      "rawParser",
      "proxy",
      "validateId",
      "validateVisibility",
      "validate",
      "limiter",
      "checkCache",
      "cacheResponse",
    ];

    let auth = routerAuth;
    let handlerName = "unknown";
    const roles = [...routerRoles];

    for (let i = args.length - 1; i >= 0; i--) {
      const arg = args[i];
      const isMiddleware = middlewarePatterns.some((mw) => arg.includes(mw));

      if (isMiddleware) {
        if (arg.includes("authenticateJWT") || arg.includes("superAdminOnly")) {
          auth = true;
        }
        const argRoles = extractRoles(arg);
        for (const r of argRoles) {
          if (!roles.includes(r)) roles.push(r);
        }
      } else if (handlerName === "unknown") {
        if (/^[a-zA-Z_]\w*(?:\.[a-zA-Z_]\w*)*$/.test(arg)) {
          handlerName = arg;
        } else if (arg.includes("=>") || arg.includes("function")) {
          handlerName = "anonymous";
        }
      }
    }

    endpoints.push({ method, routePath, handlerName, auth, roles });
  }

  return endpoints;
}

function splitArgs(argsStr: string): string[] {
  const args: string[] = [];
  let depth = 0;
  let current = "";

  for (const ch of argsStr) {
    if (ch === "(" || ch === "[") depth++;
    if (ch === ")" || ch === "]") depth--;
    if (ch === "," && depth === 0) {
      const trimmed = current.trim();
      if (trimmed) args.push(trimmed);
      current = "";
    } else {
      current += ch;
    }
  }

  const lastTrimmed = current.trim();
  if (lastTrimmed) args.push(lastTrimmed);

  return args;
}

function extractRoles(args: string): string[] {
  const roles: string[] = [];
  const rolesMatch = args.match(/authorize\(\[([^\]]+)\]\)/);
  if (rolesMatch) {
    rolesMatch[1]
      .split(",")
      .map((r) => r.trim().replace(/"/g, ""))
      .forEach((r) => {
        if (r && !roles.includes(r)) roles.push(r);
      });
  }
  if (args.includes("superAdminOnly") && !roles.includes("Super Admin")) {
    roles.push("Super Admin");
  }
  return roles;
}

// ---------------------------------------------------------------------------
// Build full endpoint inventory
// ---------------------------------------------------------------------------
export function buildEndpoints(): Endpoint[] {
  const registrations = parseAppFile();
  const endpoints: Endpoint[] = [];

  for (const reg of registrations) {
    if (reg.importName === "_inline_health") {
      endpoints.push({
        method: "get",
        routePath: "/",
        handlerName:
          reg.basePath === "/health"
            ? "healthCheck"
            : `healthCheck_${reg.basePath.split("/").pop()}`,
        auth: false,
        roles: [],
        path: reg.basePath,
        openApiPath: reg.basePath,
        tag: "System",
        basePath: reg.basePath,
        routeFile: "app.ts",
      });
      continue;
    }

    const routeFilePath = findRouteFile(reg.importName, reg.sourceFile);
    if (!routeFilePath || !fs.existsSync(routeFilePath)) {
      console.warn(`  Could not find route file for: ${reg.basePath} (${reg.importName})`);
      continue;
    }

    const rawEndpoints = parseRouteFile(routeFilePath);
    const baseTag = deriveTag(reg.basePath);
    const tag = reg.apiVersion ? `${reg.apiVersion}: ${baseTag}` : baseTag;

    for (const ep of rawEndpoints) {
      const fullPath = reg.basePath + ep.routePath;
      const openApiPath = expressPathToOpenApiPath(fullPath);

      endpoints.push({
        method: ep.method,
        routePath: ep.routePath,
        handlerName: ep.handlerName,
        auth: ep.auth,
        roles: ep.roles,
        path: fullPath,
        openApiPath,
        tag,
        basePath: reg.basePath,
        routeFile: path.basename(routeFilePath),
      });
    }
  }

  return endpoints;
}

export function expressPathToOpenApiPath(expressPath: string): string {
  let p = expressPath.replace(/^\/api/, "").replace(/\/:(\w+)/g, "/{$1}");

  if (p.length > 1 && p.endsWith("/")) {
    p = p.slice(0, -1);
  }

  return p || "/";
}

export function deriveTag(basePath: string): string {
  const tagMap: Record<string, string> = {
    "/api/users": "Users",
    "/api/projects": "Projects",
    "/api/projectRisks": "Project Risks",
    "/api/vendorRisks": "Vendor Risks",
    "/api/vendors": "Vendors",
    "/api/v1/vendors": "Vendors",
    "/api/v1/vendor-research": "Vendor Research",
    "/api/v1/vendor-risk-findings": "Vendor Risk Findings",
    "/api/modelRisks": "Model Risks",
    "/api/modelInventory": "Model Inventory",
    "/api/modelInventoryHistory": "Model Inventory",
    "/api/datasets": "Datasets",
    "/api/dataset-change-history": "Datasets",
    "/api/policies": "Policies",
    "/api/tasks": "Tasks",
    "/api/training": "Training",
    "/api/organizations": "Organizations",
    "/api/roles": "Roles",
    "/api/files": "Files",
    "/api/file-manager": "Files",
    "/api/virtual-folders": "Files",
    "/api/mail": "Mail",
    "/api/invitations": "Invitations",
    "/api/frameworks": "Frameworks",
    "/api/eu-ai-act": "EU AI Act",
    "/api/iso-42001": "ISO 42001",
    "/api/iso-27001": "ISO 27001",
    "/api/nist-ai-rmf": "NIST AI RMF",
    "/api/compliance": "Compliance",
    "/api/fria": "FRIA",
    "/api/ce-marking": "CE Marking",
    "/api/pmm": "Post-Market Monitoring",
    "/api/ai-gateway": "AI Gateway",
    "/api/ai-detection": "AI Detection",
    "/api/ai-detection/repositories": "AI Detection",
    "/api/shadow-ai": "Shadow AI",
    "/api/v1/shadow-ai": "Shadow AI",
    "/api/v1/shadow-ai-syslog": "Shadow AI",
    "/api/v1/intake-tier-suggestion": "Intake Forms",
    "/api/v1/intake-submissions": "Intake submissions",
    "/api/v1/use-case-org-settings": "Use Case Settings",
    "/api/v1/use-case-templates": "Use Case Templates",
    "/api/v1/framework-import": "Extensions",
    "/api/v1/risk-import": "Risk import",
    "/api/v1/policies": "Policies",
    "/api/v1/agent-skills": "Agent skills",
    "/api/ai-incident-managements": "Incidents",
    "/api/approval-workflows": "Approval Workflows",
    "/api/approval-requests": "Approval Workflows",
    "/api/automations": "Automations",
    "/api/extensions": "Extensions",
    "/api/extensions/slack": "Extensions",
    "/api/extensions/mlflow": "Extensions",
    "/api/extensions/azure-ai-foundry": "Extensions",
    "/api/extensions/jira-assets": "Extensions",
    "/api/extensions/model-lifecycle": "Extensions",
    "/api/extensions/risk-import": "Extensions",
    "/api/extensions/dataset-bulk-upload": "Extensions",
    "/api/notifications": "Notifications",
    "/api/entity-graph": "Entity Graph",
    "/api/evidenceHub": "Evidence",
    "/api/search": "Search",
    "/api/notes": "Notes",
    "/api/shares": "Share Links",
    "/api/agent-primitives": "Agent Discovery",
    "/api/aiTrustCentre": "AI Trust Centre",
    "/api/super-admin": "Super Admin",
    "/api/v1/super-admin": "Super Admin",
    "/api/v1/event-logs": "System",
    "/api/v1/notifications": "Notifications",
    "/api/internal": "Internal",
    "/api/audit-ledger": "Audit",
    "/api/feature-settings": "Settings",
    "/api/logger": "System",
    "/api/reporting": "Reporting",
    "/api/dashboard": "Dashboard",
    "/api/autoDrivers": "Demo Data",
    "/api/assessments": "Assessments",
    "/api/questions": "Assessments",
    "/api/webhooks": "Webhooks",
    "/api/slackWebhooks": "Integrations",
    "/api/integrations/github": "Integrations",
    "/api/tokens": "Authentication",
    "/api/llm-keys": "LLM Keys",
    "/api/evaluation-llm-keys": "LLM Evals",
    "/api/deepeval": "LLM Evals",
    "/api/tiers": "Subscriptions",
    "/api/user-preferences": "Users",
    "/api/advisor": "AI Advisor",
    "/api/intake": "Intake Forms",
    "/api/version": "System",
    "/api/policy-linked": "Policies",
    "/api/quantitative-risks": "Quantitative Risks",
    "/api/risk-benchmarks": "Risk Benchmarks",
    "/api/riskHistory": "Risk History",
    "/api/readiness": "Readiness",
    "/api/ssoConfig": "SSO Config",
    "/api/ai-approvals": "AI Approvals",
    "/api/ai-approval-rules": "AI Approval Rules",
    "/api/ai-apps": "AI Apps",
    "/api/ai-audit": "AI Audit",
    "/api/ai-content": "AI Content",
    "/api/ai-confirmation": "AI Confirmation",
    "/api/custom-fields": "Custom Fields",
    "/api/evidence-ai": "Evidence AI",
    "/api/governance-os": "Governance OS",
    "/.well-known": "MCP sign-in",
  };

  if (basePath.includes("change-history")) {
    return "Change History";
  }

  return (
    tagMap[basePath] ||
    basePath
      .replace("/api/", "")
      .replace(/-/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

function humanizeHandlerName(name: string): string {
  return name
    .replace(/([A-Z])/g, " $1")
    .replace(/^./, (c) => c.toUpperCase())
    .trim();
}

// ---------------------------------------------------------------------------
// Merge discovered endpoints into existing swagger.yaml
// ---------------------------------------------------------------------------

// Generator-owned API description, (re)applied on every run, so the
// versioning conventions live here: an edit to info.description in
// swagger.yaml is overwritten. Operation metadata and schemas are the parts
// of swagger.yaml that are edited by hand (see Servers/CLAUDE.md).
const API_DOC_DESCRIPTION = `AI Governance Platform API.

**Versioning (ADR 0001):** paths under \`/v1/...\` (relative to the \`/api\`
server — e.g. \`/v1/shadow-ai/events\` is served at \`/api/v1/shadow-ai/events\`)
are the versioned API surface. All other paths are the legacy, unversioned
surface: backward-compatible, frozen for bug fixes only, and deprecated
through the process in \`docs/technical/adr/0001-api-versioning.md\`. New
endpoints and changed contracts are introduced under \`/api/v1\`.

**Tags:** versioned operations are tagged \`v1: <Resource>\`; legacy
operations keep their historical tags.`;

const deprecationKey = (method: string, openApiPath: string) =>
  `${method.toLowerCase()} ${openApiPath}`;

/**
 * Applies the deprecation list (scripts/apiDeprecations.ts, ADR 0001 §7) to one
 * operation: a listed operation gets `deprecated: true` and the Sunset notice
 * as the first paragraph of its description. A notice from an earlier run is
 * always stripped first, so the output is stable across regenerations, and an
 * operation taken off the list loses both the notice and the flag. Runs before
 * the role note is appended, so the notice stays ahead of `Requires role: ...`.
 */
export function applyDeprecation(operation: any, entry: ApiDeprecation | undefined): void {
  const current = typeof operation.description === "string" ? operation.description : "";
  let rest = current;
  let hadNotice = false;
  if (current.startsWith(DEPRECATION_NOTICE_PREFIX)) {
    hadNotice = true;
    const end = current.indexOf("\n\n");
    rest = end === -1 ? "" : current.slice(end + 2).replace(/^\n+/, "");
  }

  if (entry) {
    const notice = deprecationNotice(entry);
    operation.description = rest.trim() ? `${notice}\n\n${rest}` : notice;
    operation.deprecated = true;
    return;
  }

  if (hadNotice) {
    if (rest.trim()) operation.description = rest;
    else delete operation.description;
    delete operation.deprecated;
  }
}

/** Deprecation entries that match no discovered endpoint (a stale list). */
export function findUnmatchedDeprecations(
  endpoints: Endpoint[],
  deprecations: ApiDeprecation[] = API_DEPRECATIONS,
): ApiDeprecation[] {
  const known = new Set(endpoints.map((ep) => deprecationKey(ep.method, ep.openApiPath)));
  return deprecations.filter((d) => !known.has(deprecationKey(d.method, d.path)));
}

export function mergeSwagger(
  endpoints: Endpoint[],
  existing: any,
  deprecations: ApiDeprecation[] = API_DEPRECATIONS,
): any {
  const deprecationsByKey = new Map(deprecations.map((d) => [deprecationKey(d.method, d.path), d]));
  const doc = JSON.parse(JSON.stringify(existing));

  // Ensure top-level structure
  doc.openapi = doc.openapi || "3.0.0";
  doc.info = doc.info || { title: "VerifyWise API", version: "2.0.0" };
  doc.info.description = API_DOC_DESCRIPTION;
  doc.paths = doc.paths || {};
  doc.components = doc.components || {};
  doc.components.securitySchemes = doc.components.securitySchemes || {
    bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
  };

  const existingPaths = doc.paths;
  const newPaths: Record<string, Record<string, any>> = {};
  const usedOperationIds = new Set<string>();
  const allTags = new Set<string>();

  // Process endpoints in the existing spec's path order so regeneration is
  // stable no matter how route registration is organized across app.ts and
  // the legacy/v1 registration modules. Without this, reordering mounts would
  // reshuffle the paths: block and swap operationIds between duplicate
  // handler names (first occurrence wins the bare id). Undocumented endpoints
  // keep their discovery order at the end.
  const existingOrder = new Map(Object.keys(existingPaths).map((p, i) => [p, i]));
  const orderedEndpoints = [...endpoints].sort((a, b) => {
    const ai = existingOrder.get(a.openApiPath) ?? Number.MAX_SAFE_INTEGER;
    const bi = existingOrder.get(b.openApiPath) ?? Number.MAX_SAFE_INTEGER;
    return ai - bi;
  });

  for (const ep of orderedEndpoints) {
    const method = ep.method.toLowerCase();
    const openApiPath = ep.openApiPath;

    if (!newPaths[openApiPath]) {
      newPaths[openApiPath] = {};
    }

    const existingOp = existingPaths[openApiPath]?.[method];
    let operation: any;

    if (existingOp) {
      // Preserve existing metadata but refresh tags, operationId, and security
      operation = JSON.parse(JSON.stringify(existingOp));
    } else {
      // Create a minimal operation
      operation = {
        summary: humanizeHandlerName(ep.handlerName),
        responses: {
          "200": { description: "Success" },
          "500": { description: "Internal server error" },
        },
      };
    }

    operation.tags = [ep.tag];

    // Unique operationId
    let operationId = ep.handlerName;
    if (usedOperationIds.has(operationId)) {
      const prefix = ep.basePath.replace("/api/", "").replace(/[^a-zA-Z0-9]/g, "_");
      operationId = `${prefix}_${ep.handlerName}`;
    }
    operation.operationId = operationId;
    usedOperationIds.add(operationId);

    if (ep.auth) {
      operation.security = [{ bearerAuth: [] }];
    } else {
      delete operation.security;
    }

    applyDeprecation(operation, deprecationsByKey.get(deprecationKey(method, openApiPath)));

    // Append (never overwrite) the role note, so hand-written descriptions in
    // swagger.yaml survive regeneration. Any previous role note is stripped
    // first to keep the output stable across runs.
    if (ep.roles.length > 0) {
      const roleNote = `Requires role: ${ep.roles.join(" or ")}`;
      const baseDescription =
        typeof operation.description === "string"
          ? operation.description.replace(/\s*Requires role: [^\n]*$/, "").trim()
          : "";
      operation.description = baseDescription ? `${baseDescription} ${roleNote}` : roleNote;
    }

    allTags.add(ep.tag);

    newPaths[openApiPath][method] = operation;
  }

  // Preserve shared path-level parameters if any
  for (const [p, methods] of Object.entries(existingPaths)) {
    if (newPaths[p] && (methods as any).parameters) {
      newPaths[p].parameters = (methods as any).parameters;
    }
  }

  doc.paths = newPaths;

  // Update tags list
  doc.tags = [...allTags].sort().map((name) => ({ name }));

  return doc;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
if (require.main === module) {
  main();
}

function main() {
  console.log("Parsing route registration files for route mappings...");
  const endpoints = buildEndpoints();
  console.log(`Found ${endpoints.length} endpoints`);

  const methods = ["get", "post", "put", "patch", "delete"];
  for (const m of methods) {
    const count = endpoints.filter((e) => e.method === m).length;
    console.log(`  ${m.toUpperCase()}: ${count}`);
  }

  const unresolved = endpoints.filter((e) => e.handlerName === "unknown");
  if (unresolved.length > 0) {
    console.warn(`\nWarning: ${unresolved.length} endpoints with unresolved handlers:`);
    unresolved.forEach((e) => console.warn(`  ${e.method.toUpperCase()} ${e.path}`));
  }

  const unmatched = findUnmatchedDeprecations(endpoints);
  if (unmatched.length > 0) {
    console.error("\nscripts/apiDeprecations.ts lists endpoints that no route defines:");
    unmatched.forEach((d) => console.error(`  ${d.method.toUpperCase()} ${d.path}`));
    process.exit(1);
  }

  console.log("\nLoading existing swagger.yaml...");
  let existing: any;
  if (fs.existsSync(SWAGGER_FILE)) {
    existing = YAML.load(SWAGGER_FILE);
  } else {
    existing = {};
  }

  console.log("Merging endpoints into OpenAPI spec...");
  const merged = mergeSwagger(endpoints, existing);

  console.log("Writing swagger.yaml...");
  fs.writeFileSync(SWAGGER_FILE, YAML.stringify(merged, 10, 2), "utf-8");
  console.log(`Written to ${SWAGGER_FILE}`);

  const pathCount = Object.keys(merged.paths).length;
  let opCount = 0;
  for (const methods of Object.values(merged.paths)) {
    opCount += Object.keys(methods as any).length;
  }
  console.log(`Total paths: ${pathCount}, operations: ${opCount}`);
}
