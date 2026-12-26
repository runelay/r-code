import { expect, it } from "vite-plus/test";

import { isSignedNumberDisplay, tsvCell } from "./sheet-cells";

it("copies signed numbers as numbers unless their text could run as a formula", () => {
  const numbers = [
    "-12.50",
    "-€.50",
    "-1 234,50 €",
    "-50 %",
    "-1.2E5",
    "+1.5e+3",
    "-1.E5",
    "-5 kg",
    "-1'234.50",
    "-1٬234٫50",
  ];
  const formulas = [
    "=1+1",
    "+1+1",
    "-A1",
    "-$E1",
    "+Budget",
    "- Budget",
    "-1-SUM(1)",
    "-1!A1",
    "-1'2'!A1",
    "-1'A",
  ];
  expect([...numbers, ...formulas].filter(isSignedNumberDisplay)).toEqual(numbers);
});

it("copies spreadsheet cells without exposing formulas or splitting fields", () => {
  expect(tsvCell("-2.5", true)).toBe("-2.5");
  expect(tsvCell("+SUM(A1)", false)).toBe("'+SUM(A1)");
  expect(tsvCell('a\tb"c\nd', false)).toBe('"a\tb""c\nd"');
});
