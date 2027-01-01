import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import { delivery, deliveryDetail, EVENT_TYPES, webhook } from "./fixtures";

/** Everything but the transport is real here: networkServices.ts logs requests in development. */
const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("../../../../../infrastructure/api/customAxios", () => ({ default: http }));

import Webhooks from "../index";

const SECRET = "whsec_bm90LWluLWFueS1sb2c=";
const BODY = '{"id":"evt_01","data":{"record":{"name":"Body of a customer"}}}';
const BASE = "/v1/webhook-endpoints";
const ANSWERS: Record<string, unknown> = {
  "/v1/webhook-settings": { enabled: true },
  [BASE]: [webhook()],
  [`${BASE}/event-types`]: EVENT_TYPES,
  [`${BASE}/7`]: webhook(),
  [`${BASE}/7/deliveries`]: { deliveries: [delivery()], total: 1 },
  [`${BASE}/7/deliveries/31`]: deliveryDetail({ body: BODY }),
};
const METHODS = ["log", "info", "debug", "warn", "error", "table"] as const;

describe("the console in development", () => {
  let spies: ReturnType<typeof vi.spyOn>[];
  const logged = () =>
    JSON.stringify(
      spies.flatMap(({ mock }) => mock.calls),
      (_key, value) => (value instanceof Error ? `${value.message} ${value.stack}` : value),
    );

  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "development");
    spies = METHODS.map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
    http.get.mockImplementation(async (path: string) => ({
      status: 200,
      data: { message: "OK", data: ANSWERS[path] },
    }));
    http.post.mockResolvedValue({
      status: 200,
      data: { message: "OK", data: { endpoint: webhook(), secret: SECRET } },
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("gets neither the body of a delivery nor the secret", async () => {
    renderWithProviders(<Webhooks />, { route: "/settings/webhooks?webhook=7" });
    fireEvent.click(await screen.findByTestId("webhook-delivery-31"));
    expect(await screen.findByTestId("webhook-delivery-body")).toHaveTextContent(
      "Body of a customer",
    );
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }));

    fireEvent.click(screen.getByTestId("webhook-actions"));
    fireEvent.click(await screen.findByTestId("webhook-action-replace-secret"));
    fireEvent.click(await screen.findByRole("button", { name: "Replace secret" }));
    expect(await screen.findByLabelText("Signing secret")).toHaveValue(SECRET);

    // The code that logs did run.
    expect(logged()).toContain(`${BASE}/7/deliveries/31`);
    expect(logged()).not.toContain("Body of a customer");
    expect(logged()).not.toContain(SECRET);
  });
});
