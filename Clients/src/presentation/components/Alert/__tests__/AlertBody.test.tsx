import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// A dictionary with one key that contains a link: no real key has one yet.
vi.mock("../../../../application/hooks/useTranslation", () => ({
  default: () => ({
    lang: "de",
    t: (key: string) =>
      ({
        "Read https://docs.example.com/setup before you start.":
          "Lesen Sie https://docs.example.com/setup, bevor Sie beginnen.",
        "Saved.": "Gespeichert.",
      })[key] ?? key,
  }),
}));

import AlertBody from "../AlertBody";

describe("AlertBody", () => {
  it("translates the whole body before splitting out its link", () => {
    const { container } = render(
      <AlertBody body="Read https://docs.example.com/setup before you start." textColor="#000" />,
    );
    const text = container.querySelector("p");

    // The link is cut to 25 characters; the words either side are German.
    expect(text).toHaveTextContent("Lesen Sie https://docs.example.com/..., bevor Sie beginnen.", {
      normalizeWhitespace: true,
    });
    // Already translated: the DOM translator must not look up the pieces again.
    expect(text).toHaveAttribute("data-vw-no-translate", "true");
  });

  it("leaves a body that is not a key as it is", () => {
    const { container } = render(
      <AlertBody body="Lesen Sie https://docs.example.com/x jetzt." textColor="#000" />,
    );
    expect(container.querySelector("p")).toHaveTextContent(
      "Lesen Sie https://docs.example.com/... jetzt.",
    );
  });

  it("leaves a body without a link to the DOM translator", () => {
    const { container } = render(<AlertBody body="Saved." textColor="#000" />);
    const text = container.querySelector("p");
    expect(text).toHaveTextContent("Gespeichert.");
    expect(text).not.toHaveAttribute("data-vw-no-translate");
  });

  it("copies the link without the punctuation that ends the sentence", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(
      <AlertBody body="Read https://docs.example.com/setup before you start." textColor="#000" />,
    );

    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("https://docs.example.com/setup"));
  });
});
