import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RefillBadge } from "../refill-badge";
import { extendedSupplyEnd, refillLabel } from "../../../lib/types/medication";

describe("RefillBadge", () => {
  it("is amber when running out soon", () => {
    render(<RefillBadge daysRemaining={3} />);
    const badge = screen.getByText("Runs out in 3 days");
    expect(badge.className).toContain("amber");
  });

  it("is red once run out", () => {
    render(<RefillBadge daysRemaining={-2} />);
    expect(screen.getByText("Ran out 2 days ago").className).toContain(
      "danger",
    );
  });

  it("renders nothing for open-ended or far-off supply", () => {
    const { container, rerender } = render(
      <RefillBadge daysRemaining={null} />,
    );
    expect(container).toBeEmptyDOMElement();
    rerender(<RefillBadge daysRemaining={30} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("labels boundaries", () => {
    expect(refillLabel(1)).toBe("Runs out in 1 day");
    expect(refillLabel(0)).toBe("Runs out today");
  });
});

describe("extendedSupplyEnd", () => {
  const today = new Date(2026, 5, 10);
  it("counts from today when supply already ran out", () => {
    expect(
      extendedSupplyEnd(
        { supply_ends_on: "2026-06-01", duration_days: 10 },
        today,
      ),
    ).toBe("2026-06-20");
  });
  it("counts from the future end and defaults to 30 days", () => {
    expect(
      extendedSupplyEnd(
        { supply_ends_on: "2026-06-12", duration_days: null },
        today,
      ),
    ).toBe("2026-07-12");
  });
});
