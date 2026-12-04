import { describe, it, expect, vi, beforeEach } from "vitest";

const state: { auth?: { authToken?: string } } = {};
vi.mock("../../redux/store", () => ({
  store: { getState: () => state },
}));

import { trustCentreAuthHeaders } from "../trustCentreAuthHeaders";

describe("trustCentreAuthHeaders", () => {
  beforeEach(() => {
    delete state.auth;
  });

  it("sends the signed-in user's token", () => {
    state.auth = { authToken: "tok-1" };
    expect(trustCentreAuthHeaders()).toEqual({ Authorization: "Bearer tok-1" });
  });

  it("sends nothing for an anonymous visitor", () => {
    expect(trustCentreAuthHeaders()).toEqual({});
    state.auth = { authToken: "" };
    expect(trustCentreAuthHeaders()).toEqual({});
  });
});
