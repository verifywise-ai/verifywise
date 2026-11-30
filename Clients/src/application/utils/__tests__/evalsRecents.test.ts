import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { loadRecent, saveRecent } from "../evalsRecents";
import { signInAs, signOut } from "../../../test/mocks/crossOrgGuard";

const project = (id: string) =>
  ({
    id,
    name: `Project ${id}`,
  }) as never;

describe("evalsRecents", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => signOut());

  it("keeps the list for the same user and organization", () => {
    signInAs(1, 1);
    loadRecent("evalsRecentProjects");
    saveRecent("evalsRecentProjects", [project("a")]);
    expect(loadRecent("evalsRecentProjects")).toHaveLength(1);
  });

  it("never shows the list to another user", () => {
    signInAs(1, 1);
    loadRecent("evalsRecentProjects");
    saveRecent("evalsRecentProjects", [project("a")]);
    signInAs(1, 2);
    expect(loadRecent("evalsRecentProjects")).toEqual([]);
  });

  it("skips a save after the session changed since the list was loaded", () => {
    signInAs(1, 1);
    loadRecent("evalsRecentProjects");
    // Another tab signs in to another organization before this tab reloads.
    signInAs(2, 1);
    saveRecent("evalsRecentProjects", [project("a")]);
    expect(loadRecent("evalsRecentProjects")).toEqual([]);
  });

  it("stores nothing when signed out", () => {
    signOut();
    loadRecent("evalsRecentProjects");
    saveRecent("evalsRecentProjects", [project("a")]);
    signInAs(1, 1);
    expect(loadRecent("evalsRecentProjects")).toEqual([]);
  });
});
