import { StrictMode, useState } from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";

vi.mock("../../../../infrastructure/api/networkServices", () => ({
  apiServices: { get: vi.fn(), post: vi.fn() },
}));

const can = vi.hoisted(() => ({ value: true }));
vi.mock("../../../../application/hooks/useCan", () => ({ useCan: () => can.value }));

import { apiServices } from "../../../../infrastructure/api/networkServices";
import ViewOriginalPrompt, { OriginalPromptViewer } from "./ViewOriginalPrompt";

const post = apiServices.post as unknown as ReturnType<typeof vi.fn>;

const SECRET = "My card number is 4111 1111 1111 1111";
const prompt = (extra: Record<string, unknown> = {}) => ({
  data: {
    message: "OK",
    data: {
      id: 7,
      ref: "abc",
      requested_at: "2026-12-26T10:00:00Z",
      endpoint_id: 3,
      endpoint_name: "support-faq",
      incomplete: false,
      guardrail_outcome: "allowed",
      messages: [{ role: "user", content: SECRET }],
      template_values: null,
      ...extra,
    },
  },
});

const refusal = (status: number, data: Record<string, unknown>) =>
  Object.assign(new Error("x"), { status, response: data });

function Harness() {
  const [shown, setShown] = useState(true);
  return (
    <>
      <button onClick={() => setShown(false)}>leave</button>
      {shown && (
        <OriginalPromptViewer>
          <ViewOriginalPrompt promptRef="abc" logId={12} />
        </OriginalPromptViewer>
      )}
    </>
  );
}

const render = () =>
  renderWithProviders(
    <StrictMode>
      <Harness />
    </StrictMode>,
  );
const openButton = () => screen.getByRole("button", { name: "View original prompt" });
const close = () => fireEvent.click(screen.getByRole("button", { name: "Close" }));

describe("ViewOriginalPrompt", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    can.value = true;
    post.mockResolvedValue(prompt());
  });

  it("shows nothing without the permission", () => {
    can.value = false;
    render();

    expect(screen.queryByRole("button", { name: "View original prompt" })).toBeNull();
    expect(screen.queryByText("This is recorded in the audit ledger")).toBeNull();
  });

  it("makes no request until the button is clicked, then exactly one, also on a double click", async () => {
    render();

    expect(screen.getByText("This is recorded in the audit ledger")).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();

    const button = openButton();
    fireEvent.click(button);
    fireEvent.click(button);

    expect(await screen.findByText(SECRET)).toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith(
      "/ai-gateway/raw-prompts/abc/read",
      { logId: 12 },
      { suppressGlobalErrorToast: true },
    );
  });

  it("keeps the text out of the query cache, the store, storage and the URL", async () => {
    const { queryClient, store } = render();
    fireEvent.click(openButton());
    await screen.findByText(SECRET);

    const cached = queryClient
      .getQueryCache()
      .getAll()
      .map((query) => query.state.data);
    expect(JSON.stringify(cached)).not.toContain(SECRET);
    expect(queryClient.getMutationCache().getAll()).toHaveLength(0);
    expect(JSON.stringify(store.getState())).not.toContain(SECRET);
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain(SECRET);
    expect(window.location.href).not.toContain("4111");
  });

  it("keeps the text out of the reach of the page translator", async () => {
    render();
    fireEvent.click(openButton());

    const text = await screen.findByText(SECRET);
    expect(text.closest('[data-vw-no-translate="true"]')).not.toBeNull();
  });

  it("drops the text on closing and asks again on the next click", async () => {
    render();
    fireEvent.click(openButton());
    await screen.findByText(SECRET);

    close();
    expect(screen.queryByText(SECRET)).toBeNull();

    fireEvent.click(openButton());
    await screen.findByText(SECRET);
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("throws away an answer that arrives after closing", async () => {
    let answer: (value: unknown) => void = () => {};
    post.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    render();
    fireEvent.click(openButton());
    close();

    await act(async () => answer(prompt()));

    expect(screen.queryByText(SECRET)).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("is gone after unmount", async () => {
    render();
    fireEvent.click(openButton());
    await screen.findByText(SECRET);

    fireEvent.click(screen.getByText("leave", { selector: "button" }));

    expect(screen.queryByText(SECRET)).toBeNull();
  });

  it("lists what was left out of an incomplete prompt", async () => {
    post.mockResolvedValue(
      prompt({
        incomplete: true,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image_url",
                image_url: { url: { omitted: { type: "image/png", size: 2048, sha256: "a" } } },
              },
            ],
          },
        ],
      }),
    );
    render();
    fireEvent.click(openButton());

    expect(
      await screen.findByText(
        "Files were left out of the stored copy because the request was too large:",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("image/png, 2,048 bytes")).toBeInTheDocument();
  });

  it("shows the template values and says when the endpoint is deleted", async () => {
    post.mockResolvedValue(prompt({ endpoint_name: null, template_values: { name: "Jane" } }));
    render();
    fireEvent.click(openButton());

    await screen.findByText("Template values");
    expect(screen.getByRole("dialog").textContent).toContain('"name": "Jane"');
    expect(screen.getByRole("dialog").textContent).toContain("Endpoint deleted");
  });

  it.each([
    [404, { data: { code: "not_stored" } }, "The original of this prompt was not stored."],
    [
      404,
      { data: { code: "removed_by_retention" } },
      "This call is older than the originals that are still kept.",
    ],
    [
      409,
      { data: { code: "store_off" } },
      "The store of original prompts is off. Originals can be opened only while it is on.",
    ],
    [
      409,
      { data: { code: "unreadable" } },
      "The original does not open with the keys of the AI Gateway.",
    ],
    [403, { data: "Access denied" }, "You do not have permission to read original prompts."],
    [
      409,
      { data: { code: "audit_ledger_off" } },
      "The audit ledger is off. Every read of an original prompt is recorded in it, so an Admin has to turn it on first.",
    ],
    [
      503,
      { error: { code: "audit_ledger_unavailable" } },
      "The read could not be recorded in the audit ledger, so the original is not shown. Try again.",
    ],
    [
      503,
      { error: { code: "permission_check_failed" } },
      "Your permission could not be checked. Try again.",
    ],
    [
      502,
      { error: { code: "ai_gateway_unavailable" } },
      "The AI Gateway cannot be reached. Try again.",
    ],
    [502, { error: { code: "ai_gateway_error" } }, "The AI Gateway gave an unexpected answer."],
    [
      504,
      { error: { code: "ai_gateway_timeout" } },
      "The AI Gateway took too long to answer. It opens one prompt at a time. Try again.",
    ],
    [
      400,
      { data: { code: "invalid_reference" } },
      "This is not the reference of an original prompt.",
    ],
    [400, { data: { code: "invalid_log_id" } }, "The id of this log row is not valid."],
    [500, { error: "Internal server error" }, "The original could not be opened."],
  ])("says why a %s %j answer shows no prompt, without retrying", async (status, body, message) => {
    post.mockRejectedValue(refusal(status, body));
    render();
    fireEvent.click(openButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  });
});
