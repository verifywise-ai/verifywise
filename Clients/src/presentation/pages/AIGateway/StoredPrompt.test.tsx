import { screen } from "@testing-library/react";
import { renderWithProviders } from "../../../test/renderWithProviders";
import { StoredPrompt } from "./StoredPrompt";

describe("StoredPrompt", () => {
  it("shows each message with its role", () => {
    renderWithProviders(
      <StoredPrompt
        messages={[
          { role: "system", content: "Answer briefly." },
          { role: "user", content: "Summarize the Q3 forecast" },
        ]}
      />,
    );

    expect(screen.getByText("system")).toBeInTheDocument();
    expect(screen.getByText("Answer briefly.")).toBeInTheDocument();
    expect(screen.getByText("user")).toBeInTheDocument();
    expect(screen.getByText("Summarize the Q3 forecast")).toBeInTheDocument();
  });

  it("shows content parts as JSON", () => {
    const { container } = renderWithProviders(
      <StoredPrompt messages={[{ role: "user", content: [{ type: "text", text: "hi" }] }]} />,
    );

    expect(container.textContent).toContain('"text": "hi"');
  });

  it("shows anything else as JSON", () => {
    const { container } = renderWithProviders(<StoredPrompt messages={{ input: "x" }} />);

    expect(container.textContent).toContain('"input": "x"');
  });

  it("shows markup as text", () => {
    const { container } = renderWithProviders(
      <StoredPrompt messages={[{ role: "user", content: "<img src=x onerror=1>" }]} />,
    );

    expect(screen.getByText("<img src=x onerror=1>")).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
  });

  it.each([
    ["a null item", [null]],
    ["a null item after a message", [{ role: "user", content: "a" }, null]],
    [
      "a role that is not text",
      [
        { role: "user", content: "a" },
        { role: {}, content: "b" },
      ],
    ],
  ])("shows %s as JSON", (_name, messages) => {
    const { container } = renderWithProviders(<StoredPrompt messages={messages} />);

    expect(container.textContent).toBe(JSON.stringify(messages, null, 2));
  });

  it("keeps a conversation with a message that has no content", () => {
    const { container } = renderWithProviders(
      <StoredPrompt
        messages={[
          { role: "user", content: "weather?" },
          { role: "assistant", tool_calls: [] },
        ]}
      />,
    );

    expect(screen.getByText("user")).toBeInTheDocument();
    expect(screen.getByText("assistant")).toBeInTheDocument();
    expect(container.textContent).not.toContain('"role"');
  });

  it("shows what a message holds besides its text", () => {
    const { container } = renderWithProviders(
      <StoredPrompt
        messages={[
          { role: "user", content: "weather?" },
          { role: "assistant", content: null, tool_calls: [{ function: { arguments: "Oslo" } }] },
        ]}
      />,
    );

    expect(container.textContent).toContain('"arguments": "Oslo"');
    expect(container.textContent).not.toContain("null");
  });

  it("is left alone by the page translator", () => {
    const { container } = renderWithProviders(
      <StoredPrompt messages={[{ role: "user", content: "Close" }]} />,
    );

    expect(container.querySelector('[data-vw-no-translate="true"]')).toHaveTextContent("Close");
  });
});
