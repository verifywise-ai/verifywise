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
});
