import { isValidElement, type ReactElement, type ReactNode } from "react";
import { MemoryRouter, Routes } from "react-router";
import { render, screen } from "@testing-library/react";
import { createRoutes } from "../routes";

// Microsoft sends the Admin back to this exact path: it is registered with the app there and
// written in Servers/extensions/copilot-usage and in nginx.conf.
const CALLBACK = "/extensions/copilot-usage/callback";

vi.mock("../../../presentation/pages/Extensions/copilot-usage/ConnectCallback", () => ({
  default: () => <div>Callback page</div>,
}));
vi.mock("../../../presentation/pages/Extensions/Settings", () => ({
  default: () => <div>Settings page</div>,
}));

type RouteProps = { path?: string; element?: ReactNode; children?: ReactNode };

/** The routes from the top of the tree down to the one with this path. */
function routeChain(node: unknown, path: string): ReactElement<RouteProps>[] {
  if (Array.isArray(node)) {
    for (const child of node) {
      const chain = routeChain(child, path);
      if (chain.length) return chain;
    }
    return [];
  }
  if (!isValidElement(node)) return [];
  const route = node as ReactElement<RouteProps>;
  if (route.props.path === path) return [route];
  const chain = routeChain(route.props.children, path);
  return chain.length ? [route, ...chain] : [];
}

const chainTo = (path: string) =>
  routeChain(
    createRoutes(false, () => {}),
    path,
  );

describe("the return address of the Copilot usage connection", () => {
  it("shows the callback page", async () => {
    const chain = chainTo(CALLBACK);
    expect(chain.length).toBeGreaterThan(0);
    render(
      <MemoryRouter initialEntries={[`${CALLBACK}?state=s`]}>
        <Routes>{chain[chain.length - 1]}</Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText("Callback page")).toBeInTheDocument();
  });

  it("is behind the same login guard as the settings page", () => {
    const parent = (path: string) => chainTo(path)[chainTo(path).length - 2];
    expect(parent(CALLBACK).props.path).toBe(parent("/extensions/:key/settings").props.path);
  });
});
