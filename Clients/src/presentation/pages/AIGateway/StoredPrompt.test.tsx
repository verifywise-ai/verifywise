import { fireEvent, screen } from "@testing-library/react";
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

  it("shows a long text in steps and says how much of it is shown", () => {
    const text = "a".repeat(20_000) + "b".repeat(20_000) + "c".repeat(5);
    const { container } = renderWithProviders(
      <StoredPrompt messages={[{ role: "user", content: text }]} />,
    );
    const more = () => screen.getByRole("button", { name: "Show more" });

    expect(container.textContent).toContain("First 20,000 of 40,005 characters");
    expect(screen.queryByText(/b/, { selector: "div" })).toBeNull();

    fireEvent.click(more());
    expect(container.textContent).toContain("First 40,000 of 40,005 characters");

    fireEvent.click(more());
    expect(container.textContent).toContain(text);
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("limits each text by itself, and other JSON too", () => {
    const long = "a".repeat(20_001);
    const { unmount } = renderWithProviders(
      <StoredPrompt
        messages={[
          { role: "user", content: long },
          { role: "assistant", content: "short", tool_calls: [long] },
        ]}
      />,
    );
    expect(screen.getAllByRole("button", { name: "Show more" })).toHaveLength(2);
    unmount();

    renderWithProviders(<StoredPrompt messages={{ input: long }} />);
    expect(screen.getAllByRole("button", { name: "Show more" })).toHaveLength(1);
  });

  it("does not cut a character in two", () => {
    const { container } = renderWithProviders(
      <StoredPrompt messages={[{ role: "user", content: `${"a".repeat(19_999)}\u{1F600}b` }]} />,
    );

    expect(container.textContent).toContain("a\u{1F600}");
    expect(container.textContent).toContain("First 20,001 of 20,002 characters");
  });

  const file = btoa("x".repeat(3000));
  it.each([
    ["image_url", { image_url: { url: `data:image/png;base64,${file}` } }, "image/png"],
    ["input_audio", { input_audio: { data: file, format: "wav" } }, "wav"],
    ["file", { file: { file_data: file, filename: "a.pdf" } }, "file"],
    ["image", { source: { type: "base64", media_type: "image/jpeg", data: file } }, "image/jpeg"],
  ])("shows the type and size of a file in %s", (type, part, label) => {
    const { container } = renderWithProviders(
      <StoredPrompt messages={[{ role: "user", content: [{ type, ...part }] }]} />,
    );

    expect(container.textContent).toContain(`"${label}, 3,000 bytes, not shown"`);
    expect(container.textContent).not.toContain(file.slice(0, 40));
  });

  it("shows the type and size of the audio of an answer", () => {
    const { container } = renderWithProviders(
      <StoredPrompt
        messages={[
          { role: "user", content: "a" },
          { role: "assistant", content: null, audio: { id: "x", data: file } },
        ]}
      />,
    );

    expect(container.textContent).toContain('"audio, 3,000 bytes, not shown"');
  });

  it("shows text and links in full, also when they look like a file", () => {
    const uri = `data:image/png;base64,${file}`;
    const { container } = renderWithProviders(
      <StoredPrompt
        messages={[
          { role: "user", content: uri },
          { role: "user", content: [{ type: "text", text: uri }] },
          {
            role: "user",
            content: [{ type: "image_url", image_url: { url: "https://example.com/a.png" } }],
          },
          { role: "tool", content: "x", data: file },
        ]}
      />,
    );

    expect(container.textContent!.split(file)).toHaveLength(4);
    expect(container.textContent).toContain("https://example.com/a.png");
    expect(container.textContent).not.toContain("not shown");
  });

  it("does not build the text again when the page around it re-renders", () => {
    const messages = [{ role: "user", content: [{ type: "text", text: "hi" }] }];
    const { rerender } = renderWithProviders(<StoredPrompt messages={messages} />);
    const stringify = vi.spyOn(JSON, "stringify");

    rerender(<StoredPrompt messages={messages} />);
    const again = stringify.mock.calls.length;
    rerender(<StoredPrompt messages={[...messages]} />);
    const changed = stringify.mock.calls.length;
    stringify.mockRestore();

    expect(again).toBe(0);
    expect(changed).toBeGreaterThan(0);
  });

  it("is not sent to the browser's translation service", () => {
    renderWithProviders(<StoredPrompt messages={[{ role: "user", content: "Close" }]} />);

    expect(screen.getByText("Close").closest('[translate="no"]')).not.toBeNull();
  });

  it("is left alone by the page translator", () => {
    const { container } = renderWithProviders(
      <StoredPrompt messages={[{ role: "user", content: "Close" }]} />,
    );

    expect(container.querySelector('[data-vw-no-translate="true"]')).toHaveTextContent("Close");
  });
});
