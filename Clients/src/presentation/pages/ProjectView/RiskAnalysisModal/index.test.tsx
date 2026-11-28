import { screen, fireEvent, waitFor } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import CustomException from "../../../../infrastructure/exceptions/customException";
import { dynamicKeys } from "../../../../infrastructure/storage";
import { fakeAuthToken } from "../../../../test/mocks/crossOrgGuard";
import { server } from "../../../../test/mocks/server";
import { http, HttpResponse } from "msw";

const { Q, repo } = vi.hoisted(() => {
  const Q = {
    version: 2,
    questions: [
      {
        id: "scope",
        text: "Scope?",
        articleRef: "Article 2(6) and 2(8)",
        inputType: "single_select",
        options: [
          { value: "research_only", label: "Research" },
          { value: "in_scope", label: "In scope" },
        ],
      },
    ],
  };
  return {
    Q,
    repo: {
      getEuAiActQuestionnaire: vi.fn(),
      getLatestUseCaseClassification: vi.fn(),
      scoreEuAiActAnswers: vi.fn(),
      saveUseCaseClassification: vi.fn(),
    },
  };
});
vi.mock("../../../../application/repository/euAiActClassification.repository", () => repo);

import RiskAnalysisModal from "./index";

const noop = () => {};

const renderModal = (overrides: Partial<React.ComponentProps<typeof RiskAnalysisModal>> = {}) =>
  renderWithProviders(
    <RiskAnalysisModal
      isOpen={true}
      setIsOpen={noop}
      projectId="12"
      setAlert={vi.fn()}
      updateClassification={vi.fn()}
      {...overrides}
    />,
  );

