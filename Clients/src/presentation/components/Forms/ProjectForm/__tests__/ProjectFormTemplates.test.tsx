import { vi } from "vitest";

// Stable references: the form re-runs effects when these change identity.
const usersResult = vi.hoisted(() => ({ users: [{ id: 1, name: "John", surname: "Doe" }] }));
vi.mock("../../../../../application/hooks/useUsers", () => ({
  default: () => usersResult,
}));
const frameworksResult = vi.hoisted(() => ({
  frameworks: [],
  loading: false,
  allFrameworks: [
    { id: 1, name: "EU AI Act", is_organizational: false },
    { id: 2, name: "ISO 42001", is_organizational: true },
    {
      id: 12,
      name: "NYC Local Law 144 - Automated Employment Decision Tools",
      is_organizational: false,
    },
    { id: 23, name: "Colorado Artificial Intelligence Act Framework", is_organizational: false },
  ],
}));
vi.mock("../../../../../application/hooks/useFrameworks", () => ({
  default: () => frameworksResult,
}));
// Stable object per test: the form's defaults effect depends on its identity.
const defaultsResult = vi.hoisted(() => ({
  data: undefined as unknown,
  isError: false,
}));
vi.mock("../../../../../application/hooks/useUseCaseOrgSettings", () => ({
  useUseCaseOrgSettings: () => defaultsResult,
}));
const templatesResult = vi.hoisted(() => ({
  data: undefined as unknown,
  isError: false,
  enabledCalls: [] as boolean[],
}));
vi.mock("../../../../../application/hooks/useUseCaseTemplates", () => ({
  useUseCaseTemplates: ({ enabled }: { enabled: boolean }) => {
    templatesResult.enabledCalls.push(enabled);
    return { data: enabled ? templatesResult.data : undefined, isError: templatesResult.isError };
  },
}));
const orgTemplatesResult = vi.hoisted(() => ({
  data: undefined as unknown,
  isError: false,
  enabledCalls: [] as boolean[],
}));
vi.mock("../../../../../application/hooks/useOrgUseCaseTemplates", () => ({
  useOrgTemplatesForPicker: ({ enabled }: { enabled: boolean }) => {
    orgTemplatesResult.enabledCalls.push(enabled);
    return {
      data: enabled ? orgTemplatesResult.data : undefined,
      isError: enabled && orgTemplatesResult.isError,
    };
  },
}));
const canResult = vi.hoisted(() => ({ isAdmin: true }));
vi.mock("../../../../../application/hooks/useCan", () => ({
  useCan: (key: string) => (key === "organization.admin" ? canResult.isAdmin : true),
}));
vi.mock("../../../CustomFieldsSection", () => ({
  default: () => null,
}));
vi.mock("../../../UseCaseWorkflowSelect", () => ({
  default: () => null,
}));
vi.mock("../../../../../application/tools/extractToken", () => ({
  extractUserToken: vi.fn().mockReturnValue({ id: 1 }),
}));
const projectsCacheResult = vi.hoisted(() => ({
  setProjectsCache: vi.fn(),
  refreshProjects: vi.fn(),
}));
vi.mock("../../../../../application/hooks/useProjectsCache", () => ({
  useProjectsCache: () => projectsCacheResult,
}));
// Native controls stand in for the house inputs so the test reads and sets values.
vi.mock("../../../../components/Inputs/Field", () => ({
  default: (props: any) => (
    <input data-testid={`field-${props.id}`} value={props.value ?? ""} onChange={props.onChange} />
  ),
}));
vi.mock("../../../../components/Inputs/Select", () => ({
  default: (props: any) => (
    <label>
      {props.label}
      <select
        data-testid={props.dataTestId ?? `select-${props.id}`}
        value={props.value ?? ""}
        onChange={(event) => props.onChange({ target: { value: event.target.value } })}
      >
        <option value="" />
        {props.items.map((item: any, index: number) => {
          const group = props.dividers?.find((d: any) => d.index === index)?.label;
          return [
            group && (
              <option key={`group-${index}`} disabled>
                {group}
              </option>
            ),
            <option key={item._id} value={item._id}>
              {item.name}
            </option>,
          ];
        })}
      </select>
    </label>
  ),
}));
vi.mock("../../../../components/Inputs/Autocomplete", () => ({
  default: (props: any) => (
    <div data-testid={`auto-${props.id}`}>
      {(props.value ?? []).map((item: any) => item.name).join("|")}
    </div>
  ),
}));
vi.mock("../../../Inputs/HighRiskRolesField", () => ({
  default: (props: any) => (
    <div>
      <div data-testid="high-risk-roles">{props.value.join(",")}</div>
      <button type="button" onClick={() => props.onChange(["Provider"])}>
        Pick Provider
      </button>
    </div>
  ),
}));
vi.mock("../../../../components/Inputs/Datepicker", () => ({
  default: () => <div data-testid="datepicker" />,
}));
vi.mock("../../../../components/Inputs/Checkbox", () => ({
  default: () => <div data-testid="checkbox" />,
}));
vi.mock("../../../../components/button/customizable-button", () => ({
  CustomizableButton: ({ children }: any) => <button>{children}</button>,
}));
vi.mock("../../../../components/Toast", () => ({
  default: () => null,
}));
vi.mock("../../../../../application/repository/project.repository", () => ({
  createProject: vi.fn().mockResolvedValue({}),
  updateProject: vi.fn().mockResolvedValue({}),
}));

