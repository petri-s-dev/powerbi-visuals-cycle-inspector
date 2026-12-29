jest.mock("d3", () => ({
  color: (value: string) => {
    const match = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(value);
    if (!match) return null;
    const rgb = {
      r: Number.parseInt(match[1], 16),
      g: Number.parseInt(match[2], 16),
      b: Number.parseInt(match[3], 16),
      opacity: 1,
    };
    return { rgb: () => rgb, opacity: 1 };
  },
}));

import powerbi from "powerbi-visuals-api";
import { resolveThemeColors } from "../../src/spectrum/chartHelpers";

interface PaletteOverrides {
  muted?: string;
  border?: string;
  hyperlink?: string;
}

function palette(
  background: string,
  foreground: string,
  isHighContrast: boolean,
  overrides: PaletteOverrides = {},
): powerbi.extensibility.ISandboxExtendedColorPalette {
  const color = (value: string) => ({ value });
  const muted = overrides.muted ?? "#777777";
  const border = overrides.border ?? "#999999";
  return {
    isHighContrast,
    foreground: color(foreground),
    foregroundLight: color(foreground),
    foregroundDark: color(foreground),
    foregroundNeutralLight: color(foreground),
    foregroundNeutralDark: color(foreground),
    foregroundNeutralSecondary: color(muted),
    foregroundNeutralSecondaryAlt: color(muted),
    foregroundNeutralSecondaryAlt2: color(muted),
    foregroundNeutralTertiary: color(border),
    foregroundNeutralTertiaryAlt: color(border),
    foregroundSelected: color("#ffff00"),
    foregroundButton: color(foreground),
    background: color(background),
    backgroundLight: color("#222222"),
    backgroundNeutral: color(background),
    backgroundDark: color(background),
    hyperlink: color(overrides.hyperlink ?? "#00aaff"),
    visitedHyperlink: color("#00aaff"),
    mapPushpin: color("#00aaff"),
    shapeStroke: color(foreground),
    getColor(key: string) {
      return color(key === "primary" ? "#336699" : "#cc5533");
    },
    reset() {
      return this;
    },
  };
}

describe("Power BI theme colors", () => {
  it("uses host colors and detects a dark report background", () => {
    const theme = resolveThemeColors(palette("#101010", "#f0f0f0", false));

    expect(theme.dark).toBe(true);
    expect(theme.surface).toBe("#101010");
    expect(theme.axisText).toBe("#f0f0f0");
    expect(theme.accent).toBe("#00aaff");
  });

  it("uses only the host foreground/background roles in high contrast", () => {
    const theme = resolveThemeColors(palette("#000000", "#ffffff", true));

    expect(theme.highContrast).toBe(true);
    expect(theme.primaryLine).toBe("#ffffff");
    expect(theme.secondaryLine).toBe("#ffffff");
    expect(theme.gridLine).toBe("#ffffff");
    expect(theme.muted).toBe("#ffffff");
    expect(theme.border).toBe("#ffffff");
    expect(theme.accent).toBe("#ffffff");
    expect(theme.selected).toBe("#ffff00");
    expect(theme.surface).toBe("#000000");
    expect(theme.selectedBackground).toBe("#000000");
  });

  it("promotes weak neutral and link tokens to the host foreground when contrast fails", () => {
    const theme = resolveThemeColors(palette("#f8fafc", "#1e293b", false, {
      muted: "#cbd5e1",
      border: "#e2e8f0",
      hyperlink: "#bae6fd",
    }));

    expect(theme.muted).toBe("#1e293b");
    expect(theme.border).toBe("#1e293b");
    expect(theme.gridLine).toBe("#1e293b");
    expect(theme.accent).toBe("#1e293b");
    expect(theme.selected).toBe("#1e293b");
  });

  it("retains compliant neutral and link tokens from custom report themes", () => {
    const theme = resolveThemeColors(palette("#ffffff", "#1e293b", false, {
      muted: "#475569",
      border: "#64748b",
      hyperlink: "#0078d4",
    }));

    expect(theme.muted).toBe("#475569");
    expect(theme.border).toBe("#64748b");
    expect(theme.accent).toBe("#0078d4");
  });
});
