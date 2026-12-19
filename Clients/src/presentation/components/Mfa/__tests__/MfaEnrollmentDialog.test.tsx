import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import { describe, it, expect, vi } from "vitest";
import MfaEnrollmentDialog from "../MfaEnrollmentDialog";

vi.mock("qrcode", () => ({
  default: { toDataURL: vi.fn(async () => "data:image/png;base64,qr-stub") },
}));

describe("MfaEnrollmentDialog", () => {
  it("enrolls, verifies the 6-digit code and displays one-time recovery codes", async () => {
    const enroll = vi.fn(async () => ({
      secret: "JBSWY3DPEHPK3PXP",
      otpauthUrl: "otpauth://totp/VerifyWise:a@b.com?secret=JBSWY3DPEHPK3PXP",
    }));
    const verify = vi.fn(async () => ({ recoveryCodes: ["ABCD-EFGH", "JKLM-NPQR"] }));
    const onVerified = vi.fn();
    const user = userEvent.setup();

    renderWithProviders(
      <MfaEnrollmentDialog
        open
        title="Set up MFA"
        onClose={vi.fn()}
        enroll={enroll}
        verify={verify}
        onVerified={onVerified}
      />,
    );

    expect(await screen.findByAltText("TOTP QR code")).toHaveAttribute(
      "src",
      "data:image/png;base64,qr-stub",
    );
    expect(screen.getByText("JBSWY3DPEHPK3PXP")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /verify & enable/i })).toBeDisabled();

    await user.type(screen.getByPlaceholderText("123456"), "123456");
    await user.click(screen.getByRole("button", { name: /verify & enable/i }));

    expect(verify).toHaveBeenCalledWith("123456");
    expect(await screen.findByText("ABCD-EFGH")).toBeInTheDocument();
    expect(screen.getByText("JKLM-NPQR")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /done/i }));
    expect(onVerified).toHaveBeenCalledWith(["ABCD-EFGH", "JKLM-NPQR"]);
  });

  it("shows an error and stays on the code step when verification fails", async () => {
    const enroll = vi.fn(async () => ({
      secret: "JBSWY3DPEHPK3PXP",
      otpauthUrl: "otpauth://totp/VerifyWise:a@b.com?secret=JBSWY3DPEHPK3PXP",
    }));
    const verify = vi.fn(async () => {
      throw new Error("401");
    });
    const user = userEvent.setup();

    renderWithProviders(
      <MfaEnrollmentDialog
        open
        title="Set up MFA"
        onClose={vi.fn()}
        enroll={enroll}
        verify={verify}
        onVerified={vi.fn()}
      />,
    );

    await waitFor(() => expect(enroll).toHaveBeenCalledTimes(1));
    await user.type(await screen.findByPlaceholderText("123456"), "000000");
    await user.click(screen.getByRole("button", { name: /verify & enable/i }));

    expect(await screen.findByText(/invalid authentication code/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /verify & enable/i })).toBeInTheDocument();
  });
});
