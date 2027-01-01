import { screen } from "@testing-library/react";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import { GroupStatsCard, progressLabel } from "../index";

vi.mock("../../../ProjectCard/ProgressBar", () => ({
  default: ({ progress }: { progress: string }) => (
    <div data-testid="progress-bar" data-progress={progress} />
  ),
}));

describe("GroupStatsCard", () => {
  const defaultProps = {
    title: ["tasks", "reports"],
    completed: [5, 3],
    total: [10, 6],
    progressbarColor: "#4caf50",
  };

  it("renders stats for each group", () => {
    renderWithProviders(<GroupStatsCard {...defaultProps} />);
    expect(screen.getByText("5 of 10 tasks completed")).toBeInTheDocument();
    expect(screen.getByText("3 of 6 reports completed")).toBeInTheDocument();
    const pcts = screen.getAllByText("50%");
    expect(pcts).toHaveLength(2);
  });

  it("renders progress bars", () => {
    renderWithProviders(<GroupStatsCard {...defaultProps} />);
    const bars = screen.getAllByTestId("progress-bar");
    expect(bars).toHaveLength(2);
    expect(bars[0]).toHaveAttribute("data-progress", "5/10");
    expect(bars[1]).toHaveAttribute("data-progress", "3/6");
  });

  it("handles single item", () => {
    renderWithProviders(
      <GroupStatsCard title={["tasks"]} completed={[8]} total={[10]} progressbarColor="#4caf50" />,
    );
    expect(screen.getByText("80%")).toBeInTheDocument();
    expect(screen.getByText("8 of 10 tasks completed")).toBeInTheDocument();
  });

  it("handles NaN and negative values gracefully", () => {
    renderWithProviders(
      <GroupStatsCard title={["bad"]} completed={[NaN]} total={[-1]} progressbarColor="#4caf50" />,
    );
    expect(screen.getByText("0%")).toBeInTheDocument();
    expect(screen.getByText("0 of 0 bad completed")).toBeInTheDocument();
  });

  it("handles zero totals", () => {
    renderWithProviders(
      <GroupStatsCard title={["zero"]} completed={[0]} total={[0]} progressbarColor="#4caf50" />,
    );
    const percentages = screen.getAllByText("0%");
    expect(percentages.length).toBeGreaterThanOrEqual(1);
  });

  it("writes the label in lower case unless it starts with an acronym", () => {
    expect(progressLabel(12, 30, "Requirements")).toBe("12 of 30 requirements completed");
    expect(progressLabel(2, 5, "Topics and subtopics")).toBe(
      "2 of 5 topics and subtopics completed",
    );
    expect(progressLabel(1, 4, "NIST functions")).toBe("1 of 4 NIST functions completed");
  });
});
