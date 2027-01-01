import { getRouteIcon, getRouteMapping } from "../routeMapping";

describe("breadcrumbs of the Settings page", () => {
  it.each([
    ["/settings/apikeys", "API keys"],
    ["/settings/webhooks", "Webhooks"],
  ])("name %s %s, with an icon", (path, label) => {
    expect(getRouteMapping(path)).toBe(label);
    expect(getRouteIcon(path)).not.toBeNull();
  });
});
