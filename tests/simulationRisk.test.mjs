import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_RISK_PERCENT,
  MIN_RISK_PERCENT,
  RISK_PRESETS_PERCENT,
  isValidRiskPercent,
  parseRiskPercentInput,
  riskFractionToPercent,
  riskPercentInputValue,
  riskPercentDecimals,
  riskPercentToFraction,
} from "../src/lib/trading/simulation.ts";

test("Riesgo simulado: convierte porcentaje visible a fracción de Supabase y viceversa", () => {
  assert.equal(riskPercentToFraction(0.25), 0.0025);
  assert.equal(riskPercentToFraction(0.5), 0.005);
  assert.equal(riskPercentToFraction(1), 0.01);
  assert.equal(riskPercentToFraction(1.5), 0.015);
  assert.equal(riskPercentToFraction(2), 0.02);
  assert.equal(riskPercentToFraction(100), 1);
  assert.equal(riskPercentToFraction(0.001), 0.00001);

  assert.equal(riskFractionToPercent(0.0025), 0.25);
  assert.equal(riskFractionToPercent(0.01), 1);
  assert.equal(riskFractionToPercent(0.015), 1.5);
  assert.equal(riskFractionToPercent(0.00001), 0.001);
  assert.equal(riskPercentDecimals(0.001), 3);
  assert.equal(riskPercentDecimals(0.05), 3);
  assert.equal(riskPercentDecimals(0.1), 2);
  assert.equal(riskPercentDecimals(1), 2);
  assert.deepEqual([...RISK_PRESETS_PERCENT], [0.5, 1, 1.5, 2]);
});

test("Riesgo simulado: acepta coma o punto y rechaza textos no numéricos", () => {
  assert.equal(parseRiskPercentInput("0.25"), 0.25);
  assert.equal(parseRiskPercentInput("0,25"), 0.25);
  assert.equal(parseRiskPercentInput(" 2 "), 2);
  assert.equal(parseRiskPercentInput("1."), 1);
  assert.equal(parseRiskPercentInput(".5"), 0.5);
  assert.equal(parseRiskPercentInput("1,5"), 1.5);
  assert.equal(parseRiskPercentInput(""), null);
  assert.equal(parseRiskPercentInput("  "), null);
  assert.equal(parseRiskPercentInput("abc"), null);
  assert.equal(parseRiskPercentInput("-1"), null);
  assert.equal(parseRiskPercentInput("1,2,3"), null);
  assert.equal(parseRiskPercentInput("10%"), null);
});

test("Riesgo simulado: valida el rango que admite la cuenta y formatea el input", () => {
  assert.equal(isValidRiskPercent(MIN_RISK_PERCENT), true);
  assert.equal(isValidRiskPercent(0.25), true);
  assert.equal(isValidRiskPercent(MAX_RISK_PERCENT), true);
  assert.equal(isValidRiskPercent(0), false);
  assert.equal(isValidRiskPercent(MAX_RISK_PERCENT + 0.01), false);
  assert.equal(isValidRiskPercent(Number.NaN), false);
  assert.equal(isValidRiskPercent(Number.POSITIVE_INFINITY), false);

  assert.equal(riskPercentInputValue(1), "1");
  assert.equal(riskPercentInputValue(1.5), "1.5");
  assert.equal(riskPercentInputValue(0.25), "0.25");
  assert.equal(riskPercentInputValue(0.123), "0.123");
  assert.equal(riskPercentInputValue(Number.NaN), "");
});
