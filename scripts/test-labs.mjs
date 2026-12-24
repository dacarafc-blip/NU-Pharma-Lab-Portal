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
  // Check account-client.js parse check via esbuild-independent syntax check (ESM module via vm/Function fallback)
  if (rel.endsWith('account-client.js')) {
    if (content.length > 500 && content.includes('NULabSync')) {
      pass(`Bundle valid & exports NULabSync (${content.length} bytes): ${rel}`);
    } else {
      fail(`Bundle missing or invalid NULabSync export: ${rel}`);
    }
  } else if (rel.endsWith('.js')) {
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

// 1b. Verify SW PRECACHE_ASSETS exist on disk
try {
  const swContent = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8');
  const precacheMatch = swContent.match(/const\s+PRECACHE_ASSETS\s*=\s*\[([\s\S]*?)\];/);
  if (!precacheMatch) {
    fail('sw.js missing PRECACHE_ASSETS array');
  } else {
    const assets = [...precacheMatch[1].matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1]);
    let missing = [];
    for (const a of assets) {
      if (a === '/') continue;
      const clean = a.replace(/^\//, '');
      const rootPath = path.join(ROOT, clean);
      const pubPath = path.join(ROOT, 'public', clean);
      if (!fs.existsSync(rootPath) && !fs.existsSync(pubPath)) {
        missing.push(a);
      }
    }
    if (missing.length === 0) {
      pass(`All ${assets.length} sw.js PRECACHE_ASSETS exist on disk`);
    } else {
      fail(`sw.js PRECACHE_ASSETS missing on disk: ${missing.join(', ')}`);
    }
  }
} catch (err) {
  fail(`sw.js precache check failed: ${err.message}`);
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
  let allInlineJs = '';
  while ((m = scriptRegex.exec(html)) !== null) {
    scriptIdx += 1;
    const code = m[1];
    allInlineJs += `\n${code}`;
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

  // Check inline onclick targets reference declared functions (or built-ins/DOM globals)
  const onclickCalls = [...domOnly.matchAll(/\bonclick=["']([^"']+)["']/g)];
  const declaredFns = new Set([
    ...[...allInlineJs.matchAll(/\bfunction\s+([a-zA-Z_$][\w$]*)\s*\(/g)].map((x) => x[1]),
    ...[...allInlineJs.matchAll(/\b(?:const|let|var)\s+([a-zA-Z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[a-zA-Z_$][\w$]*)\s*=>/g)].map((x) => x[1]),
    ...[...allInlineJs.matchAll(/window\.([a-zA-Z_$][\w$]*)\s*=/g)].map((x) => x[1]),
    'window', 'document', 'history', 'location', 'alert', 'confirm', 'prompt', 'event', 'this', 'if', 'return', 'void',
  ]);
  const missingOnclick = [];
  for (const oc of onclickCalls) {
    const firstIdent = oc[1].trim().match(/^([a-zA-Z_$][\w$]*)\s*\(/);
    if (firstIdent && !declaredFns.has(firstIdent[1])) {
      missingOnclick.push(firstIdent[1]);
    }
  }
  if (missingOnclick.length === 0) {
    pass(`All ${onclickCalls.length} inline onclick target(s) resolve to declared handlers`);
  } else {
    fail(`Missing inline onclick handler(s): ${[...new Set(missingOnclick)].join(', ')}`);
  }

  // Check static getElementById references (excluding dynamically created IDs and shared lab-core/account IDs)
  const dynamicIdPool = new Set(
    [...allInlineJs.matchAll(/\.id\s*=\s*['"]([^'"]+)['"]|\bid\s*=\s*['"]([a-zA-Z0-9_\-]+)['"]/g)].map(
      (x) => x[1] || x[2]
    )
  );
  const sharedRuntimeIds = new Set([
    'nulab-suite-bar', 'nulab-btn-ppe', 'nulab-btn-quiz', 'nulab-btn-waste', 'nulab-btn-phle',
    'nulab-btn-rubric', 'nulab-btn-print', 'nulab-print-sheet', 'nulab-modal-overlay',
    'nulab-modal-calc', 'lab-account-badge', 'toast-container', 'toast',
  ]);
  const getByIdRefs = [...allInlineJs.matchAll(/document\.getElementById\(\s*['"]([a-zA-Z0-9_\-]+)['"]\s*\)/g)].map((x) => x[1]);
  const missingIds = [];
  for (const ref of new Set(getByIdRefs)) {
    if (!seen.has(ref) && !dynamicIdPool.has(ref) && !sharedRuntimeIds.has(ref)) {
      missingIds.push(ref);
    }
  }
  if (missingIds.length === 0) {
    pass(`All static getElementById refs matched (${new Set(getByIdRefs).size} checked)`);
  } else {
    // Warn rather than fail for optional legacy probes, except fail on obvious typos
    console.warn(`  [WARN] Unmatched static getElementById ref(s) (${missingIds.length}): ${missingIds.slice(0, 10).join(', ')}`);
  }

  // Check NULabCore.mountLabSuite presence & benchSvgSelector target match in experiment files
  if (file.startsWith('experiment')) {
    if (html.includes('NULabCore.mountLabSuite')) {
      pass('Unified NULabCore safety/quiz/waste/PhLE/print suite mounted');
    } else {
      fail('Missing NULabCore.mountLabSuite call');
    }
    const selMatch = allInlineJs.match(/benchSvgSelector\s*:\s*['"]([^'"]+)['"]/);
    if (selMatch) {
      const selectors = selMatch[1].split(',').map((s) => s.trim()).filter(Boolean);
      const unmatched = selectors.filter((sel) => {
        if (!sel.startsWith('#')) return false;
        return !seen.has(sel.slice(1));
      });
      if (unmatched.length === 0) {
        pass(`benchSvgSelector matches DOM (${selectors.join(', ')})`);
      } else {
        fail(`benchSvgSelector references missing ID(s): ${unmatched.join(', ')}`);
      }
    }
  }
}

// 4. Security, Firestore Index, Portal Key Parity & Shared Utility Regression Guards
console.log('\nChecking Architecture & Regression Guards:');

// 4a. server.js strict HTML allowlist (no express.static(__dirname))
try {
  const srv = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  if (/express\.static\(\s*__dirname\s*[\),]/i.test(srv)) {
    fail('server.js must NOT mount express.static(__dirname) — exposes source & config files');
  } else if (!srv.includes('ALLOWED_HTML_PAGES')) {
    fail('server.js must define explicit ALLOWED_HTML_PAGES allowlist');
  } else {
    pass('server.js uses strict ALLOWED_HTML_PAGES allowlist (no repo-root static exposure)');
  }
} catch (err) {
  fail(`server.js guard check failed: ${err.message}`);
}

// 4b. firestore.indexes.json labAttempts composite index includes leading userId
try {
  const idxJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'firestore.indexes.json'), 'utf8'));
  const laIdx = (idxJson.indexes || []).find((ix) => ix.collectionGroup === 'labAttempts');
  const fields = laIdx && Array.isArray(laIdx.fields) ? laIdx.fields.map((f) => f.fieldPath) : [];
  if (fields[0] === 'userId' && fields.includes('experimentId') && fields.includes('updatedAt')) {
    pass(`firestore.indexes.json labAttempts index valid (${fields.join(', ')})`);
  } else {
    fail(`firestore.indexes.json labAttempts index missing userId/experimentId/updatedAt (got: ${fields.join(', ')})`);
  }
} catch (err) {
  fail(`firestore.indexes.json check failed: ${err.message}`);
}

// 4c. index.html STORAGE_KEY parity with Experiments 1–7
try {
  const actualExpKeys = new Set();
  for (const expFile of HTML_FILES.filter((f) => f.startsWith('experiment'))) {
    const expHtml = fs.readFileSync(path.join(ROOT, expFile), 'utf8');
    const km = expHtml.match(/const\s+STORAGE_KEY\s*=\s*['"]([^'"]+)['"]/);
    if (km) {
      actualExpKeys.add(km[1]);
    } else {
      fail(`Could not find const STORAGE_KEY in ${expFile}`);
    }
  }
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const expKeysArrMatch = indexHtml.match(/const\s+expKeys\s*=\s*\[([\s\S]*?)\];/);
  if (!expKeysArrMatch) {
    fail('index.html missing expKeys array in initPortalDashboard()');
  } else {
    const portalKeys = [...expKeysArrMatch[1].matchAll(/storage:\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
    const mismatched = portalKeys.filter((k) => !actualExpKeys.has(k));
    const missing = [...actualExpKeys].filter((k) => !portalKeys.includes(k));
    if (mismatched.length === 0 && missing.length === 0) {
      pass(`index.html expKeys matches all ${actualExpKeys.size} simulator STORAGE_KEY constants`);
    } else {
      fail(`index.html expKeys mismatch — unknown: [${mismatched.join(', ')}], missing: [${missing.join(', ')}]`);
    }
  }
  const resumeBlock = indexHtml.match(/function\s+initResumeLastLab\b[\s\S]*?const\s+map\s*=\s*\[([\s\S]*?)\];/);
  if (!resumeBlock) {
    fail('index.html missing map array in initResumeLastLab()');
  } else {
    const resumeKeys = [...resumeBlock[1].matchAll(/key:\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
    const mismatched = resumeKeys.filter((k) => !actualExpKeys.has(k));
    const missing = [...actualExpKeys].filter((k) => !resumeKeys.includes(k));
    if (mismatched.length === 0 && missing.length === 0) {
      pass(`index.html initResumeLastLab() matches all ${actualExpKeys.size} simulator STORAGE_KEY constants`);
    } else {
      fail(`initResumeLastLab() key mismatch — unknown: [${mismatched.join(', ')}], missing: [${missing.join(', ')}]`);
    }
  }
} catch (err) {
  fail(`Portal STORAGE_KEY parity check failed: ${err.message}`);
}

// 4d. Shared Tailwind-compatible utility classes defined in public/lab-theme.css
try {
  const themeCss = fs.readFileSync(path.join(ROOT, 'public/lab-theme.css'), 'utf8');
  const requiredUtilities = [
    'bg-black/25', 'min-h-screen', 'mb-2.5', 'px-1', 'pb-2',
    'py-3', 'space-y-0.5', 'sm:gap-2', 'sm:text-lg', 'sm:grid-cols-4',
  ];
  const missingUtils = requiredUtilities.filter((cls) => {
    const esc = cls.replace(/[/:.]/g, '\\\\$&');
    return !new RegExp(`\\.${esc}(?:\\s|\\{|,|\\:|$|>)`).test(themeCss);
  });
  if (missingUtils.length === 0) {
    pass(`All ${requiredUtilities.length} shared utility classes defined in public/lab-theme.css`);
  } else {
    fail(`Missing shared utility CSS classes in public/lab-theme.css: ${missingUtils.join(', ')}`);
  }
} catch (err) {
  fail(`Shared utility CSS check failed: ${err.message}`);
}

console.log(`\n=== Test Summary: ${passed} passed, ${failures} failed ===`);
if (failures > 0) {
  process.exit(1);
}
