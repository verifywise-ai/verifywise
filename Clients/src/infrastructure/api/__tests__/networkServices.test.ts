import { describe, it, expect } from "vitest";
import { server } from "../../../test/mocks/server";
import { http, HttpResponse } from "msw/http";

import { apiServices } from "../networkServices";

describe("apiServices", () => {
  describe("get", () => {
    it("calls CustomAxios.get with endpoint and params", async () => {
      server.use(http.get("/api/users", () => HttpResponse.json({ items: [] })));
      const result = await apiServices.get("/users", { page: 1 });
      expect(result.data).toEqual({ items: [] });
      expect(result.status).toBe(200);
    });

    it("extracts signal from params", async () => {
      const controller = new AbortController();
      server.use(http.get("/api/files", () => HttpResponse.json({ data: "test" })));
      const result = await apiServices.get("/files", {
        signal: controller.signal,
        id: 1,
      });
      expect(result.status).toBe(200);
    });

    it("keeps suppressGlobalErrorToast as a request option, not a query parameter", async () => {
      let requestedUrl = "";
      server.use(
        http.get("/api/ai-incident-managements/42", ({ request }) => {
          requestedUrl = request.url;
          return HttpResponse.json({ data: { id: 42 } });
        }),
      );
      await apiServices.get("/ai-incident-managements/42", {
        suppressGlobalErrorToast: true,
        responseType: "json",
      });
      expect(requestedUrl).not.toContain("suppressGlobalErrorToast");
    });

    it("throws CustomException on error", async () => {
      server.use(
        http.get("/api/fail", () =>
          HttpResponse.json({ message: "Internal server error" }, { status: 500 }),
        ),
      );
      await expect(apiServices.get("/fail")).rejects.toThrow("Internal server error");
    });
  });

  describe("post", () => {
    it("calls CustomAxios.post with data", async () => {
      server.use(
        http.post("/api/users", async ({ request }) => {
          const body = (await request.json()) as Record<string, unknown>;
          return HttpResponse.json({ id: body.id ?? 1 }, { status: 201 });
        }),
      );
      const result = await apiServices.post("/users", { name: "Alice" });
      expect(result.data).toEqual({ id: 1 });
      expect(result.status).toBe(201);
    });

    it("keeps a body with one-time secrets out of the development log", async () => {
      vi.stubEnv("NODE_ENV", "development");
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      vi.spyOn(console, "table").mockImplementation(() => {});
      let received: unknown;
      server.use(
        http.post("/api/complete", async ({ request }) => {
          received = await request.json();
          return HttpResponse.json({ data: null });
        }),
      );
      try {
        await apiServices.post("/complete", { code: "the-code" }, { omitBodyFromLog: true });
        expect(received).toEqual({ code: "the-code" });
        expect(log).toHaveBeenCalled();
        expect(JSON.stringify(log.mock.calls)).not.toContain("the-code");
      } finally {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
      }
    });
  });

  describe("put", () => {
    it("calls CustomAxios.put with data", async () => {
      server.use(http.put("/api/users/:id", () => HttpResponse.json({ updated: true })));
      const result = await apiServices.put("/users/1", { name: "Bob" });
      expect(result.data).toEqual({ updated: true });
    });
  });

  describe("patch", () => {
    it("calls CustomAxios.patch with data", async () => {
      server.use(http.patch("/api/users/:id", () => HttpResponse.json({ patched: true })));
      const result = await apiServices.patch("/users/1", { name: "Charlie" });
      expect(result.data).toEqual({ patched: true });
    });

    it("keeps the body out of the development log with omitBodyFromLog", async () => {
      vi.stubEnv("NODE_ENV", "development");
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      vi.spyOn(console, "table").mockImplementation(() => {});
      let received: unknown;
      server.use(
        http.patch("/api/webhook", async ({ request }) => {
          received = await request.json();
          return HttpResponse.json({ message: "OK" });
        }),
      );
      try {
        await apiServices.patch("/webhook", { value: "the-value" }, { omitBodyFromLog: true });
        expect(received).toEqual({ value: "the-value" });
        expect(log).toHaveBeenCalled();
        expect(JSON.stringify(log.mock.calls)).not.toContain("the-value");
      } finally {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
      }
    });
  });

  describe("delete", () => {
    it("calls CustomAxios.delete and returns data.data", async () => {
      server.use(
        http.delete("/api/users/:id", () =>
          HttpResponse.json({ data: { deleted: true }, message: "Deleted" }),
        ),
      );
      const result = await apiServices.delete("/users/1");
      expect(result.data).toEqual({ deleted: true });
      expect(result.statusText).toBe("Deleted");
    });
  });

  describe("error handling", () => {
    it("extracts data.data string for validation errors", async () => {
      server.use(
        http.post("/api/users", () =>
          HttpResponse.json({ data: "Email is required" }, { status: 400 }),
        ),
      );
      await expect(apiServices.post("/users", {})).rejects.toThrow("Email is required");
    });

    it("extracts data.error for alternative error format", async () => {
      server.use(
        http.get("/api/test", () =>
          HttpResponse.json({ error: "Validation failed" }, { status: 422 }),
        ),
      );
      await expect(apiServices.get("/test")).rejects.toThrow("Validation failed");
    });

    it("extracts data.data.message from STATUS_CODE-wrapped multi-field error", async () => {
      server.use(
        http.post("/api/incidents", () =>
          HttpResponse.json(
            {
              message: "Bad Request",
              data: {
                status: "error",
                message: "Incident creation validation failed",
                code: "VALIDATION_FAILED",
                errors: [{ field: "title", message: "required", code: "MISSING" }],
              },
            },
            { status: 400 },
          ),
        ),
      );
      await expect(apiServices.post("/incidents", {})).rejects.toThrow(
        "Incident creation validation failed",
      );
    });

    it("extracts data.data.error from STATUS_CODE-wrapped { error, details }", async () => {
      server.use(
        http.post("/api/mailer", () =>
          HttpResponse.json(
            {
              message: "Internal Server Error",
              data: {
                error: "Failed to send email",
                details: "SMTP timeout",
              },
            },
            { status: 500 },
          ),
        ),
      );
      await expect(apiServices.post("/mailer", {})).rejects.toThrow("Failed to send email");
    });

    it("preserves the full response body on CustomException.response for callers that need it", async () => {
      server.use(
        http.post("/api/incidents", () =>
          HttpResponse.json(
            {
              message: "Bad Request",
              data: {
                status: "error",
                message: "Incident creation validation failed",
                errors: [{ field: "title", message: "required" }],
              },
            },
            { status: 400 },
          ),
        ),
      );
      await expect(apiServices.post("/incidents", {})).rejects.toMatchObject({
        message: "Incident creation validation failed",
        status: 400,
        response: {
          message: "Bad Request",
          data: {
            errors: [{ field: "title", message: "required" }],
          },
        },
      });
    });

    it("falls back to error.message for non-Axios errors", async () => {
      server.use(http.get("/api/test", () => HttpResponse.error()));
      await expect(apiServices.get("/test")).rejects.toThrow();
    });
  });
});
