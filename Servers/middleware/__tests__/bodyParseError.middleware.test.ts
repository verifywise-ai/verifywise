import express from "express";
import { readFileSync } from "fs";
import path from "path";
import request from "supertest";
import { inspect } from "util";
import { withoutRequestBody } from "../bodyParseError.middleware";

/** Outside "test", Express prints the errors nobody handled with console.error. */
function buildApp(env = "production") {
  const app = express();
  app.set("env", env);
  app.use(express.json({ limit: "1kb" }));
  app.post("/login", (req, res) => {
    res.json({ email: req.body.email });
  });
  app.post("/token", express.urlencoded({ extended: false, parameterLimit: 2 }), (_req, res) => {
    res.json({});
  });
  app.post("/boom", (_req, _res, next) => {
    next(Object.assign(new Error("boom"), { body: "kept" }));
  });
  app.use(withoutRequestBody);
  return app;
}

async function post(app: express.Application, url: string, body: string) {
  const res = await request(app).post(url).set("Content-Type", "application/json").send(body);
  // Express queues its log line with setImmediate before it answers, so it runs before this one.
  await new Promise((resolve) => setImmediate(resolve));
  return res;
}

describe("withoutRequestBody", () => {
  let logged: string;

  beforeEach(() => {
    logged = "";
    jest.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      logged += args.map((arg) => (typeof arg === "string" ? arg : inspect(arg))).join(" ");
    });
  });

  afterEach(() => jest.restoreAllMocks());

  it.each([
    ["a missing comma", '{"email":"a@example.test","password":"S3cret-value" "remember":true}'],
    ["an unquoted value, which the parser quotes in its message", '{"password": S3cret-value}'],
    ["a form body sent as JSON", "S3cret-value&email=a@example.test"],
  ])("keeps the body of a request with %s out of the log", async (_case, body) => {
    const res = await post(buildApp(), "/login", body);

    expect(res.status).toBe(400);
    expect(logged).toContain("entity.parse.failed");
    expect(logged).not.toMatch(/S3c|a@example/);
  });

  it.each(["production", "development"])("does not echo the body in %s", async (env) => {
    const res = await post(buildApp(env), "/login", '{"password": S3cret-value}');

    expect(res.status).toBe(400);
    expect(res.text).not.toMatch(/S3c/);
  });

  it("keeps a form with too many fields out of the log", async () => {
    const res = await request(buildApp())
      .post("/token")
      .type("form")
      .send("client_secret=S3cret-value&a=1&b=2");
    await new Promise((resolve) => setImmediate(resolve));

    expect(res.status).toBe(413);
    expect(logged).toContain("parameters.too.many");
    expect(logged).not.toMatch(/S3c/);
  });

  it("keeps the status of a body that is too large", async () => {
    const res = await post(buildApp(), "/login", JSON.stringify({ email: "x".repeat(2000) }));

    expect(res.status).toBe(413);
    expect(logged).toContain("entity.too.large");
  });

  it("leaves other errors and valid requests alone", async () => {
    const app = buildApp();

    expect((await post(app, "/boom", "{}")).status).toBe(500);
    expect(logged).toContain("boom");
    expect(logged).toContain("kept");
    expect((await post(app, "/login", '{"email":"a@example.test"}')).body).toEqual({
      email: "a@example.test",
    });
  });

  it("is the last middleware of the application, after every route", () => {
    const source = readFileSync(path.join(__dirname, "../../app.ts"), "utf8");
    const mounts = source.match(/^ {2}(?:app\.use\(.*|register\w+\(app\);)/gm) ?? [];

    expect(mounts[mounts.length - 1]).toBe("  app.use(withoutRequestBody);");
  });
});
