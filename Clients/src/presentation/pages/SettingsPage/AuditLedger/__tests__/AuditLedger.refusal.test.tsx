/**
 * A refused ledger switch, through the real hook, repository and request
 * interceptor: the server's text reaches the person as it was sent.
 */
import { screen, waitFor, fireEvent } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import { AlertHost } from "../../../../../test/AlertHost";
import { server } from "../../../../../test/mocks/server";

vi.mock("../hooks/useAuditLedger", () => ({
  useAuditLedger: () => ({
    entries: [],
    total: 0,
    isLoading: false,
    filters: { entity_type: "", entry_type: "", searchUser: "" },
    page: 0,
    rowsPerPage: 10,
    verifyResult: null,
  }),
}));

import AuditLedger from "../index";

const TEXT = "Switch off the store of original prompts first";

it("shows the server's text when turning the ledger off is refused", async () => {
  let storeReads = 0;
  server.use(
    http.get("*/api/feature-settings", () =>
      HttpResponse.json({ data: { audit_ledger_enabled: true } }),
    ),
    http.get("*/api/ai-gateway/raw-prompts/status", () => {
      storeReads += 1;
      return HttpResponse.json({ enabled: false });
    }),
    http.patch("*/api/feature-settings", () =>
      HttpResponse.json(
        { message: "Conflict", data: TEXT, code: "raw_prompt_store_on" },
        { status: 409 },
      ),
    ),
  );

  renderWithProviders(
    <>
      <AlertHost />
      <AuditLedger />
    </>,
  );
  const toggle = screen.getByRole("switch", { name: "Audit ledger" });
  await waitFor(() => expect(toggle).toBeEnabled());
  await waitFor(() => expect(storeReads).toBe(1));
  fireEvent.click(toggle);

  expect(await screen.findByText(TEXT)).toBeInTheDocument();
  // The store may have been switched on in the meantime: it is read again.
  await waitFor(() => expect(storeReads).toBe(2));
});
