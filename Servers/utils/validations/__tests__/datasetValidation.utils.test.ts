import { validateCompleteDatasetUpdate, validatePiiTypes } from "../datasetValidation.utils";

describe("pii_types", () => {
  it("takes text or nothing", () => {
    for (const value of ["Names, Emails", "", null, undefined]) {
      expect(validatePiiTypes(value).isValid).toBe(true);
    }
  });

  // The column is TEXT and the API documents a string.
  it("refuses any other type, on update too", () => {
    for (const value of [["Names", "Emails"], ["Names"], [], 5, {}]) {
      expect(validatePiiTypes(value).isValid).toBe(false);
    }
    expect(validateCompleteDatasetUpdate({ pii_types: ["Names"] }).map((e) => e.field)).toContain(
      "pii_types",
    );
  });
});
