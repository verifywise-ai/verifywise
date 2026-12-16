import { describe, expect, it } from "vitest";
import { isPublicHttpsOrigin } from "../publicOrigin";

describe("isPublicHttpsOrigin", () => {
  it.each(["vw.example.com", "governance.acme.io"])("accepts https://%s", (hostname) => {
    expect(isPublicHttpsOrigin({ protocol: "https:", hostname })).toBe(true);
  });

  it.each([
    ["http:", "vw.example.com"],
    ["https:", "localhost"],
    ["https:", "app.localhost"],
    ["https:", "vw.local"],
    ["https:", "127.0.0.1"],
    ["https:", "[::1]"],
    ["https:", "10.0.0.4"],
    ["https:", "192.168.1.20"],
    ["https:", "172.16.0.1"],
    ["https:", "172.31.255.1"],
  ])("rejects %s//%s, which a hosted assistant cannot reach", (protocol, hostname) => {
    expect(isPublicHttpsOrigin({ protocol, hostname })).toBe(false);
  });

  it("does not mistake a public 172.x address for a private one", () => {
    expect(isPublicHttpsOrigin({ protocol: "https:", hostname: "172.32.0.1" })).toBe(true);
  });
});
