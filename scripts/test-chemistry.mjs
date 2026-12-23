#!/usr/bin/env node
/**
 * Deterministic Chemistry & Stoichiometry Test Suite (#41)
 * Verifies theoretical yields, % recovery, mass balance, 2:1 Cannizzaro stoichiometry,
 * Henderson-Hasselbalch ionization curves, and CHK-XXXX-XXXX checksum determinism.
 */
import assert from 'node:assert/strict';

let passed = 0;
function check(label, fn) {
  fn();
  passed += 1;
  console.log(`  [PASS] ${label}`);
}

const approx = (a, b, tol = 0.02) => {
  assert.ok(Math.abs(a - b) <= tol, `Expected ${a} ≈ ${b} (tol=${tol})`);
};

function hhAcidFractionNeutral(pH, pKa) {
  return 1 / (1 + Math.pow(10, pH - pKa));
}

function hhBaseFractionNeutral(pH, pKaH) {
  return 1 / (1 + Math.pow(10, pKaH - pH));
}

function computeChecksum(seed) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const hex = (h >>> 0).toString(16).toUpperCase().padStart(8, '0');
  return `CHK-${hex.slice(0, 4)}-${hex.slice(4, 8)}`;
}

console.log('=== NU BS Pharmacy — Chemistry & Stoichiometry Verification ===\n');

// Exp 1: Aniline mass from 2.0 mL * 1.022 g/mL
check('Exp 1: Aniline theoretical mass = 2.044 g (2.0 mL × 1.022 g/mL)', () => {
  const m = 2.0 * 1.022;
  approx(m, 2.044, 0.001);
  const recPct = (1.65 / m) * 100;
  approx(recPct, 80.72, 0.05);
});

check('Exp 1: Henderson-Hasselbalch pH-partition selectivity (Benzoic Acid pKa 4.20 vs Phenol pKa 10.0)', () => {
  const baNeutralAt8 = hhAcidFractionNeutral(8.3, 4.2);
  const phNeutralAt8 = hhAcidFractionNeutral(8.3, 10.0);
  assert.ok(baNeutralAt8 < 0.001, 'Benzoic acid should be >99.9% ionized at pH 8.3 (NaHCO3)');
  assert.ok(phNeutralAt8 > 0.98, 'Phenol should stay >98% neutral in DCM at pH 8.3');
  const anNeutralAt2 = hhBaseFractionNeutral(2.0, 4.6);
  assert.ok(anNeutralAt2 < 0.01, 'Aniline should be >99% protonated anilinium at pH 2.0');
});

// Exp 2: Aspirin stoichiometry
check('Exp 2: Aspirin theoretical yield (2.00 g SA → 2.61 g ASA)', () => {
  const theo = (2.00 / 138.12) * 180.16;
  approx(theo, 2.6087, 0.005);
});

// Exp 3: Acetanilide stoichiometry
check('Exp 3: Acetanilide theoretical yield (5.00 g Aniline → 7.26 g)', () => {
  const theo = (5.00 / 93.13) * 135.17;
  approx(theo, 7.2571, 0.01);
});

// Exp 4: Ethanol mass balance
check('Exp 4: Sucrose fermentation theoretical yield & distillate mass balance', () => {
  const theo = (20.0 / 342.30) * 4 * 46.07;
  approx(theo, 10.767, 0.01);
  // Distillate mass balance: 9.5 mL * 0.822 g/mL * 0.862 w/w = 6.73 g pure EtOH
  const pureEtOH = 9.5 * 0.822 * 0.862;
  approx(pureEtOH, 6.73, 0.05);
  assert.ok(pureEtOH <= theo, 'Recovered pure ethanol must never exceed theoretical yield');
});

// Exp 5: Cannizzaro 2:1 stoichiometry & pKa 4.20 precipitation
check('Exp 5: Cannizzaro 2:1 stoichiometry (5.00 g Benzaldehyde → 2.88 g Benzoic Acid)', () => {
  const theo = ((5.00 / 106.12) / 2) * 122.12;
  approx(theo, 2.8769, 0.01);
  const neutralAt18 = hhAcidFractionNeutral(1.8, 4.2);
  assert.ok(neutralAt18 > 0.995, 'Benzoic acid should be >99.5% neutral/precipitated at pH 1.8');
});

// Exp 6: Benzocaine stoichiometry
check('Exp 6: Benzocaine theoretical yield (1.50 g PABA → 1.81 g)', () => {
  const theo = (1.50 / 137.14) * 165.19;
  approx(theo, 1.8068, 0.01);
});

// Exp 7: Paracetamol stoichiometry
check('Exp 7: Paracetamol theoretical yield (1.50 g p-Aminophenol → 2.08 g)', () => {
  const theo = (1.50 / 109.13) * 151.16;
  approx(theo, 2.0777, 0.01);
});

// Checksum determinism & format
check('All labs: CHK-XXXX-XXXX checksum is deterministic and matches rule regex', () => {
  const c1 = computeChecksum('BENZ-2026-1001|95|100|88');
  const c2 = computeChecksum('BENZ-2026-1001|95|100|88');
  const c3 = computeChecksum('BENZ-2026-1001|96|100|88');
  assert.equal(c1, c2);
  assert.notEqual(c1, c3);
  assert.match(c1, /^CHK-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
});

console.log(`\n=== Chemistry Suite: ${passed} passed, 0 failed ===`);
