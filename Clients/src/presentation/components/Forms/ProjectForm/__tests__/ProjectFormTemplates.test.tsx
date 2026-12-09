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
        {props.items.map((item: any) => (
          <option key={item._id} value={item._id}>
            {item.name}
          </option>
        ))}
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

import { fireEvent, screen } from "@testing-library/react";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import { ProjectForm } from "../index";
import { FrameworkTypeEnum } from "../constants";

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
    renderCreateForm();
    expect(screen.queryByTestId("use-case-template-select")).toBeNull();
    expect(screen.getByTestId("use-case-template-error")).toHaveTextContent(
      "Templates could not be loaded.",
    );
  });
});
