import { describe, it, expect } from "@jest/globals";
import { parseLimitOffset } from "../pagination.utils";

describe("parseLimitOffset", () => {
  it("defaults to page size 50 and offset 0", () => {
    expect(parseLimitOffset({})).toEqual({ limit: 50, offset: 0 });
  });

  it("caps limit at the maximum (200 by default, or a custom cap)", () => {
    expect(parseLimitOffset({ limit: "5000" })).toEqual({ limit: 200, offset: 0 });
    expect(parseLimitOffset({ limit: "5000" }, { maxLimit: 100 })).toEqual({
      limit: 100,
      offset: 0,
    });
  });

  it("clamps negative limits to 1 and negative offsets to 0", () => {
    expect(parseLimitOffset({ limit: "-5", offset: "-10" })).toEqual({ limit: 1, offset: 0 });
  });

  it("reads a limit of 0 as the default, as the endpoints always have", () => {
    expect(parseLimitOffset({ limit: "0", offset: "abc" })).toEqual({ limit: 50, offset: 0 });
  });

  it("parses valid page windows", () => {
    expect(parseLimitOffset({ limit: "25", offset: "75" })).toEqual({ limit: 25, offset: 75 });
  });
});
