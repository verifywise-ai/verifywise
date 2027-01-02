import { describe, expect, it } from "vitest";
import { I18N_MODULE_IDS, modulesForPath } from "../routeModules";

describe("dictionary modules", () => {
  it("lists every dictionary file, so none is left out of the app", () => {
    const files = Object.keys(import.meta.glob("../modules/*.ts")).map((path) =>
      path.replace(/^.*\/|\.ts$/g, ""),
    );
    expect([...I18N_MODULE_IDS].sort()).toEqual(files.sort());
  });

  it.each(["/login", "/join/abc", "/settings/password"])("loads the MFA texts on %s", (path) => {
    expect(modulesForPath(path)).toContain("mfa");
  });
});
