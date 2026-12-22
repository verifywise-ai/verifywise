import { screen, fireEvent, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw/http";
import {
  runDrawerTests,
  mockGetEntityById,
  mockUpdateEntityById,
} from "../../../../../test/drawerTestFactory";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import { server } from "../../../../../test/mocks/server";
import GenericFrameworkDrawer from "../index";
import * as evidenceAttach from "../../shared/attachPendingEvidence";

const baseProps = {
  open: false,
  onClose: () => {},
  onSaveSuccess: () => {},
  title: "Test Framework Control",
  frameworkId: 2,
  frameworkType: "iso42001",
  entityType: "annex",
  level: "l2" as const,
  entityId: 10,
  projectFrameworkId: 1,
  project_id: 1,
  summary: "Test summary",
  questions: ["Question 1"],
  evidenceExamples: ["Example 1"],
  isOrganizational: false,
  notesAttachedTo: "generic-control",
};

function mockEntityResponses() {
  mockGetEntityById.mockImplementation(({ routeUrl }: { routeUrl: string }) => {
    if (routeUrl.endsWith("/risks")) {
      return Promise.resolve({ data: [] });
    }
    return Promise.resolve({
      data: {
        status: "In progress",
        owner: 1,
        reviewer: 2,
        approver: 3,
        auditor_feedback: "",
        due_date: null,
        risks: [],
      },
    });
  });
  mockUpdateEntityById.mockResolvedValue({ status: 200, data: {} });
}

runDrawerTests({
  name: "GenericFrameworkDrawer",
  Component: GenericFrameworkDrawer,
  props: baseProps,
  titleMatcher: "Test Framework Control",
  tabs: ["details", "evidence", "cross-mappings", "notes"],
  beforeRender: mockEntityResponses,
});

// The factory's repository-level vi.mock doesn't reliably intercept the
// deep entity.repository -> apiServices call chain here (same limitation
// ISO27001ClauseDrawerDialog's tests hit) — assertions that actually await
// fetch/save behavior use MSW `server.use` instead, matching that file's
// convention. mockGetEntityById/mockUpdateEntityById below are still reset
// so the generic runDrawerTests() suite above doesn't leak state between runs.
describe("GenericFrameworkDrawer - framework-specific behavior", () => {
  beforeEach(() => {
    mockGetEntityById.mockReset();
    mockUpdateEntityById.mockReset();
    mockEntityResponses();
  });

  it("does not render the Notes tab when notesAttachedTo is not provided", () => {
    const { notesAttachedTo: _omit, ...propsWithoutNotes } = baseProps;
    renderWithProviders(<GenericFrameworkDrawer {...propsWithoutNotes} open={true} />);

    expect(screen.queryByTestId("tab-notes")).not.toBeInTheDocument();
  });

  it("fetches the impl record and its linked risks when opened", async () => {
    const implSpy = vi.fn();
    const risksSpy = vi.fn();
    server.use(
      http.get("/api/frameworks/2/impl/l2/10", () => {
        implSpy();
        return HttpResponse.json({
          data: { status: "In progress", owner: 1, reviewer: 2, approver: 3, risks: [] },
        });
      }),
      http.get("/api/frameworks/2/impl/l2/10/risks", () => {
        risksSpy();
        return HttpResponse.json({ data: [] });
      }),
    );

    renderWithProviders(<GenericFrameworkDrawer {...baseProps} open={true} />);

    await waitFor(() => {
      expect(implSpy).toHaveBeenCalled();
      expect(risksSpy).toHaveBeenCalled();
    });
  });

  it("does not fetch when there is no entityId", async () => {
    const implSpy = vi.fn();
    server.use(
      http.get("/api/frameworks/2/impl/l2/10", () => {
        implSpy();
        return HttpResponse.json({ data: {} });
      }),
    );

    renderWithProviders(<GenericFrameworkDrawer {...baseProps} entityId={0} open={true} />);

    // Give any (unwanted) effect a tick to fire before asserting it didn't.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(implSpy).not.toHaveBeenCalled();
  });

  it("says so when the record was saved but a picked file was not attached", async () => {
    server.use(
      http.get("/api/frameworks/2/impl/l2/10", () =>
        HttpResponse.json({ data: { status: "In progress", risks: [] } }),
      ),
      http.get("/api/frameworks/2/impl/l2/10/risks", () => HttpResponse.json({ data: [] })),
      http.patch("/api/frameworks/2/impl/l2/10", () => HttpResponse.json({ data: {} })),
    );
    const attach = vi.spyOn(evidenceAttach, "attachPendingEvidence").mockResolvedValue(false);
    const onSaveSuccess = vi.fn();
    renderWithProviders(
      <GenericFrameworkDrawer {...baseProps} open={true} onSaveSuccess={onSaveSuccess} />,
    );
    await waitFor(() => expect(screen.getByText("Save")).not.toBeDisabled());
    fireEvent.click(screen.getByText("Save"));

    await waitFor(() =>
      expect(onSaveSuccess).toHaveBeenCalledWith(true, evidenceAttach.EVIDENCE_ATTACH_FAILED, 10),
    );
    expect(screen.getByTestId("alert-toast")).toHaveAttribute("data-variant", "error");
    attach.mockRestore();
  });

  it("calls onSaveSuccess and shows a success alert after a successful save", async () => {
    server.use(
      http.get("/api/frameworks/2/impl/l2/10", () =>
        HttpResponse.json({ data: { status: "In progress", risks: [] } }),
      ),
      http.get("/api/frameworks/2/impl/l2/10/risks", () => HttpResponse.json({ data: [] })),
      http.patch("/api/frameworks/2/impl/l2/10", () => HttpResponse.json({ data: {} })),
    );
    const onSaveSuccess = vi.fn();
    renderWithProviders(
      <GenericFrameworkDrawer {...baseProps} open={true} onSaveSuccess={onSaveSuccess} />,
    );

    await waitFor(() => expect(screen.getByText("Save")).not.toBeDisabled());
    fireEvent.click(screen.getByText("Save"));

    await waitFor(() => {
      expect(onSaveSuccess).toHaveBeenCalledWith(true, "Saved", 10);
    });
    expect(screen.getByTestId("alert-toast")).toHaveAttribute("data-variant", "success");
  });

  it("shows an error alert and calls onSaveSuccess(false, ...) when the save request fails", async () => {
    server.use(
      http.get("/api/frameworks/2/impl/l2/10", () =>
        HttpResponse.json({ data: { status: "In progress", risks: [] } }),
      ),
      http.get("/api/frameworks/2/impl/l2/10/risks", () => HttpResponse.json({ data: [] })),
      http.patch("/api/frameworks/2/impl/l2/10", () =>
        HttpResponse.json({ message: "Save rejected" }, { status: 500 }),
      ),
    );
    const onSaveSuccess = vi.fn();
    renderWithProviders(
      <GenericFrameworkDrawer {...baseProps} open={true} onSaveSuccess={onSaveSuccess} />,
    );

    await waitFor(() => expect(screen.getByText("Save")).not.toBeDisabled());
    fireEvent.click(screen.getByText("Save"));

    await waitFor(() => {
      expect(onSaveSuccess).toHaveBeenCalledWith(false, "Save rejected");
    });
    expect(screen.getByTestId("alert-toast")).toHaveAttribute("data-variant", "error");
  });

  it("passes the given status options through to the details tab", () => {
    renderWithProviders(
      <GenericFrameworkDrawer
        {...baseProps}
        open={true}
        statusOptions={[{ id: "Custom", name: "Custom status" }]}
      />,
    );

    expect(screen.getByTestId("select-status")).toBeInTheDocument();
    expect(screen.getByText("Custom status")).toBeInTheDocument();
  });

  it("uses implBaseUrl instead of /frameworks/:id/impl for fetch and save", async () => {
    const implSpy = vi.fn();
    const patchSpy = vi.fn();
    const base = "/api/v1/imported-framework-assessments/links/12/impl/l2/10";
    server.use(
      http.get(base, () => {
        implSpy();
        return HttpResponse.json({ data: { status: "Draft", risks: [] } });
      }),
      http.get(`${base}/risks`, () => HttpResponse.json({ data: [] })),
      http.patch(base, () => {
        patchSpy();
        return HttpResponse.json({ data: {} });
      }),
    );
    const onSaveSuccess = vi.fn();
    renderWithProviders(
      <GenericFrameworkDrawer
        {...baseProps}
        open={true}
        implBaseUrl="/v1/imported-framework-assessments/links/12/impl"
        onSaveSuccess={onSaveSuccess}
      />,
    );

    await waitFor(() => expect(screen.getByText("Save")).not.toBeDisabled());
    fireEvent.click(screen.getByText("Save"));

    await waitFor(() => expect(onSaveSuccess).toHaveBeenCalledWith(true, "Saved", 10));
    // Loaded on open and again after the save, both from the imported path.
    expect(implSpy).toHaveBeenCalledTimes(2);
    expect(patchSpy).toHaveBeenCalledTimes(1);
  });

  it("shows the requirement's related requirements in the Cross mappings tab", async () => {
    server.use(
      http.get("/api/frameworks/2/impl/l2/10", () =>
        HttpResponse.json({
          data: {
            status: "In progress",
            risks: [],
            related_requirements: {
              group: "Principle 2.1 – Model identification (C.1)",
              items: [
                {
                  framework: "NIST AI RMF",
                  code: "GOVERN 1.6",
                  title: "Inventory of AI systems",
                  strength: "direct",
                  rationale: "Both require an inventory of models or AI systems.",
                },
                {
                  framework: "ISO 42001",
                  code: "A.7.4",
                  title: "System resources",
                  strength: "partial",
                  rationale: "ISO asks for AI system resources to be documented.",
                },
              ],
            },
          },
        }),
      ),
      http.get("/api/frameworks/2/impl/l2/10/risks", () => HttpResponse.json({ data: [] })),
    );
    renderWithProviders(<GenericFrameworkDrawer {...baseProps} open={true} />);
    fireEvent.click(screen.getByTestId("tab-cross-mappings"));

    await waitFor(() =>
      expect(
        screen.getByText("NIST AI RMF GOVERN 1.6: Inventory of AI systems"),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText("ISO 42001 A.7.4: System resources")).toBeInTheDocument();
    expect(
      screen.getByText("Both require an inventory of models or AI systems."),
    ).toBeInTheDocument();
    expect(screen.getByText("Principle 2.1 – Model identification (C.1)")).toBeInTheDocument();
    expect(screen.getByText("Linked risks")).toBeInTheDocument();
  });

  it("shows no related requirements section when the framework has none", async () => {
    server.use(
      http.get("/api/frameworks/2/impl/l2/10", () =>
        HttpResponse.json({
          data: { status: "In progress", risks: [], related_requirements: null },
        }),
      ),
      http.get("/api/frameworks/2/impl/l2/10/risks", () => HttpResponse.json({ data: [] })),
    );
    renderWithProviders(<GenericFrameworkDrawer {...baseProps} open={true} />);
    fireEvent.click(screen.getByTestId("tab-cross-mappings"));

    await waitFor(() => expect(screen.getByText("Linked risks")).toBeInTheDocument());
    expect(screen.queryByTestId("section-related-requirements")).not.toBeInTheDocument();
  });

  it("loads and sends the adoption level when the framework has levels", async () => {
    let sent: FormDataEntryValue | null | undefined;
    server.use(
      http.get("/api/frameworks/2/impl/l2/10", () =>
        HttpResponse.json({ data: { status: "In progress", adoption_level: 3, risks: [] } }),
      ),
      http.get("/api/frameworks/2/impl/l2/10/risks", () => HttpResponse.json({ data: [] })),
      http.patch("/api/frameworks/2/impl/l2/10", async ({ request }) => {
        sent = (await request.formData()).get("adoption_level");
        return HttpResponse.json({ data: {} });
      }),
    );
    const onSaveSuccess = vi.fn();
    renderWithProviders(
      <GenericFrameworkDrawer
        {...baseProps}
        open={true}
        adoptionLevels={true}
        onSaveSuccess={onSaveSuccess}
      />,
    );

    expect(screen.getByTestId("select-adoption-level")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("3: Managed")).toBeInTheDocument());
    await waitFor(() => expect(screen.getByText("Save")).not.toBeDisabled());
    fireEvent.click(screen.getByText("Save"));

    await waitFor(() => expect(onSaveSuccess).toHaveBeenCalledWith(true, "Saved", 10));
    expect(sent).toBe("3");
  });

  it("neither shows nor sends an adoption level for other frameworks", async () => {
    let hasLevel: boolean | undefined;
    server.use(
      http.get("/api/frameworks/2/impl/l2/10", () =>
        HttpResponse.json({ data: { status: "In progress", risks: [] } }),
      ),
      http.get("/api/frameworks/2/impl/l2/10/risks", () => HttpResponse.json({ data: [] })),
      http.patch("/api/frameworks/2/impl/l2/10", async ({ request }) => {
        hasLevel = (await request.formData()).has("adoption_level");
        return HttpResponse.json({ data: {} });
      }),
    );
    const onSaveSuccess = vi.fn();
    renderWithProviders(
      <GenericFrameworkDrawer {...baseProps} open={true} onSaveSuccess={onSaveSuccess} />,
    );

    expect(screen.queryByTestId("select-adoption-level")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("Save")).not.toBeDisabled());
    fireEvent.click(screen.getByText("Save"));

    await waitFor(() => expect(onSaveSuccess).toHaveBeenCalledWith(true, "Saved", 10));
    expect(hasLevel).toBe(false);
  });
});