describe("RiskAnalysisModal", () => {
  beforeEach(() => {
    localStorage.clear(); // the draft key would otherwise leak between tests
    vi.clearAllMocks();
    repo.getEuAiActQuestionnaire.mockResolvedValue(Q);
    repo.getLatestUseCaseClassification.mockResolvedValue(null);
    repo.scoreEuAiActAnswers.mockResolvedValue({
      questionnaireVersion: 2,
      level: "Out of scope",
      role: null,
      reasons: [{ article: "Article 2(6) and 2(8)", text: "Outside scope." }],
      obligations: [],
    });
    repo.saveUseCaseClassification.mockResolvedValue({
      run: { id: 1 },
      result: { level: "Out of scope", role: null },
    });
  });

  it("loads the questionnaire and pre-fills the latest run's answers", async () => {
    repo.getLatestUseCaseClassification.mockResolvedValue({ answers: { scope: "research_only" } });
    renderModal();
    const option = await screen.findByLabelText("Research");
    await waitFor(() => expect(option).toBeChecked());
  });

  it("shows the server result with reasons after View results", async () => {
    renderModal();
    fireEvent.click(await screen.findByLabelText("Research"));
    fireEvent.click(screen.getByRole("button", { name: /view results/i }));
    expect(await screen.findByText("Outside the EU AI Act")).toBeInTheDocument();
    expect(screen.getByText("Article 2(6) and 2(8)")).toBeInTheDocument();
    expect(repo.scoreEuAiActAnswers).toHaveBeenCalledWith({ scope: "research_only" });
  });

  it("saves through the classification endpoint and reports the new level", async () => {
    const updateClassification = vi.fn();
    renderModal({ updateClassification });
    fireEvent.click(await screen.findByLabelText("Research"));
    fireEvent.click(screen.getByRole("button", { name: /view results/i }));
    fireEvent.click(await screen.findByRole("button", { name: /save results/i }));
    await waitFor(() =>
      expect(repo.saveUseCaseClassification).toHaveBeenCalledWith(12, { scope: "research_only" }),
    );
    await waitFor(() =>
      expect(updateClassification).toHaveBeenCalledWith(
        expect.objectContaining({ level: "Out of scope", role: null }),
      ),
    );
  });

  it("disables Start new assessment while saving", async () => {
    repo.saveUseCaseClassification.mockReturnValue(new Promise(() => {}));
    renderModal();
    fireEvent.click(await screen.findByLabelText("Research"));
    fireEvent.click(screen.getByRole("button", { name: /view results/i }));
    fireEvent.click(await screen.findByRole("button", { name: /save results/i }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /start new assessment/i })).toBeDisabled(),
    );
  });

  const saveAndGetAlert = async () => {
    const setAlert = vi.fn();
    const updateClassification = vi.fn();
    renderModal({ setAlert, updateClassification });
    fireEvent.click(await screen.findByLabelText("Research"));
    fireEvent.click(screen.getByRole("button", { name: /view results/i }));
    fireEvent.click(await screen.findByRole("button", { name: /save results/i }));
    await waitFor(() =>
      expect(setAlert).toHaveBeenCalledWith(expect.objectContaining({ variant: "error" })),
    );
    expect(updateClassification).not.toHaveBeenCalled();
    return setAlert.mock.calls[0][0];
  };

  it("shows the server's message when the save is rejected with a 4xx", async () => {
    const message =
      "The EU AI Act risk classification requires the EU AI Act framework on this use case";
    repo.saveUseCaseClassification.mockRejectedValue(
      new CustomException(message, 400, {
        message: "Bad Request",
        data: { message, code: "AI_RISK_WITHOUT_EU_AI_ACT" },
      }),
    );
    expect((await saveAndGetAlert()).body).toBe(message);
  });

  // A 404 envelope with an empty `data` object leaves only the status phrase as
  // the exception's message.
  it.each([
    ["Not Found", 404, { message: "Not Found", data: {} }],
    ["Bad Request", 400, { message: "Bad Request", data: {} }],
    ["Payload Too Large", 413, { message: "Payload Too Large" }],
    ["Request failed with status code 404", 404, undefined],
    ["", 400, { data: "" }],
  ])("shows a generic message when a 4xx carries only %j", async (message, status, body) => {
    repo.saveUseCaseClassification.mockRejectedValue(new CustomException(message, status, body));
    expect((await saveAndGetAlert()).body).toBe("Could not save the classification. Try again.");
  });

  it("shows a generic message when the save fails with a 5xx", async () => {
    repo.saveUseCaseClassification.mockRejectedValue(
      new CustomException("Internal Server Error", 500, { data: "boom" }),
    );
    expect((await saveAndGetAlert()).body).toBe("Could not save the classification. Try again.");
  });

  it("shows a generic message when the save fails without a response", async () => {
    repo.saveUseCaseClassification.mockRejectedValue(new Error("Network Error"));
    expect((await saveAndGetAlert()).body).toBe("Could not save the classification. Try again.");
  });

  it("shows the questionnaire again when reopened after viewing results", async () => {
    const props = {
      setIsOpen: noop,
      projectId: "12",
      setAlert: vi.fn(),
      updateClassification: vi.fn(),
    };
    const { rerender } = renderWithProviders(<RiskAnalysisModal isOpen={true} {...props} />);
    fireEvent.click(await screen.findByLabelText("Research"));
    fireEvent.click(screen.getByRole("button", { name: /view results/i }));
    expect(await screen.findByText("Outside the EU AI Act")).toBeInTheDocument();
    rerender(<RiskAnalysisModal isOpen={false} {...props} />);
    rerender(<RiskAnalysisModal isOpen={true} {...props} />);
    expect(await screen.findByLabelText("Research")).toBeInTheDocument();
    expect(screen.queryByText("Outside the EU AI Act")).not.toBeInTheDocument();
  });

  it("loads the questionnaire once and reuses it when reopened", async () => {
    const props = {
      setIsOpen: noop,
      projectId: "12",
      setAlert: vi.fn(),
      updateClassification: vi.fn(),
    };
    const { rerender } = renderWithProviders(<RiskAnalysisModal isOpen={true} {...props} />);
    await screen.findByLabelText("Research");
    rerender(<RiskAnalysisModal isOpen={false} {...props} />);
    rerender(<RiskAnalysisModal isOpen={true} {...props} />);
    await screen.findByLabelText("Research");
    await waitFor(() => expect(repo.getLatestUseCaseClassification).toHaveBeenCalledTimes(2));
    expect(repo.getEuAiActQuestionnaire).toHaveBeenCalledTimes(1);
  });

  it("shows an error when the questionnaire fails to load", async () => {
    repo.getEuAiActQuestionnaire.mockRejectedValue(new Error("boom"));
    renderModal();
    expect(
      await screen.findByText("Could not load the questionnaire. Try again later."),
    ).toBeInTheDocument();
  });

  describe("draft answers", () => {
    const USER_A = 1;
    const USER_B = 2;
    const draftOf = (userId: number) => dynamicKeys.riskAnalysisDraft(userId, "12");

    beforeEach(() => {
      // A signed-in render loads the organization's extensions.
      server.use(http.get("*/extensions", () => HttpResponse.json({ data: [] })));
    });

    const renderAs = (userId: number) =>
      renderWithProviders(
        <RiskAnalysisModal
          isOpen={true}
          setIsOpen={noop}
          projectId="12"
          setAlert={vi.fn()}
          updateClassification={vi.fn()}
        />,
        { preloadedAuth: { authToken: fakeAuthToken(1, userId) } },
      );

    it("restores a draft for the user who wrote it", async () => {
      localStorage.setItem(draftOf(USER_A), JSON.stringify({ scope: "research_only" }));
      renderAs(USER_A);
      const option = await screen.findByLabelText("Research");
      await waitFor(() => expect(option).toBeChecked());
    });

    it("never shows one user's draft to another user on the same browser", async () => {
      localStorage.setItem(draftOf(USER_A), JSON.stringify({ scope: "research_only" }));
      renderAs(USER_B);
      const option = await screen.findByLabelText("Research");
      await waitFor(() => expect(repo.getLatestUseCaseClassification).toHaveBeenCalled());
      expect(option).not.toBeChecked();
      // User A's draft is still there for user A.
      expect(localStorage.getItem(draftOf(USER_A))).toBe(
        JSON.stringify({ scope: "research_only" }),
      );
    });

    it("drops a draft saved before drafts were kept per user, since its author is unknown", async () => {
      localStorage.setItem("riskAnalysis_v2_12", JSON.stringify({ scope: "research_only" }));
      renderAs(USER_B);
      const option = await screen.findByLabelText("Research");
      await waitFor(() => expect(localStorage.getItem("riskAnalysis_v2_12")).toBeNull());
      expect(option).not.toBeChecked();
    });

    it("saves the draft under the author's key and removes it once the result is saved", async () => {
      renderAs(USER_A);
      fireEvent.click(await screen.findByLabelText("Research"));
      expect(localStorage.getItem(draftOf(USER_A))).toBe(
        JSON.stringify({ scope: "research_only" }),
      );
      expect(localStorage.getItem("riskAnalysis_v2_12")).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: /view results/i }));
      fireEvent.click(await screen.findByRole("button", { name: /save results/i }));
      await waitFor(() => expect(localStorage.getItem(draftOf(USER_A))).toBeNull());
    });

    it("keeps no draft without a signed-in user", async () => {
      renderModal();
      fireEvent.click(await screen.findByLabelText("Research"));
      expect(Object.keys(localStorage).some((key) => key.includes("risk_analysis_draft"))).toBe(
        false,
      );
    });
  });
});