import { act, fireEvent, screen } from "@testing-library/react";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import { ProjectForm } from "../index";
import { FrameworkTypeEnum } from "../constants";
import { createProject } from "../../../../../application/repository/project.repository";
import { text } from "../../../../themes/palette";

const RESUME = {
  id: "resume-screening",
  name: "Resume screening",
  description:
    "An AI system that reads job applications and resumes, then ranks or filters candidates for a role.",
  goal: "Shortlist qualified candidates faster while recruiters keep the hiring decision.",
  target_industry: "Human resources",
  ai_risk_classification: "High risk",
  risk_classification_reason:
    "Annex III, point 4(a): AI systems used to recruit or select people, including filtering job applications and evaluating candidates.",
  high_risk_roles: ["Deployer"],
  frameworks: [
    { id: 1, name: "EU AI Act" },
    { id: 12, name: "NYC Local Law 144 - Automated Employment Decision Tools" },
    { id: 23, name: "Colorado Artificial Intelligence Act Framework" },
  ],
  likely_risks: [
    { source: "ibm", id: 26, title: "Embedded dataset bias" },
    { source: "ibm", id: 4, title: "Discriminatory actions" },
  ],
};

const CHATBOT = {
  id: "customer-support-chatbot",
  name: "Customer support chatbot",
  description: "A chatbot that answers customer questions.",
  goal: "Answer common customer questions quickly.",
  target_industry: "Customer service",
  ai_risk_classification: "Limited risk",
  risk_classification_reason:
    "Article 50(1): the provider must make sure people are told they are talking to an AI system, unless it is obvious.",
  high_risk_roles: [],
  frameworks: [{ id: 1, name: "EU AI Act" }],
  likely_risks: [{ source: "ibm", id: 69, title: "Lack of user disclosure" }],
};

const REFUND_AGENT = {
  id: 7,
  name: "Refund agent",
  description: "An agent that approves or refuses customer refunds.",
  goal: "Settle refunds within a day.",
  target_industry: "Retail",
  ai_risk_classification: "High risk",
  high_risk_roles: ["Provider"],
  frameworks: [{ id: 1, name: "EU AI Act" }],
  risks: [
    { id: 31, risk_name: "Refund granted in error", sort_order: 0 },
    { id: 32, risk_name: "Refund fraud", sort_order: 1 },
  ],
  used_by_count: 0,
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: "2026-12-01T00:00:00.000Z",
};

const PLAIN = {
  id: 8,
  name: "Plain template",
  description: null,
  goal: null,
  target_industry: null,
  ai_risk_classification: null,
  high_risk_roles: [],
  frameworks: [],
  risks: [],
  used_by_count: 0,
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: "2026-12-01T00:00:00.000Z",
};

const renderCreateForm = () =>
  renderWithProviders(
    <ProjectForm onClose={vi.fn()} defaultFrameworkType={FrameworkTypeEnum.ProjectBased} />,
  );

