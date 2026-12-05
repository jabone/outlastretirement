// Medicare figures keyed by premium year (MEDICARE_TABLES, changelog 519):
// a projection year reads the newest published table at or before it,
// carried from that table's year; every helper still takes a bare factor,
// which means the TAX_YEAR table.
import { describe, it, expect } from 'vitest';
import {
  TAX_YEAR,
  DEFAULT_INPUTS,
  MEDICARE_TABLES,
  MEDICARE_TABLE_YEARS,
  MEDICARE_LATEST_TABLE_YEAR,
  IRMAA_STANDARD_PREMIUM,
  IRMAA_TIER_PREMIUMS,
  IRMAA_THRESHOLDS_MFJ,
  IRMAA_THRESHOLDS_SINGLE,
  IRMAA_THRESHOLDS_MFS_TOGETHER,
  PART_D_BASE_PREMIUM,
  PART_D_IRMAA_SURCHARGES,
  IRMAA_TOP_TIER_FREEZE_THROUGH_YEAR,
  medicareTableYear,
  medicareTableFor,
  irmaaThresholdsFor,
  irmaaScaledThresholds,
  calculateIRMAA,
  calculateMedicarePartD,
  runProjection,
} from '../calculator';
import { buildTaxVisualizerData } from '../utils/taxVisualizerData';

describe('the table registry', () => {
  it('has a table for TAX_YEAR, and the exported constants are its figures', () => {
    const t = MEDICARE_TABLES[TAX_YEAR];
    expect(t).toBeDefined();
    expect(IRMAA_STANDARD_PREMIUM).toBe(t.partBStandardPremium);
    expect(IRMAA_TIER_PREMIUMS).toBe(t.partBTierPremiums);
    expect(IRMAA_THRESHOLDS_MFJ).toBe(t.thresholdsMFJ);
    expect(IRMAA_THRESHOLDS_SINGLE).toBe(t.thresholdsSingle);
    expect(IRMAA_THRESHOLDS_MFS_TOGETHER).toBe(t.thresholdsMFSTogether);
    expect(PART_D_BASE_PREMIUM).toBe(t.partDBasePremium);
    expect(PART_D_IRMAA_SURCHARGES).toBe(t.partDSurcharges);
  });

  it('every table is complete and consistent', () => {
    expect(MEDICARE_TABLE_YEARS).toEqual([2026, 2027]);
    expect(MEDICARE_LATEST_TABLE_YEAR).toBe(2027);
    for (const y of MEDICARE_TABLE_YEARS) {
      const t = MEDICARE_TABLES[y];
      expect(t.year).toBe(y);
      for (const k of ['partBTierPremiums', 'thresholdsMFJ', 'thresholdsSingle', 'thresholdsMFSTogether', 'partDSurcharges']) {
        expect(t[k].length, `${y} ${k}`).toBe(5);
      }
      expect(t.partBStandardPremium).toBeGreaterThan(0);
      expect(t.partBDeductible).toBeGreaterThan(0);
      expect(t.partDBasePremium).toBeGreaterThan(0);
      for (let i = 0; i < 5; i++) {
        expect(t.partBTierPremiums[i]).toBeGreaterThan(i === 0 ? t.partBStandardPremium : t.partBTierPremiums[i - 1]);
        expect(t.partDSurcharges[i]).toBeGreaterThan(i === 0 ? 0 : t.partDSurcharges[i - 1]);
        if (i > 0) {
          expect(t.thresholdsMFJ[i]).toBeGreaterThan(t.thresholdsMFJ[i - 1]);
          expect(t.thresholdsSingle[i]).toBeGreaterThan(t.thresholdsSingle[i - 1]);
        }
        // The joint floors are twice the single ones, except the statutory top.
        if (i < 4) expect(t.thresholdsMFJ[i]).toBe(t.thresholdsSingle[i] * 2);
      }
      // The statutory top tier is $500,000 / $750,000 through the freeze.
      if (y <= IRMAA_TOP_TIER_FREEZE_THROUGH_YEAR) {
        expect(t.thresholdsSingle[4]).toBe(500000);
        expect(t.thresholdsMFJ[4]).toBe(750000);
      }
      // MFS together: three brackets, the lower line the single first tier,
      // the top $500,000 less that line (42 U.S.C. 1395r(i)(3)(C)(ii)).
      expect(t.thresholdsMFSTogether.slice(0, 3)).toEqual([Infinity, Infinity, Infinity]);
      expect(t.thresholdsMFSTogether[3]).toBe(t.thresholdsSingle[0]);
      expect(t.thresholdsMFSTogether[4]).toBe(t.thresholdsSingle[4] - t.thresholdsSingle[0]);
    }
  });

  // CMS, "2026 Medicare Parts A & B Premiums and Deductibles" (November
  // 2025) and the July 28, 2025 Part D announcement.
  it('2026 reads as published', () => {
    const t = MEDICARE_TABLES[2026];
    expect(t.partBStandardPremium).toBe(202.90);
    expect(t.partBDeductible).toBe(283);
    expect(t.partBTierPremiums).toEqual([284.10, 405.80, 527.50, 649.20, 689.90]);
    expect(t.thresholdsSingle).toEqual([109000, 137000, 171000, 205000, 500000]);
    expect(t.thresholdsMFJ).toEqual([218000, 274000, 342000, 410000, 750000]);
    expect(t.thresholdsMFSTogether).toEqual([Infinity, Infinity, Infinity, 109000, 391000]);
    expect(t.partDBasePremium).toBe(38.99);
    expect(t.partDSurcharges).toEqual([14.50, 37.50, 60.40, 83.30, 91.00]);
  });

  // CMS, "2027 Medicare Parts A & B Premiums and Deductibles" fact sheet
  // (November 17, 2026) and the July 28, 2026 Part D announcement.
  it('2027 reads as published', () => {
    const t = MEDICARE_TABLES[2027];
    expect(t.partBStandardPremium).toBe(209.40);
    expect(t.partBDeductible).toBe(292);
    expect(t.partBTierPremiums).toEqual([293.10, 418.80, 544.40, 670.00, 711.80]);
    expect(t.thresholdsSingle).toEqual([112000, 141000, 177000, 212000, 500000]);
    expect(t.thresholdsMFJ).toEqual([224000, 282000, 354000, 424000, 750000]);
    expect(t.thresholdsMFSTogether).toEqual([Infinity, Infinity, Infinity, 112000, 388000]);
    expect(t.partDBasePremium).toBe(41.33);
    expect(t.partDSurcharges).toEqual([15.40, 39.70, 64.00, 88.30, 96.40]);
  });

  it('a year reads the newest table at or before it', () => {
    expect(medicareTableYear(2025)).toBe(2026);
    expect(medicareTableYear(2026)).toBe(2026);
    expect(medicareTableYear(2027)).toBe(2027);
    expect(medicareTableYear(2040)).toBe(2027);
    expect(medicareTableYear(undefined)).toBe(TAX_YEAR);
    expect(medicareTableFor(2031)).toBe(MEDICARE_TABLES[2027]);
  });
});

