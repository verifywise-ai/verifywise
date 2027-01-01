import { cleanup, screen } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import { LANGS, setLanguage, tr } from "../../../../test/i18nHelpers";
import DimensionBars, { dimensionBarColor } from "../assessment/DimensionBars";
import { riskMark } from "../../../themes/palette";

describe("DimensionBars", () => {
  it("renders one bar per dimension with its score and the band legend", () => {
    renderWithProviders(
      <DimensionBars
        dimensions={[
          { key: "data_sensitivity", label: "Data sensitivity", score: 85 },
          { key: "autonomy", name: "Autonomy", score: 20 },
          { key: "unlabelled", score: 50 },
          { score: 60 },
        ]}
      />,
    );
    expect(screen.getAllByRole("progressbar")).toHaveLength(4);
    expect(screen.getByText("Data sensitivity")).toBeInTheDocument();
    expect(screen.getByText("85/100")).toBeInTheDocument();
    expect(screen.getByText("Autonomy")).toBeInTheDocument();
    expect(screen.getByText("unlabelled")).toBeInTheDocument();
    expect(screen.getByText("Dimension 4")).toBeInTheDocument();
    expect(screen.getByText("Low (0-25)")).toBeInTheDocument();
    expect(screen.getByText("Critical (76-100)")).toBeInTheDocument();
  });

  it("renders nothing without dimensions", () => {
    renderWithProviders(<DimensionBars dimensions={[]} />);
    expect(screen.queryByTestId("intake-dimension-bars")).toBeNull();
  });

  it("colours a score by its band", () => {
    expect(dimensionBarColor(25)).toBe(riskMark.low);
    expect(dimensionBarColor(26)).toBe(riskMark.medium);
    expect(dimensionBarColor(75)).toBe(riskMark.high);
    expect(dimensionBarColor(76)).toBe(riskMark.critical);
  });

  it("renders dimension weights and signals when provided, and respects showLegend=false", () => {
    renderWithProviders(
      <DimensionBars
        showLegend={false}
        dimensions={[
          {
            key: "data_sensitivity",
            label: "Data sensitivity",
            weight: 0.2,
            score: 85,
            signals: ["medical", "biometric"],
          },
        ]}
      />,
    );
    expect(screen.getByText("Data sensitivity")).toBeInTheDocument();
    expect(screen.getByText("20% weight")).toBeInTheDocument();
    expect(screen.getByText("medical")).toBeInTheDocument();
    expect(screen.getByText("biometric")).toBeInTheDocument();
    expect(screen.queryByTestId("intake-tier-thresholds")).toBeNull();
  });

  it.each(LANGS)("translates the weight and the score bands in %s", async (lang) => {
    await setLanguage(lang);
    try {
      renderWithProviders(
        <DimensionBars dimensions={[{ label: "Data sensitivity", weight: 0.2, score: 85 }]} />,
      );
      expect(screen.getByText(tr(lang, "{weight}% weight", { weight: 20 }))).toBeInTheDocument();
      for (const band of ["Low (0-25)", "Medium (26-50)", "High (51-75)", "Critical (76-100)"]) {
        expect(screen.getByText(tr(lang, band))).toBeInTheDocument();
        expect(screen.queryByText(band)).toBeNull();
      }
    } finally {
      cleanup();
      await setLanguage("en");
    }
  });
});
