import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import RecoveryCodeList from "../RecoveryCodeList";

describe("RecoveryCodeList", () => {
  const codes = ["ABCD-EFGH", "JKLM-NPQR"];
  const originalClipboard = navigator.clipboard;

  afterEach(() => {
    Object.defineProperty(navigator, "clipboard", { value: originalClipboard, configurable: true });
  });

  it("copies the codes, one per line, and says so", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<RecoveryCodeList codes={codes} notice="Save these" />);

    await user.click(screen.getByRole("button", { name: /copy recovery codes/i }));

    expect(writeText).toHaveBeenCalledWith("ABCD-EFGH\nJKLM-NPQR");
    expect(await screen.findByText("Copied")).toBeInTheDocument();
  });

  it("tells the user to copy by hand when the clipboard is unavailable", async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    render(<RecoveryCodeList codes={codes} notice="Save these" />);

    await user.click(screen.getByRole("button", { name: /copy recovery codes/i }));

    expect(await screen.findByText(/copy is not available here/i)).toBeInTheDocument();
  });
});
