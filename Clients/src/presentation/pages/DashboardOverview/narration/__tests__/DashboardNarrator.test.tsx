import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DashboardWidgetData } from "../../DashboardWidgets";
import DashboardNarrator from "../DashboardNarrator";

// jsdom has no speech synthesis, so the narrator runs on its caption timer.
const data = {
  dashboard: { task_radar: { overdue: 1, due: 4, upcoming: 8 } },
  metrics: { organizationalFrameworks: [] },
  useCases: [],
  useCaseRisks: { data: [], total: 0 },
  vendorRisks: { data: [], total: 0 },
  modelRisks: { data: [], total: 0 },
} as unknown as DashboardWidgetData;

const onActiveWidgetChange = vi.fn();

const renderNarrator = () =>
  render(
    <DashboardNarrator
      view="operations"
      widgetKeys={["task-radar", "vendor-risks"]}
      data={data}
      onActiveWidgetChange={onActiveWidgetChange}
    />,
  );

const open = () => fireEvent.click(screen.getByRole("button", { name: "Explain this dashboard" }));
const caption = () => screen.getByTestId("dashboard-narrator-caption").textContent;
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const lastActiveWidget = () => onActiveWidgetChange.mock.lastCall?.[0];

describe("DashboardNarrator", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    onActiveWidgetChange.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("stays a button until it is pressed", () => {
    renderNarrator();
    expect(screen.queryByTestId("dashboard-narrator")).not.toBeInTheDocument();
    expect(lastActiveWidget()).toBeNull();
  });

  it("opens with the first sentence and says why there is no sound", () => {
    renderNarrator();
    open();
    expect(caption()).toBe("Here is your dashboard in the operations view.");
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
    expect(screen.getByText(/no built-in voice/)).toBeInTheDocument();
    expect(screen.getByTestId("dashboard-narrator-caption")).toHaveAttribute("aria-live", "polite");
  });

  it("moves through the widgets and reports the one being described", () => {
    renderNarrator();
    open();
    expect(lastActiveWidget()).toBeNull();

    press("Next widget");
    expect(screen.getByText("Task radar")).toBeInTheDocument();
    expect(caption()).toBe("1 task is overdue.");
    expect(lastActiveWidget()).toBe("task-radar");

    press("Next widget");
    expect(caption()).toBe("No vendor risks.");
    expect(lastActiveWidget()).toBe("vendor-risks");

    press("Previous widget");
    expect(lastActiveWidget()).toBe("task-radar");
  });

  it("plays by itself, then offers to play again", () => {
    renderNarrator();
    open();
    act(() => vi.advanceTimersByTime(60_000));
    expect(caption()).toBe("That is everything on this dashboard.");
    expect(lastActiveWidget()).toBeNull();

    press("Play again");
    expect(caption()).toBe("Here is your dashboard in the operations view.");
  });

  it("pauses and resumes", () => {
    renderNarrator();
    open();
    press("Pause");
    act(() => vi.advanceTimersByTime(60_000));
    expect(caption()).toBe("Here is your dashboard in the operations view.");
    press("Resume");
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
  });

  it("closes with the button or Escape and drops the highlight", () => {
    renderNarrator();
    open();
    press("Next widget");
    press("Close");
    expect(screen.queryByTestId("dashboard-narrator")).not.toBeInTheDocument();
    expect(lastActiveWidget()).toBeNull();

    open();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("dashboard-narrator")).not.toBeInTheDocument();
  });

  it("remembers speed and sound for the next visit", () => {
    const { unmount } = renderNarrator();
    open();
    press("Speed: 1x. Change speed");
    press("Turn sound off");
    expect(screen.queryByText(/no built-in voice/)).not.toBeInTheDocument();
    unmount();

    renderNarrator();
    open();
    expect(screen.getByRole("button", { name: "Speed: 1.25x. Change speed" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Turn sound on" })).toBeInTheDocument();
  });
});
