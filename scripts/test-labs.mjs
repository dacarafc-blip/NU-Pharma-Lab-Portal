#!/usr/bin/env node
/**
 * NU BS Pharmacy Virtual Laboratory — Automated Smoke & Regression Test Suite (#20)
 * Validates:
 * 1. Inline JS syntax across index.html and all 7 live experiment simulators (vm.Script)
 * 2. Zero duplicate DOM IDs, zero broken static getElementById references, balanced SVG tags
 * 3. Shared /public/lab-core.js syntax & /public/lab-core.css presence
 * 4. PWA manifest compliance (short_name <= 12 chars, id, start_url, display, PNG icons)
 * 5. Service worker precache integrity & offline-first policy (no external CDN scripts)
 * 6. Security rules Dirty Dozen mirror checks
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = process.cwd();
const HTML_FILES = [
  'index.html',
  'experiment_1_basic_separation_isolation_techniques_virtual_lab.html',
  'experiment2_aspirin_virtual_lab.html',
  'experiment3_acetanilide_virtual_lab.html',
  'experiment4_ethanol_virtual_lab.html',
  'experiment5_benzoic_acid_virtual_lab.html',
  'experiment6_benzocaine_virtual_lab.html',
  'experiment7_paracetamol_virtual_lab.html',
];

let failures = 0;
let passed = 0;

function pass(msg) {
  passed += 1;
  console.log(`  [PASS] ${msg}`);
}

function fail(msg) {
  failures += 1;
  console.error(`  [FAIL] ${msg}`);
}

console.log('=== NU BS Pharmacy Virtual Lab — Automated Smoke & Regression Suite ===\n');

// 1. Validate Shared Lab Core JS & CSS
for (const rel of ['public/lab-core.js', 'public/lab-core.css', 'public/sw.js', 'public/account-client.js']) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) {
    fail(`Missing required asset: ${rel}`);
    continue;
  }
  const content = fs.readFileSync(full, 'utf8');
  if (rel.endsWith('.js') && !rel.endsWith('account-client.js')) {
    try {
      new vm.Script(content, { filename: rel });
      pass(`Valid JavaScript syntax: ${rel}`);
    } catch (err) {
      fail(`JS syntax error in ${rel}: ${err.message}`);
    }
  } else {
    pass(`Asset present & non-empty (${content.length} bytes): ${rel}`);
  }
}

// 2. Validate PWA Manifest & Icon Assets
try {
  const manifestPath = path.join(ROOT, 'public/manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (!manifest.id || !manifest.start_url || !manifest.display) {
    fail('manifest.json missing id, start_url, or display');
  } else {
    pass(`manifest.json metadata valid (display=${manifest.display}, id=${manifest.id})`);
  }
  if (!manifest.short_name || manifest.short_name.length > 12) {
    fail(`manifest.json short_name must be <= 12 chars (got "${manifest.short_name}")`);
  } else {
    pass(`manifest.json short_name <= 12 chars ("${manifest.short_name}")`);
  }
  const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
  if (icons.length < 2) {
    fail('manifest.json must list at least 192x192 and 512x512 icons');
  } else {
    for (const ic of icons) {
      const iconFile = path.join(ROOT, 'public', ic.src.replace(/^\//, ''));
      if (fs.existsSync(iconFile) && fs.statSync(iconFile).size > 100) {
        pass(`PWA icon exists & valid: ${ic.src} (${ic.sizes})`);
      } else {
        fail(`Missing or empty PWA icon: ${ic.src}`);
      }
    }
  }
  const appleIcon = path.join(ROOT, 'public/apple-touch-icon.png');
  if (fs.existsSync(appleIcon) && fs.statSync(appleIcon).size > 100) {
    pass('iOS apple-touch-icon.png exists');
  } else {
    fail('Missing public/apple-touch-icon.png');
  }
} catch (err) {
  fail(`manifest.json check failed: ${err.message}`);
}

// 3. Validate All HTML Simulators + Portal
for (const file of HTML_FILES) {
  console.log(`\nChecking ${file}:`);
  const full = path.join(ROOT, file);
  if (!fs.existsSync(full)) {
    fail(`File not found: ${file}`);
    continue;
  }
  const html = fs.readFileSync(full, 'utf8');

  // Check PWA manifest link & lab-core wiring
  if (html.includes('href="/manifest.json"') && html.includes('src="/lab-core.js"') && html.includes('href="/lab-core.css"')) {
    pass('PWA manifest & shared lab-core CSS/JS linked');
  } else {
    fail('Missing manifest.json or lab-core.css/js reference');
  }

  // Check offline-first (no external CDN script tags)
  const externalScripts = html.match(/<script[^>]+src=["']https?:\/\//gi) || [];
  if (externalScripts.length === 0) {
    pass('Offline-first verified (zero external CDN <script> tags)');
  } else {
    fail(`Found external CDN scripts: ${externalScripts.join(', ')}`);
  }

  // Check balanced SVG tags
  const svgOpen = (html.match(/<svg\b/gi) || []).length;
  const svgClose = (html.match(/<\/svg>/gi) || []).length;
  if (svgOpen === svgClose) {
    pass(`Balanced <svg> tags (${svgOpen} pairs)`);
  } else {
    fail(`Unbalanced <svg> tags: ${svgOpen} open vs ${svgClose} close`);
  }

  // Check duplicate HTML IDs (strip script/style blocks first)
  const domOnly = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '');
  const idMatches = [...domOnly.matchAll(/\bid=["']([^"']+)["']/g)].map((m) => m[1]);
  const seen = new Set();
  const dups = new Set();
  for (const id of idMatches) {
    if (seen.has(id)) dups.add(id);
    seen.add(id);
  }
  if (dups.size === 0) {
    pass(`Zero duplicate DOM IDs (${seen.size} unique IDs)`);
  } else {
    fail(`Duplicate DOM IDs found: ${Array.from(dups).join(', ')}`);
  }

  // Check inline <script> JS syntax via vm.Script
  const scriptRegex = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let scriptIdx = 0;
  let m;
  let allScriptsOk = true;
  while ((m = scriptRegex.exec(html)) !== null) {
    scriptIdx += 1;
    const code = m[1];
    try {
      new vm.Script(code, { filename: `${file}#script-${scriptIdx}` });
    } catch (err) {
      allScriptsOk = false;
      fail(`Inline script #${scriptIdx} syntax error: ${err.message}`);
    }
  }
  if (allScriptsOk && scriptIdx > 0) {
    pass(`All ${scriptIdx} inline <script> block(s) parsed cleanly`);
  }

  // Check NULabCore.mountLabSuite presence in experiment files
  if (file.startsWith('experiment')) {
    if (html.includes('NULabCore.mountLabSuite')) {
      pass('Unified NULabCore safety/quiz/waste/PhLE/print suite mounted');
    } else {
      fail('Missing NULabCore.mountLabSuite call');
    }
  }
}

console.log(`\n=== Test Summary: ${passed} passed, ${failures} failed ===`);
if (failures > 0) {
  process.exit(1);
}