const picker = () => screen.getByTestId("use-case-template-select") as HTMLSelectElement;
const choose = (id: string) => fireEvent.change(picker(), { target: { value: id } });
const fieldValue = (id: string) => (screen.getByTestId(`field-${id}`) as HTMLInputElement).value;
const classification = () =>
  (screen.getByTestId("select-risk-classification-input") as HTMLSelectElement).value;
const frameworks = () =>
  screen.getByTestId("auto-monitored-regulations-and-standards-input").textContent;

describe("ProjectForm use case templates", () => {
  beforeEach(() => {
    templatesResult.data = [RESUME, CHATBOT];
    templatesResult.isError = false;
    templatesResult.enabledCalls = [];
    defaultsResult.data = {
      organization_id: 1,
      default_geography: null,
      default_framework_ids: [],
    };
    defaultsResult.isError = false;
    orgTemplatesResult.data = [];
    orgTemplatesResult.isError = false;
    orgTemplatesResult.enabledCalls = [];
    canResult.isAdmin = true;
  });

  it("starts from a blank use case", () => {
    renderCreateForm();
    expect(screen.getByText("Start from a template")).toBeInTheDocument();
    expect(picker().value).toBe("blank");
    expect(screen.getByRole("option", { name: "Blank use case" })).toBeInTheDocument();
    expect(
      screen.getByText(
        "A template fills in the description, goal, industry, risk classification, high-risk role and frameworks. You can change any of them before saving.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("use-case-template-preview")).toBeNull();
  });

  it("fills the template fields and leaves the title alone", () => {
    renderCreateForm();
    fireEvent.change(screen.getByTestId("field-project-title-input"), {
      target: { value: "My screening tool" },
    });
    choose("resume-screening");

    expect(fieldValue("description-input")).toBe(RESUME.description);
    expect(fieldValue("goal-input")).toBe(RESUME.goal);
    expect(fieldValue("target-industry-input")).toBe("Human resources");
    expect(classification()).toBe("2"); // High risk
    expect(screen.getByTestId("high-risk-roles")).toHaveTextContent("Deployer");
    expect(frameworks()).toBe(
      "EU AI Act|NYC Local Law 144 - Automated Employment Decision Tools|Colorado Artificial Intelligence Act Framework",
    );
    expect(fieldValue("project-title-input")).toBe("My screening tool");
  });

  it("previews the suggestion for the chosen template", () => {
    renderCreateForm();
    choose("resume-screening");
    const preview = screen.getByTestId("use-case-template-preview");
    expect(preview).toHaveTextContent("Suggested risk classification: High risk");
    expect(preview).toHaveTextContent(`Why: ${RESUME.risk_classification_reason}`);
    expect(preview).toHaveTextContent(
      "Recommended frameworks: EU AI Act, NYC Local Law 144 - Automated Employment Decision Tools, Colorado Artificial Intelligence Act Framework",
    );
    expect(preview).toHaveTextContent(
      "Likely risks: Embedded dataset bias, Discriminatory actions",
    );
    expect(preview).toHaveTextContent(
      "The risk classification is a starting point. Confirm it with Calculate your AI risk classification on the use case's Settings tab.",
    );
  });

  it("overwrites the template fields when another template is chosen", () => {
    renderCreateForm();
    choose("resume-screening");
    choose("customer-support-chatbot");
    expect(fieldValue("description-input")).toBe(CHATBOT.description);
    expect(classification()).toBe("3"); // Limited risk
    expect(screen.getByTestId("high-risk-roles")).toHaveTextContent("");
    expect(frameworks()).toBe("EU AI Act");
  });

  it("clears what the template filled on Blank use case, but keeps the user's changes", () => {
    renderCreateForm();
    choose("resume-screening");
    fireEvent.change(screen.getByTestId("field-description-input"), {
      target: { value: "Our own description" },
    });
    choose("blank");

    expect(fieldValue("description-input")).toBe("Our own description");
    expect(fieldValue("goal-input")).toBe("");
    expect(fieldValue("target-industry-input")).toBe("");
    expect(frameworks()).toBe("");
    // EU AI Act is gone, so its risk fields are hidden again.
    expect(screen.queryByTestId("select-risk-classification-input")).toBeNull();
    expect(screen.queryByTestId("use-case-template-preview")).toBeNull();
  });

  describe("high-risk role note", () => {
    const ROLE_NEEDED = "Choose a high-risk role below: EU AI Act needs one before you can save.";

    it("asks for a role when the template adds EU AI Act without suggesting one", () => {
      renderCreateForm();
      choose("customer-support-chatbot");
      expect(screen.getByTestId("use-case-template-preview")).toHaveTextContent(ROLE_NEEDED);
      fireEvent.click(screen.getByRole("button", { name: "Pick Provider" }));
      expect(screen.queryByTestId("use-case-template-role-needed")).toBeNull();
    });

    it("says nothing when the template suggests a role", () => {
      renderCreateForm();
      choose("resume-screening");
      expect(screen.getByTestId("high-risk-roles")).toHaveTextContent("Deployer");
      expect(screen.queryByTestId("use-case-template-role-needed")).toBeNull();
    });

    it("asks again after switching to a template with no role", () => {
      renderCreateForm();
      choose("resume-screening");
      choose("customer-support-chatbot");
      expect(screen.getByTestId("use-case-template-role-needed")).toHaveTextContent(ROLE_NEEDED);
    });

    it("asks for a role when an organization template adds EU AI Act without one", () => {
      orgTemplatesResult.data = [{ ...REFUND_AGENT, high_risk_roles: [] }];
      renderCreateForm();
      choose("org:7");
      expect(screen.getByTestId("use-case-template-preview")).toHaveTextContent(ROLE_NEEDED);
    });

    it("says nothing when the user already chose a role", () => {
      defaultsResult.data = {
        organization_id: 1,
        default_geography: null,
        default_framework_ids: [1],
      };
      renderCreateForm();
      fireEvent.click(screen.getByRole("button", { name: "Pick Provider" }));
      choose("customer-support-chatbot");
      expect(screen.queryByTestId("use-case-template-role-needed")).toBeNull();
    });
  });

  it("keeps the user's high-risk roles when the template suggests none", () => {
    defaultsResult.data = {
      organization_id: 1,
      default_geography: null,
      default_framework_ids: [1],
    };
    renderCreateForm();
    fireEvent.click(screen.getByRole("button", { name: "Pick Provider" }));
    choose("customer-support-chatbot");
    expect(screen.getByTestId("high-risk-roles")).toHaveTextContent("Provider");
    choose("blank");
    expect(screen.getByTestId("high-risk-roles")).toHaveTextContent("Provider");
  });

  it("adds the template's frameworks to the organization defaults and Blank restores them", () => {
    defaultsResult.data = {
      organization_id: 1,
      default_geography: null,
      default_framework_ids: [23],
    };
    renderCreateForm();
    expect(frameworks()).toBe("Colorado Artificial Intelligence Act Framework");
    choose("resume-screening");
    expect(frameworks()).toBe(
      "Colorado Artificial Intelligence Act Framework|EU AI Act|NYC Local Law 144 - Automated Employment Decision Tools",
    );
    choose("customer-support-chatbot");
    expect(frameworks()).toBe("Colorado Artificial Intelligence Act Framework|EU AI Act");
    choose("blank");
    expect(frameworks()).toBe("Colorado Artificial Intelligence Act Framework");
  });

  it("waits for the organization defaults before offering templates", () => {
    defaultsResult.data = undefined;
    const { rerender } = renderCreateForm();
    expect(screen.queryByTestId("use-case-template-select")).toBeNull();
    defaultsResult.isError = true;
    rerender(
      <ProjectForm onClose={vi.fn()} defaultFrameworkType={FrameworkTypeEnum.ProjectBased} />,
    );
    expect(screen.getByTestId("use-case-template-select")).toBeInTheDocument();
  });

  it("keeps a field the user changed when switching to another template", () => {
    renderCreateForm();
    choose("resume-screening");
    fireEvent.change(screen.getByTestId("field-goal-input"), { target: { value: "Our goal" } });
    choose("customer-support-chatbot");
    expect(fieldValue("goal-input")).toBe("Our goal");
    expect(fieldValue("description-input")).toBe(CHATBOT.description);
    choose("blank");
    expect(fieldValue("goal-input")).toBe("Our goal");
    expect(fieldValue("description-input")).toBe("");
  });

  it("ignores an unknown template id", () => {
    renderCreateForm();
    choose("resume-screening");
    choose("no-such-template");
    expect(fieldValue("description-input")).toBe(RESUME.description);
  });

  it("does not offer templates when editing a use case", () => {
    renderWithProviders(
      <ProjectForm
        onClose={vi.fn()}
        projectToEdit={{
          id: 7,
          project_title: "Hiring tool",
          owner: 1,
          start_date: "2026-01-01T00:00:00.000Z",
          goal: "Screen candidates",
          geography: 1,
          status: "In progress",
          is_organizational: false,
          members: [],
          monitored_regulations_and_standards: [],
        }}
      />,
    );
    expect(screen.queryByTestId("use-case-template-select")).toBeNull();
    expect(screen.queryByText("Start from a template")).toBeNull();
    expect(templatesResult.enabledCalls.every((enabled) => !enabled)).toBe(true);
  });

  it("says so when the templates cannot be loaded", () => {
    templatesResult.data = undefined;
    templatesResult.isError = true;
    orgTemplatesResult.data = undefined;
    orgTemplatesResult.isError = true;
    renderCreateForm();
    expect(screen.queryByTestId("use-case-template-select")).toBeNull();
    expect(screen.getByTestId("use-case-template-error")).toHaveTextContent(
      "Templates could not be loaded.",
    );
  });

  describe("organization templates", () => {
    const optionTexts = () =>
      Array.from(picker().options)
        .map((option) => option.textContent)
        .filter(Boolean);

    it('lists the organization\'s templates before the built-ins under "Your templates" and "Built-in"', () => {
      orgTemplatesResult.data = [REFUND_AGENT, PLAIN];
      renderCreateForm();
      expect(optionTexts()).toEqual([
        "Blank use case",
        "Your templates",
        "Refund agent",
        "Plain template",
        "Built-in",
        "Resume screening",
        "Customer support chatbot",
      ]);
      expect(screen.getByRole("option", { name: "Refund agent" })).toHaveValue("org:7");
    });

    it('choosing an organization template fills the fields and shows "Risks added to the risk register" with its risk names', () => {
      orgTemplatesResult.data = [REFUND_AGENT];
      renderCreateForm();
      choose("org:7");

      expect(fieldValue("description-input")).toBe(REFUND_AGENT.description);
      expect(fieldValue("goal-input")).toBe(REFUND_AGENT.goal);
      expect(fieldValue("target-industry-input")).toBe("Retail");
      expect(classification()).toBe("2"); // High risk
      expect(screen.getByTestId("high-risk-roles")).toHaveTextContent("Provider");
      expect(frameworks()).toBe("EU AI Act");

      const preview = screen.getByTestId("use-case-template-preview");
      expect(preview).toHaveTextContent("Suggested risk classification: High risk");
      expect(preview).toHaveTextContent("Recommended frameworks: EU AI Act");
      expect(preview).toHaveTextContent(
        "Risks added to the risk register: Refund granted in error, Refund fraud",
      );
      expect(preview).not.toHaveTextContent("Why:");
      expect(preview).not.toHaveTextContent("Likely risks");
    });

    it("a template with no risks says no risks will be added", () => {
      orgTemplatesResult.data = [PLAIN];
      renderCreateForm();
      fireEvent.change(screen.getByTestId("field-description-input"), {
        target: { value: "Our own description" },
      });
      choose("org:8");
      const preview = screen.getByTestId("use-case-template-preview");
      expect(preview).toHaveTextContent("No risks will be added");
      expect(preview).not.toHaveTextContent("Risks added to the risk register");
      expect(preview).not.toHaveTextContent("Suggested risk classification");
      // A field the template leaves empty is not written.
      expect(fieldValue("description-input")).toBe("Our own description");
    });

    it("the picker shows when only organization templates exist", () => {
      templatesResult.data = [];
      orgTemplatesResult.data = [REFUND_AGENT];
      renderCreateForm();
      expect(optionTexts()).toEqual(["Blank use case", "Refund agent"]);
    });

    it("an Editor whose org template request fails still gets the built-ins", () => {
      orgTemplatesResult.data = undefined;
      orgTemplatesResult.isError = true;
      renderCreateForm();
      expect(optionTexts()).toEqual([
        "Blank use case",
        "Resume screening",
        "Customer support chatbot",
      ]);
      expect(screen.queryByTestId("use-case-template-error")).toBeNull();
    });

    it('shows no "Built-in" label when the organization has no templates', () => {
      renderCreateForm();
      expect(optionTexts()).toEqual([
        "Blank use case",
        "Resume screening",
        "Customer support chatbot",
      ]);
    });

    it("waits for the organization's templates before offering the picker", () => {
      orgTemplatesResult.data = undefined;
      renderCreateForm();
      expect(screen.queryByTestId("use-case-template-select")).toBeNull();
    });

    it("creating sends use_case_template_id for an organization template and not for a built-in", async () => {
      orgTemplatesResult.data = [REFUND_AGENT];
      vi.mocked(createProject).mockClear();
      const submitRef = { current: undefined } as React.MutableRefObject<(() => void) | undefined>;
      renderWithProviders(
        <ProjectForm
          onClose={vi.fn()}
          defaultFrameworkType={FrameworkTypeEnum.ProjectBased}
          useStandardModal
          onSubmitRef={submitRef}
        />,
      );
      fireEvent.change(screen.getByTestId("field-project-title-input"), {
        target: { value: "Refund agent v3" },
      });
      fireEvent.change(screen.getByTestId("select-owner-input"), { target: { value: "1" } });
      const submit = async () => {
        await act(async () => {
          await (submitRef.current?.() as unknown as Promise<void>);
        });
      };

      choose("org:7");
      await submit();
      expect(vi.mocked(createProject)).toHaveBeenCalledTimes(1);
      expect((vi.mocked(createProject).mock.calls[0][0] as any).body.use_case_template_id).toBe(7);

      choose("resume-screening");
      await submit();
      expect(vi.mocked(createProject)).toHaveBeenCalledTimes(2);
      expect((vi.mocked(createProject).mock.calls[1][0] as any).body).not.toHaveProperty(
        "use_case_template_id",
      );
    });

    it("does not request the organization's templates when editing", () => {
      renderWithProviders(
        <ProjectForm
          onClose={vi.fn()}
          projectToEdit={{
            id: 7,
            project_title: "Hiring tool",
            owner: 1,
            start_date: "2026-01-01T00:00:00.000Z",
            goal: "Screen candidates",
            geography: 1,
            status: "In progress",
            is_organizational: false,
            members: [],
            monitored_regulations_and_standards: [],
          }}
        />,
      );
      expect(orgTemplatesResult.enabledCalls.every((enabled) => !enabled)).toBe(true);
    });
  });

  describe("template hint", () => {
    const hint = () => screen.getByTestId("use-case-template-hint");

    it("points an Admin to Settings with a link that opens in a new tab", () => {
      orgTemplatesResult.data = [REFUND_AGENT];
      renderCreateForm();
      expect(hint()).toHaveTextContent(
        "Save your own standards as templates in Settings → Use case templates.",
      );
      const link = screen.getByRole("link", { name: "Use case templates" });
      expect(hint()).toContainElement(link);
      expect(link).toHaveAttribute("href", "/settings/use-case-templates");
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
      expect(hint()).toHaveStyle({ color: text.tertiary });
    });

    it("tells anyone else their Admin can add templates, without a link", () => {
      canResult.isAdmin = false;
      orgTemplatesResult.data = [REFUND_AGENT];
      renderCreateForm();
      expect(hint()).toHaveTextContent(
        "Your Admin can add your organization's templates in Settings.",
      );
      expect(screen.queryByRole("link", { name: "Use case templates" })).toBeNull();
    });

    it("stands out a little more when the organization has no templates", () => {
      orgTemplatesResult.data = [];
      renderCreateForm();
      expect(hint()).toHaveTextContent(
        "Save your own standards as templates in Settings → Use case templates.",
      );
      expect(hint()).toHaveStyle({ color: text.secondary, fontSize: "13px" });
    });

    it("is still shown when the templates could not be loaded", () => {
      templatesResult.data = undefined;
      templatesResult.isError = true;
      orgTemplatesResult.data = undefined;
      orgTemplatesResult.isError = true;
      renderCreateForm();
      expect(screen.getByTestId("use-case-template-error")).toBeInTheDocument();
      expect(hint()).toHaveTextContent(
        "Save your own standards as templates in Settings → Use case templates.",
      );
    });
  });
});