describe('the helpers', () => {
  it('a bare call is the TAX_YEAR table, as before', () => {
    expect(calculateIRMAA(300000, 'MFJ', 2)).toBeCloseTo(405.80 * 12 * 2, 6);
    expect(calculateMedicarePartD(300000, 'MFJ', 2)).toBeCloseTo((38.99 + 37.50) * 12 * 2, 6);
    expect(irmaaThresholdsFor('MFJ')).toBe(IRMAA_THRESHOLDS_MFJ);
  });

  it('with the 2027 table, a 2027 MAGI prices on the 2027 figures', () => {
    const t = MEDICARE_TABLES[2027];
    // $224,000 joint is the top of the standard tier in 2027 (it was tier 1 in 2026).
    expect(calculateIRMAA(224000, 'MFJ', 2, 1, 1, true, null, t)).toBeCloseTo(209.40 * 12 * 2, 6);
    expect(calculateIRMAA(224000, 'MFJ', 2)).toBeCloseTo(284.10 * 12 * 2, 6);
    expect(calculateIRMAA(300000, 'MFJ', 2, 1, 1, true, null, t)).toBeCloseTo(418.80 * 12 * 2, 6);
    expect(calculateIRMAA(750000, 'MFJ', 2, 1, 1, true, null, t)).toBeCloseTo(711.80 * 12 * 2, 6);
    expect(calculateMedicarePartD(300000, 'MFJ', 2, 1, 1, true, null, t)).toBeCloseTo((41.33 + 39.70) * 12 * 2, 6);
    // MFS together: $670.00 above $112,000, $711.80 at or above $388,000.
    expect(calculateIRMAA(112000, 'MFS', 1, 1, 1, true, null, t)).toBeCloseTo(209.40 * 12, 6);
    expect(calculateIRMAA(112001, 'MFS', 1, 1, 1, true, null, t)).toBeCloseTo(670.00 * 12, 6);
    expect(calculateIRMAA(388000, 'MFS', 1, 1, 1, true, null, t)).toBeCloseTo(711.80 * 12, 6);
    // Scaled from the 2027 table, the MFS top is $500,000 (unmoved) less the moved lower line.
    const scaled = irmaaScaledThresholds('MFS', true, 1.025, 1, t);
    expect(scaled[3]).toBeCloseTo(112000 * 1.025, 6);
    expect(scaled[4]).toBeCloseTo(500000 - 112000 * 1.025, 6);
  });
});

