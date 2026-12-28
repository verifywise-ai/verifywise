import { fireEvent, screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw/http";
import { server } from "../../../../../test/mocks/server";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import type { CopilotUsageOverview } from "../../../../../application/repository/copilotUsage.repository";
import CopilotUsageConfiguration from "../CopilotUsageConfiguration";
import {
  ACTIVE,
  ADMIN_SESSION,
  DEPLOYMENT_REGISTRATION,
  fakeCopilotUsageApi,
  NO_REGISTRATION,
  OWN_REGISTRATION,
  overview,
  REDIRECT_URI,
  refusal,
} from "./fakeApi";

vi.mock("../../../../../application/hooks/useFormattedDate", () => ({
  default: () => (date: string) => `on-${String(date).slice(0, 10)}`,
}));

function mount(
  registration: object,
  state: Partial<CopilotUsageOverview> = {},
  routes: Record<string, (body: any) => Response | object> = {},
) {
  const current = overview(state);
  const calls = fakeCopilotUsageApi({
    "GET /settings": () => current,
    "GET /app-registration": () => registration,
    ...routes,
  });
  renderWithProviders(<CopilotUsageConfiguration />, {
    route: "/extensions/copilot-usage/settings",
    preloadedAuth: { session: ADMIN_SESSION },
  });
  return calls;
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

const ok = (data: unknown) => HttpResponse.json({ message: "OK", data });

// What the rest of the page asks for: the sync panel, the extension list, the app and key pickers.
beforeEach(() => {
  server.use(
    http.get("*/api/extensions/copilot-usage/runs/status", () =>
      ok({
        schedule: null,
        running: false,
        queued: false,
        latest_run: null,
        last_finished_run: null,
      }),
    ),
    http.get("*/api/extensions", () => ok([])),
    http.get("*/api/v1/ai-apps", () => ok({ ai_apps: [], total: 0 })),
    http.get("*/api/llm-keys", () => ok([])),
  );
});

describe("App registration section", () => {
  it("shows the form and the redirect URI when source is none", async () => {
    mount(NO_REGISTRATION);
    expect(await screen.findByText("Microsoft app registration")).toBeInTheDocument();
    expect(screen.getByLabelText("Application (client) ID")).toBeInTheDocument();
    expect(screen.getByLabelText("Certificate (PEM)")).toBeInTheDocument();
    expect(screen.getByLabelText("Private key (PEM)")).toHaveValue("");
    expect(screen.getByText("Redirect URI to add to the app:")).toBeInTheDocument();
    expect(screen.getByText(REDIRECT_URI)).toBeInTheDocument();
    expect(button("Save app registration")).toBeDisabled();
  });

  it("saving sends the three values and shows the thumbprint", async () => {
    const calls = mount(NO_REGISTRATION, {}, { "PUT /app-registration": () => OWN_REGISTRATION });
    await screen.findByText("Microsoft app registration");
    type("Application (client) ID", " 99999999-8888-4777-8666-555555555555 ");
    type("Certificate (PEM)", "CERT");
    type("Private key (PEM)", "KEY");
    fireEvent.click(button("Save app registration"));
    expect(await screen.findByText("ab12cd34")).toBeInTheDocument();
    expect(calls.find(({ route }) => route === "PUT /app-registration")?.body).toEqual({
      clientId: "99999999-8888-4777-8666-555555555555",
      certificate: "CERT",
      privateKey: "KEY",
    });
    expect(screen.getByText("on-2027-06-01")).toBeInTheDocument();
    expect(screen.queryByLabelText("Private key (PEM)")).not.toBeInTheDocument();
  });

  it("shows the server's message when the registration is refused", async () => {
    mount(
      NO_REGISTRATION,
      {},
      { "PUT /app-registration": () => refusal(400, "key_mismatch", "The key does not match.") },
    );
    await screen.findByText("Microsoft app registration");
    type("Application (client) ID", "id");
    type("Certificate (PEM)", "CERT");
    type("Private key (PEM)", "KEY");
    fireEvent.click(button("Save app registration"));
    expect(await screen.findByText("The key does not match.")).toBeInTheDocument();
  });

  it("removes the registration after a confirmation", async () => {
    const calls = mount(
      OWN_REGISTRATION,
      {},
      { "DELETE /app-registration": () => NO_REGISTRATION },
    );
    await screen.findByText("Microsoft app registration");
    fireEvent.click(button("Remove"));
    expect(
      screen.getByText(
        "Remove the app registration? Copilot usage can't connect until you add one again.",
      ),
    ).toBeInTheDocument();
    const removes = screen.getAllByRole("button", { name: "Remove" });
    fireEvent.click(removes[removes.length - 1]);
    await waitFor(() =>
      expect(calls.some(({ route }) => route === "DELETE /app-registration")).toBe(true),
    );
    expect(await screen.findByLabelText("Private key (PEM)")).toBeInTheDocument();
  });

  const RENEW_NOTE =
    "While Microsoft 365 is connected you can replace the certificate and key. Disconnect first to change the client ID or remove the app registration.";

  it.each([
    ["active", ACTIVE],
    ["needs_attention", { ...ACTIVE, status: "needs_attention" as const, status_reason: "x" }],
  ])(
    "while %s, Replace renews the certificate and key for the saved client ID",
    async (_, connection) => {
      const calls = mount(
        OWN_REGISTRATION,
        { connection },
        { "PUT /app-registration": () => OWN_REGISTRATION },
      );
      await screen.findByText("Microsoft app registration");
      expect(screen.getByText(RENEW_NOTE)).toBeInTheDocument();
      expect(button("Remove")).toBeDisabled();
      expect(button("Replace")).toBeEnabled();

      fireEvent.click(button("Replace"));
      const clientId = screen.getByLabelText("Application (client) ID");
      expect(clientId).toHaveValue(OWN_REGISTRATION.clientId);
      expect(clientId).toBeDisabled();
      expect(screen.getByLabelText("Certificate (PEM)")).toBeEnabled();
      expect(screen.getByLabelText("Private key (PEM)")).toBeEnabled();
      expect(button("Save app registration")).toBeDisabled();

      type("Certificate (PEM)", "NEW CERT");
      type("Private key (PEM)", "NEW KEY");
      fireEvent.click(button("Save app registration"));
      await waitFor(() =>
        expect(calls.find(({ route }) => route === "PUT /app-registration")?.body).toEqual({
          clientId: OWN_REGISTRATION.clientId,
          certificate: "NEW CERT",
          privateKey: "NEW KEY",
        }),
      );
      expect(await screen.findByRole("button", { name: "Replace" })).toBeInTheDocument();
    },
  );

  it("while connected without a saved registration, the form stays locked", async () => {
    mount(NO_REGISTRATION, { connection: ACTIVE });
    await screen.findByText("Microsoft app registration");
    expect(
      screen.getByText("Disconnect Microsoft 365 before you change the app registration."),
    ).toBeInTheDocument();
    expect(screen.queryByText(RENEW_NOTE)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Application (client) ID")).toBeDisabled();
    expect(screen.getByLabelText("Certificate (PEM)")).toBeDisabled();
    expect(screen.getByLabelText("Private key (PEM)")).toBeDisabled();
    expect(button("Save app registration")).toBeDisabled();
  });

  it("Connect is disabled until a registration exists", async () => {
    mount(NO_REGISTRATION);
    expect(await screen.findByText("Add an app registration first")).toBeInTheDocument();
    expect(button("Connect Microsoft 365")).toBeDisabled();
  });

  it("hidden when the deployment provides the app", async () => {
    mount(DEPLOYMENT_REGISTRATION);
    await screen.findByTestId("copilot-connection-status");
    await waitFor(() => expect(button("Connect Microsoft 365")).toBeInTheDocument());
    expect(screen.queryByText("Microsoft app registration")).not.toBeInTheDocument();
    expect(screen.queryByText("Add an app registration first")).not.toBeInTheDocument();
  });
});
