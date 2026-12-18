import { UniqueConstraintError } from "sequelize";

const mockUtils = {
  countAssessmentsForTemplateQuery: jest.fn(),
  createTemplateQuery: jest.fn(),
  deleteUnusedTemplateQuery: jest.fn(),
  findUsedTemplateNamesQuery: jest.fn(),
  getTemplateByIdQuery: jest.fn(),
  insertSystemTemplateQuery: jest.fn(),
  listTemplatesQuery: jest.fn(),
  setTemplateArchivedQuery: jest.fn(),
  systemTemplateExistsQuery: jest.fn(),
  updateTemplateQuery: jest.fn(),
};
jest.mock("../../../utils/vendorAssessments/template.utils", () => mockUtils);

import {
  ConflictException,
  NotFoundException,
  ValidationException,
} from "../../../domain.layer/exceptions/custom.exception";
import {
  TemplateSchemaError,
  createTemplate,
  deleteTemplate,
  duplicateTemplate,
  listTemplates,
  setTemplateArchived,
  updateTemplate,
} from "../template.service";

const ORG = 7;
const USER = 3;
const row = (overrides: Record<string, unknown> = {}) => ({
  id: 11,
  organization_id: ORG,
  name: "Security review",
  description: null,
  schema: { version: "1", sections: [], fields: [] },
  is_system: false,
  archived_at: null,
  created_by: USER,
  created_at: new Date(),
  updated_at: new Date(),
  ...overrides,
});

beforeEach(() => jest.resetAllMocks());

describe("listTemplates", () => {
  it("copies the system template only when the organization has none", async () => {
    mockUtils.systemTemplateExistsQuery.mockResolvedValueOnce(false);
    mockUtils.listTemplatesQuery.mockResolvedValue([]);
    await listTemplates(ORG, false);
    expect(mockUtils.insertSystemTemplateQuery).toHaveBeenCalledTimes(1);
    const [orgId, name, , schema] = mockUtils.insertSystemTemplateQuery.mock.calls[0];
    expect(orgId).toBe(ORG);
    expect(name).toBe("AI vendor due diligence");
    expect(schema.fields).toHaveLength(23);

    mockUtils.systemTemplateExistsQuery.mockResolvedValueOnce(true);
    await listTemplates(ORG, true);
    expect(mockUtils.insertSystemTemplateQuery).toHaveBeenCalledTimes(1);
    expect(mockUtils.listTemplatesQuery).toHaveBeenLastCalledWith(ORG, true);
  });
});

describe("createTemplate", () => {
  it("trims the name and stores the normalized schema", async () => {
    mockUtils.createTemplateQuery.mockResolvedValue(row());
    await createTemplate(ORG, USER, { name: "  Security review ", description: " " });
    expect(mockUtils.createTemplateQuery).toHaveBeenCalledWith(ORG, {
      name: "Security review",
      description: null,
      schema: { version: "1", sections: [], fields: [] },
      createdBy: USER,
    });
  });

  it("refuses a missing or long name and a bad schema before any write", async () => {
    await expect(createTemplate(ORG, USER, {})).rejects.toBeInstanceOf(ValidationException);
    await expect(createTemplate(ORG, USER, { name: "x".repeat(256) })).rejects.toBeInstanceOf(
      ValidationException,
    );
    const bad = createTemplate(ORG, USER, {
      name: "Bad",
      schema: { fields: [{ id: "a", type: "email", label: "A" }] },
    });
    await expect(bad).rejects.toBeInstanceOf(TemplateSchemaError);
    await expect(bad).rejects.toMatchObject({ details: [expect.stringContaining('"a"')] });
    expect(mockUtils.createTemplateQuery).not.toHaveBeenCalled();
  });

  it("turns a duplicate name into a conflict", async () => {
    mockUtils.createTemplateQuery.mockRejectedValue(new UniqueConstraintError({}));
    await expect(createTemplate(ORG, USER, { name: "Taken" })).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});

describe("updateTemplate", () => {
  it("sends only the fields given", async () => {
    mockUtils.updateTemplateQuery.mockResolvedValue(row());
    await updateTemplate(ORG, 11, { description: null });
    expect(mockUtils.updateTemplateQuery).toHaveBeenCalledWith(ORG, 11, { description: null });
  });

  it("refuses an empty change and reports a missing template", async () => {
    await expect(updateTemplate(ORG, 11, {})).rejects.toBeInstanceOf(ValidationException);
    mockUtils.updateTemplateQuery.mockResolvedValue(null);
    await expect(updateTemplate(ORG, 11, { name: "New" })).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe("setTemplateArchived", () => {
  it("reports a missing template", async () => {
    mockUtils.setTemplateArchivedQuery.mockResolvedValue(null);
    await expect(setTemplateArchived(ORG, 11, true)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe("duplicateTemplate", () => {
  it("takes the first free copy name and never copies the system flag", async () => {
    mockUtils.getTemplateByIdQuery.mockResolvedValue(row({ is_system: true, description: "d" }));
    mockUtils.findUsedTemplateNamesQuery.mockResolvedValue([
      "Copy of Security review",
      "Copy of Security review (2)",
    ]);
    mockUtils.createTemplateQuery.mockResolvedValue(row());
    await duplicateTemplate(ORG, USER, 11);
    expect(mockUtils.createTemplateQuery).toHaveBeenCalledWith(
      ORG,
      expect.objectContaining({ name: "Copy of Security review (3)", description: "d" }),
    );
  });

  it("keeps a copy of a long name within the column", async () => {
    mockUtils.getTemplateByIdQuery.mockResolvedValue(row({ name: "n".repeat(255) }));
    mockUtils.findUsedTemplateNamesQuery.mockImplementation(async (_org, names: string[]) => [
      names[0],
    ]);
    mockUtils.createTemplateQuery.mockResolvedValue(row());
    await duplicateTemplate(ORG, USER, 11);
    const { name } = mockUtils.createTemplateQuery.mock.calls[0][1];
    expect(name).toHaveLength(255);
    expect(name.endsWith(" (2)")).toBe(true);
  });

  it("reports a missing source", async () => {
    mockUtils.getTemplateByIdQuery.mockResolvedValue(null);
    await expect(duplicateTemplate(ORG, USER, 11)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe("deleteTemplate", () => {
  it("deletes an unused template without a second read", async () => {
    mockUtils.deleteUnusedTemplateQuery.mockResolvedValue(true);
    await deleteTemplate(ORG, 11);
    expect(mockUtils.getTemplateByIdQuery).not.toHaveBeenCalled();
  });

  it("says why nothing was deleted", async () => {
    mockUtils.deleteUnusedTemplateQuery.mockResolvedValue(false);

    mockUtils.getTemplateByIdQuery.mockResolvedValueOnce(null);
    await expect(deleteTemplate(ORG, 11)).rejects.toBeInstanceOf(NotFoundException);

    mockUtils.getTemplateByIdQuery.mockResolvedValueOnce(row({ is_system: true }));
    await expect(deleteTemplate(ORG, 11)).rejects.toThrow(/built-in template/);

    mockUtils.getTemplateByIdQuery.mockResolvedValueOnce(row());
    mockUtils.countAssessmentsForTemplateQuery.mockResolvedValue(4);
    await expect(deleteTemplate(ORG, 11)).rejects.toMatchObject({
      statusCode: 409,
      metadata: expect.objectContaining({ assessments: 4 }),
    });
  });
});