describe('in a projection', () => {
  const couple = { ...DEFAULT_INPUTS, planYear: 2026, spouse2Enabled: true, filingStatus: 'MFJ', birthYear1: 1958, birthYear2: 1958, retireAge1: 66, retireAge2: 66 };

  it('2026 reads the 2026 table, 2027 the 2027 table exactly, and later years carry 2027', () => {
    const rows = runProjection(couple).years;
    const r26 = rows.find((r) => r.year === 2026);
    const r27 = rows.find((r) => r.year === 2027);
    const r28 = rows.find((r) => r.year === 2028);
    expect(r26.medicareTableYear).toBe(2026);
    expect(r27.medicareTableYear).toBe(2027);
    expect(r28.medicareTableYear).toBe(2027);
    expect(r27.irmaaThresholdFactor).toBe(1);
    expect(r27.irmaaTopTierFactor).toBe(1);
    // Both on Medicare, below every tier: the published premiums, no surcharge.
    expect(r26.partBCost).toBeCloseTo(202.90 * 12 * 2, 4);
    expect(r26.partDCost).toBeCloseTo(38.99 * 12 * 2, 4);
    expect(r27.partBCost).toBeCloseTo(209.40 * 12 * 2, 4);
    expect(r27.partDCost).toBeCloseTo(41.33 * 12 * 2, 4);
    // 2028 is 2027 carried one year at the plan's Part B and Part D rates
    // (premiums) and bracket rate (thresholds).
    const gB = 1 + couple.medicarePartBInflationRate / 100;
    const gD = 1 + couple.medicarePartDInflationRate / 100;
    const gT = 1 + couple.taxBracketInflationRate / 100;
    expect(r28.partBCost).toBeCloseTo(209.40 * gB * 12 * 2, 4);
    expect(r28.partDCost).toBeCloseTo(41.33 * gD * 12 * 2, 4);
    expect(r28.irmaaThresholdFactor).toBeCloseTo(gT, 10);
    expect(r28.irmaaTopTierFactor).toBeCloseTo(gT, 10);
  });

  it('a plan starting in 2028 still prices 2028 on 2027 carried one year', () => {
    const rows = runProjection({ ...couple, planYear: 2028 }).years;
    const r28 = rows.find((r) => r.year === 2028);
    const gB = 1 + couple.medicarePartBInflationRate / 100;
    expect(r28.medicareTableYear).toBe(2027);
    expect(r28.partBCost).toBeCloseTo(209.40 * gB * 12 * 2, 4);
    expect(r28.irmaaThresholdFactor).toBeCloseTo(1 + couple.taxBracketInflationRate / 100, 10);
  });

  it('a surcharge year is priced against the 2027 tiers (the lookback MAGI meets the premium year\'s table)', () => {
    // A couple whose 2025 and later income sits at $230,000: tier 1 under the
    // 2026 table ($218,000), but under the 2027 table's $224,000 line only
    // because it is above it, and 2028's line is $224,000 x 1.025 = $229,600.
    const rows = runProjection({ ...couple, pension1: 230000, pension1COLA: 0, salary1: 0, salary2: 0, preTaxBalance: 0, rothBalance: 0, taxableBalance: 0, hsaBalance: 0 }).years;
    const r27 = rows.find((r) => r.year === 2027);
    const r28 = rows.find((r) => r.year === 2028);
    expect(r27.irmaaBasisMagi).toBeGreaterThan(224000);
    expect(r27.irmaaBasisMagi).toBeLessThan(282000);
    expect(r27.partBCost).toBeCloseTo(293.10 * 12 * 2, 4);
    // 2028: the same MAGI against 224,000 x 1.025 = 229,600, still tier 1.
    expect(r28.partBCost).toBeCloseTo(293.10 * 1.05 * 12 * 2, 4);
  });

  it('the Tax & Estate chart draws the year\'s own tiers', () => {
    const proj = runProjection(couple);
    const viz = buildTaxVisualizerData(proj.years, false);
    const v26 = viz.find((v) => v.year === 2026);
    const v27 = viz.find((v) => v.year === 2027);
    const v28 = viz.find((v) => v.year === 2028);
    expect(v26.medicareTableYear).toBe(2026);
    expect(v26.irmaaTier1).toBe(218000);
    expect(v27.medicareTableYear).toBe(2027);
    expect(v27.irmaaTier1).toBe(224000);
    expect(v27.irmaaTier5).toBe(750000);
    expect(v28.irmaaTier1).toBeCloseTo(224000 * 1.025, 6);
    expect(v28.irmaaTier5).toBeCloseTo(750000 * 1.025, 6);
  });

  it('with the freeze on, a year reads its table flat', () => {
    const rows = runProjection({ ...couple, irmaaFreezeEnabled: true }).years;
    const r28 = rows.find((r) => r.year === 2028);
    expect(r28.medicareTableYear).toBe(2027);
    expect(r28.irmaaThresholdFactor).toBe(1);
    const viz = buildTaxVisualizerData(rows, false, { mfsLivedWithSpouse: true });
    expect(viz.find((v) => v.year === 2028).irmaaTier1).toBe(224000);
  });
});
