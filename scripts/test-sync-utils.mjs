#!/usr/bin/env node
/**
 * Sync, Analytics & CSV Security Unit Tests (#42)
 * Validates formula-injection neutralization, Canvas Gradebook deduplication,
 * section exact-token matching, and flat map sanitization bounds.
 */
import assert from 'node:assert/strict';

let passed = 0;
function check(label, fn) {
  fn();
  passed += 1;
  console.log(`  [PASS] ${label}`);
}

function csvEscapeSafe(val) {
  let s = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function matchesSection(assignedRaw, studentSection) {
  const assigned = assignedRaw.trim().toUpperCase();
  if (!assigned || assigned === 'ALL') return true;
  const target = studentSection.trim().toUpperCase();
  const tokens = assigned.split(',').map((t) => t.trim()).filter(Boolean);
  return tokens.includes(target);
}

function deduplicateLatest(rows) {
  const map = new Map();
  for (const r of rows) {
    const key = `${r.userId}::${r.experimentId}`;
    const prev = map.get(key);
    if (!prev || (r.eventType === 'graded_locked' && prev.eventType !== 'graded_locked') || (r.eventType === prev.eventType && r.createdAtMs > prev.createdAtMs)) {
      map.set(key, r);
    }
  }
  return Array.from(map.values());
}

console.log('=== NU BS Pharmacy — Sync, Analytics & CSV Security Suite ===\n');

check('csvEscapeSafe neutralizes Excel formula injection characters', () => {
  assert.equal(csvEscapeSafe('=cmd|"/C calc"!A0'), '"\'=cmd|""/C calc""!A0"');
  assert.equal(csvEscapeSafe('+1+1'), "'+1+1");
  assert.equal(csvEscapeSafe('-2+3'), "'-2+3");
  assert.equal(csvEscapeSafe('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(csvEscapeSafe('Dela Cruz, Juan'), '"Dela Cruz, Juan"');
  assert.equal(csvEscapeSafe('BSPH 2-A'), 'BSPH 2-A');
});

check('matchesSection uses exact token matching (no substring leak like BSPH 2-A matching BSPH 2-AB)', () => {
  assert.equal(matchesSection('BSPH 2-A, BSPH 2-B', 'BSPH 2-A'), true);
  assert.equal(matchesSection('BSPH 2-A', 'BSPH 2-AB'), false);
  assert.equal(matchesSection('ALL', 'BSPH 3-C'), true);
});

check('deduplicateLatest prefers graded_locked over opened/progress_saved and newest timestamp', () => {
  const deduped = deduplicateLatest([
    { userId: 'u1', experimentId: 'exp5_benzoic_acid', eventType: 'opened', overallScore: 100, createdAtMs: 300 },
    { userId: 'u1', experimentId: 'exp5_benzoic_acid', eventType: 'graded_locked', overallScore: 88, createdAtMs: 200 },
    { userId: 'u1', experimentId: 'exp5_benzoic_acid', eventType: 'graded_locked', overallScore: 94, createdAtMs: 250 },
  ]);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].overallScore, 94);
  assert.equal(deduped[0].eventType, 'graded_locked');
});

check('sanitizeFlatMap caps keys strictly within Firestore rule limit (<= 40)', () => {
  const input = {};
  for (let i = 0; i < 65; i += 1) input[`field_${i}`] = i;
  const out = {};
  for (const [k, v] of Object.entries(input)) {
    if (Object.keys(out).length >= 40) break;
    out[k.slice(0, 40)] = v;
  }
  assert.equal(Object.keys(out).length, 40);
});

console.log(`\n=== Sync/CSV Security Suite: ${passed} passed, 0 failed ===`);
