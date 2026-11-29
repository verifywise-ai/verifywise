import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "../../../../../test/renderWithProviders";

const repo = vi.hoisted(() => ({ createPasswordResetLink: vi.fn() }));
const alerts = vi.hoisted(() => ({ showAlert: vi.fn() }));

vi.mock("../../../../../application/repository/superAdmin.repository", () => repo);
vi.mock("../../../../../application/tools/alertUtils", () => alerts);
vi.mock("../../../../../application/hooks/useFormattedDate", () => ({
  default: () => (date: string) => `formatted:${date}`,
}));

import ResetPasswordLinkModal from "../index";

const TARGET = { id: 9, name: "Ada", surname: "Lovelace", email: "ada@example.com" };
const LINK = "https://vw.example.com/set-new-password?token=abc";
const EXPIRES_AT = "2026-12-06T10:00:00.000Z";

const respond = (emailed: boolean) =>
  repo.createPasswordResetLink.mockResolvedValue({
    data: { code: 201, data: { link: LINK, expiresAt: EXPIRES_AT, emailed } },
  });

const renderModal = (onClose = vi.fn()) => {
  renderWithProviders(<ResetPasswordLinkModal target={TARGET} onClose={onClose} />);
  return { onClose };
};

describe("ResetPasswordLinkModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    if (Object.prototype.hasOwnProperty.call(navigator, "clipboard")) {
      delete (navigator as { clipboard?: unknown }).clipboard;
    }
  });

  it("renders nothing without a target", () => {
    renderWithProviders(<ResetPasswordLinkModal target={null} onClose={vi.fn()} />);
    expect(screen.queryByText("Reset password")).not.toBeInTheDocument();
  });

  it("explains the link before generating it", () => {
    renderModal();
    expect(screen.getByText("Create a password reset link for Ada Lovelace.")).toBeInTheDocument();
    expect(screen.getByText(/expires after 7 days/)).toBeInTheDocument();
    expect(screen.getByText(/A new link replaces any earlier one\./)).toBeInTheDocument();
    expect(
      screen.getByText(/set a new password for ada@example\.com, so share it/),
    ).toBeInTheDocument();
    expect(repo.createPasswordResetLink).not.toHaveBeenCalled();
  });

  it("generates the link and shows it read-only with its expiry and the emailed note", async () => {
    respond(true);
    renderModal();

    await userEvent.click(screen.getByRole("button", { name: "Generate link" }));

    expect(repo.createPasswordResetLink).toHaveBeenCalledWith(9);
    const input = await screen.findByDisplayValue(LINK);
    expect(input).toHaveAttribute("readonly");
    expect(screen.getByText(`Works once. Expires formatted:${EXPIRES_AT}.`)).toBeInTheDocument();
    expect(screen.getByText("Also emailed to ada@example.com.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Generate link" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument();
    expect(alerts.showAlert).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "success", body: "Reset link created" }),
    );
  });

  it("tells the super admin to send the link when email isn't set up", async () => {
    respond(false);
    renderModal();

    await userEvent.click(screen.getByRole("button", { name: "Generate link" }));

    expect(
      await screen.findByText("Email isn't set up on this deployment, so send this link yourself."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Also emailed to/)).not.toBeInTheDocument();
  });

  it("copies the link", async () => {
    respond(true);
    const writeText = vi.fn().mockResolvedValue(undefined);
    renderModal();
    await userEvent.click(screen.getByRole("button", { name: "Generate link" }));
    await screen.findByDisplayValue(LINK);
    // userEvent installs its own clipboard, so stub it after setup.
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });

    await userEvent.click(screen.getByRole("button", { name: "Copy link" }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith(LINK));
    expect(alerts.showAlert).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "success", body: "Link copied" }),
    );
  });

  it("shows a failed copy inline", async () => {
    respond(true);
    renderModal();
    await userEvent.click(screen.getByRole("button", { name: "Generate link" }));
    await screen.findByDisplayValue(LINK);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
    });

    await userEvent.click(screen.getByRole("button", { name: "Copy link" }));

    expect(
      await screen.findByText("Couldn't copy the link. Select it and copy it yourself."),
    ).toBeInTheDocument();
  });

  it("shows a refusal inline and keeps the generate button", async () => {
    repo.createPasswordResetLink.mockRejectedValue(
      new Error("You cannot create a reset link for another super admin"),
    );
    renderModal();

    await userEvent.click(screen.getByRole("button", { name: "Generate link" }));

    expect(
      await screen.findByText("You cannot create a reset link for another super admin"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Generate link" })).toBeInTheDocument();
    expect(alerts.showAlert).not.toHaveBeenCalled();
  });

  it("closes and clears the link", async () => {
    respond(true);
    const { onClose } = renderModal();
    await userEvent.click(screen.getByRole("button", { name: "Generate link" }));
    await screen.findByDisplayValue(LINK);

    await userEvent.click(screen.getByRole("button", { name: "Done" }));

    expect(onClose).toHaveBeenCalled();
  });
});
