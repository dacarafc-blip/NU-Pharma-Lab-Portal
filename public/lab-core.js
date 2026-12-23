/* ==========================================================================
   NU BS Pharmacy Virtual Laboratory — Shared Core Engine (lab-core.js)
   Provides:
   - PWA Service Worker Registration, In-App Install Prompt & Offline Indicator (#15)
   - Interactive PPE & GHS/PDEA Safety Inspection Gate (#4)
   - Pre-Lab Readiness Mini-Quiz Gate (#6)
   - DENR DAO 2013-22 Chemical Waste Segregation Station (#5)
   - Post-Lab Technique Mistake Audit & PhLE Board-Style Practice + Rubric (#7, #8)
   - Mobile Bench Zoom, Tap-to-Transfer & Color-Blind Safe Accessibility (#16, #17)
   - Cross-Device Cloud State Resume Helper & Instructor Policy Enforcement (#10, #14)
   - Official NU Pharmacy Print / PDF Report Header & Signature Generator (#18)
   - Shared WebAudio Tone Generator & Keyboard Escape/Focus Management (#17, #19)
   ========================================================================== */
(function (global) {
  'use strict';

  let deferredInstallPrompt = null;
  let isAppInstalled = false;

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // -------------------------------------------------------------------------
  // 1. SHARED WEB AUDIO SYNTHESIZER (#19)
  // -------------------------------------------------------------------------
  let sharedAudioCtx = null;
  function playTone(type) {
    try {
      if (!sharedAudioCtx) {
        const Ctx = global.AudioContext || global.webkitAudioContext;
        if (!Ctx) return;
        sharedAudioCtx = new Ctx();
      }
      if (sharedAudioCtx.state === 'suspended') sharedAudioCtx.resume();
      const osc = sharedAudioCtx.createOscillator();
      const gain = sharedAudioCtx.createGain();
      osc.connect(gain);
      gain.connect(sharedAudioCtx.destination);
      const now = sharedAudioCtx.currentTime;
      if (type === 'ok' || type === 'chime') {
        osc.frequency.setValueAtTime(523.25, now);
        osc.frequency.setValueAtTime(659.25, now + 0.08);
        gain.gain.setValueAtTime(0.055, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        osc.start(now);
        osc.stop(now + 0.23);
      } else if (type === 'warn' || type === 'alert') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(195, now);
        osc.frequency.setValueAtTime(155, now + 0.1);
        gain.gain.setValueAtTime(0.055, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        osc.start(now);
        osc.stop(now + 0.25);
      } else {
        osc.frequency.setValueAtTime(600, now);
        osc.frequency.exponentialRampToValueAtTime(840, now + 0.07);
        gain.gain.setValueAtTime(0.045, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
        osc.start(now);
        osc.stop(now + 0.09);
      }
    } catch (_) {}
  }

  // -------------------------------------------------------------------------
  // 2. PWA SERVICE WORKER, INSTALL PROMPT & OFFLINE INDICATOR (#15)
  // -------------------------------------------------------------------------
  function initPWA() {
    isAppInstalled =
      (global.matchMedia && global.matchMedia('(display-mode: standalone)').matches) ||
      global.navigator.standalone === true;

    // Register Service Worker
    if ('serviceWorker' in navigator) {
      global.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js').catch(() => {});
      });
    }

    // Offline indicator banner
    let offlineEl = document.getElementById('nulab-offline-banner');
    if (!offlineEl) {
      offlineEl = document.createElement('div');
      offlineEl.id = 'nulab-offline-banner';
      offlineEl.className = 'nulab-offline-banner hidden';
      offlineEl.setAttribute('role', 'status');
      offlineEl.textContent = 'Offline Mode — Cached simulators active. Cloud sync resumes when online.';
      document.body.appendChild(offlineEl);
    }
    const updateOnlineUI = () => {
      if (!offlineEl) return;
      offlineEl.classList.toggle('hidden', navigator.onLine);
    };
    global.addEventListener('online', updateOnlineUI);
    global.addEventListener('offline', updateOnlineUI);
    updateOnlineUI();

    // iOS Safari Guide Modal
    let iosModal = document.getElementById('nulab-ios-install-modal');
    if (!iosModal) {
      iosModal = document.createElement('div');
      iosModal.id = 'nulab-ios-install-modal';
      iosModal.className = 'nulab-modal-backdrop hidden';
      iosModal.setAttribute('role', 'dialog');
      iosModal.setAttribute('aria-modal', 'true');
      iosModal.innerHTML = `
        <div class="nulab-modal-card" style="max-width:26rem;">
          <div class="nulab-modal-head">
            <div>
              <div class="nulab-kicker">Offline Mobile Lab</div>
              <h3>Install on iPhone / iPad</h3>
            </div>
            <button type="button" class="nulab-btn" onclick="document.getElementById('nulab-ios-install-modal').classList.add('hidden')">Close</button>
          </div>
          <div style="padding-top:0.85rem;font-size:13px;color:#334155;line-height:1.6;">
            <p style="margin:0 0 0.5rem;">1. Tap the <strong>Share</strong> icon in Safari's bottom toolbar.</p>
            <p style="margin:0 0 0.75rem;">2. Scroll down and tap <strong>Add to Home Screen</strong> to launch NU PharmLab offline.</p>
          </div>
        </div>
      `;
      document.body.appendChild(iosModal);
    }

    const isIOS = /iphone|ipad|ipod/.test(navigator.userAgent.toLowerCase());

    const syncInstallButtons = () => {
      document.querySelectorAll('[data-pwa-install-btn]').forEach((btn) => {
        if (isAppInstalled) {
          btn.classList.add('hidden');
          return;
        }
        if (deferredInstallPrompt || isIOS) {
          btn.classList.remove('hidden');
          btn.textContent = isIOS ? 'Install on iOS' : 'Install Offline App';
        } else {
          btn.classList.add('hidden');
        }
      });
    };

    global.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      syncInstallButtons();
    });

    global.addEventListener('appinstalled', () => {
      isAppInstalled = true;
      deferredInstallPrompt = null;
      syncInstallButtons();
    });

    document.addEventListener('click', async (ev) => {
      const btn = ev.target && ev.target.closest ? ev.target.closest('[data-pwa-install-btn]') : null;
      if (!btn) return;
      if (deferredInstallPrompt) {
        await deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        if (choice && choice.outcome === 'accepted') {
          isAppInstalled = true;
          deferredInstallPrompt = null;
          syncInstallButtons();
        }
      } else if (isIOS) {
        iosModal.classList.remove('hidden');
      }
    });

    syncInstallButtons();
  }

  // -------------------------------------------------------------------------
  // 2b. SERVICE WORKER UPDATE BANNER (#20)
  // -------------------------------------------------------------------------
  function initSwUpdateListener() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.addEventListener('message', (ev) => {
      if (!ev.data || ev.data.type !== 'SW_UPDATED') return;
      let banner = document.getElementById('nulab-update-banner');
      if (!banner) {
        banner = document.createElement('div');
        banner.id = 'nulab-update-banner';
        banner.className = 'nulab-update-banner no-print';
        banner.setAttribute('role', 'status');
        banner.innerHTML = `<span>New lab update ready</span><button type="button" class="nulab-btn nulab-btn-primary" style="min-height:28px;padding:3px 9px;font-size:11px;" id="nulab-sw-reload-btn">Reload</button>`;
        document.body.appendChild(banner);
        document.getElementById('nulab-sw-reload-btn')?.addEventListener('click', () => {
          global.location.reload();
        });
      }
      banner.classList.remove('hidden');
    });
  }

  // -------------------------------------------------------------------------
  // 3. UNIFIED SVG POINTER DRAG + TAP-ASSIST & A11Y HELPERS (#12, #13)
  // -------------------------------------------------------------------------
  function enhanceSvgA11y(svgEl) {
    if (!svgEl || !svgEl.querySelectorAll) return;
    svgEl.querySelectorAll('.svg-draggable, [data-svg-action], [data-drag-item]').forEach((el) => {
      if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0');
      if (!el.hasAttribute('role')) el.setAttribute('role', 'button');
      if (!el.dataset.nuA11yBound) {
        el.dataset.nuA11yBound = '1';
        el.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
          }
        });
      }
    });
  }

  function attachSvgDrag(opts) {
    const el = typeof opts.element === 'string' ? document.querySelector(opts.element) : opts.element;
    const svg = typeof opts.svg === 'string' ? document.querySelector(opts.svg) : opts.svg;
    if (!el || !svg) return;
    el.style.touchAction = 'none';
    el.style.cursor = 'grab';
    enhanceSvgA11y(svg);

    let dragging = false;
    let startPt = { x: 0, y: 0 };
    let grabOffset = { x: 0, y: 0 };

    const clientToSvg = (cx, cy) => {
      const pt = svg.createSVGPoint();
      pt.x = cx;
      pt.y = cy;
      const ctm = svg.getScreenCTM();
      return ctm ? pt.matrixTransform(ctm.inverse()) : { x: cx, y: cy };
    };

    const snapBack = () => {
      if (typeof opts.onReset === 'function') opts.onReset();
      else el.setAttribute('transform', opts.homeTransform || '');
    };

    el.addEventListener('pointerdown', (ev) => {
      dragging = true;
      el.style.cursor = 'grabbing';
      startPt = clientToSvg(ev.clientX, ev.clientY);
      grabOffset = { x: opts.offsetX || 0, y: opts.offsetY || 0 };
      if (el.setPointerCapture) {
        try { el.setPointerCapture(ev.pointerId); } catch (_) {}
      }
      if (typeof opts.onStart === 'function') opts.onStart(startPt, ev);
    });

    el.addEventListener('pointermove', (ev) => {
      if (!dragging) return;
      const cur = clientToSvg(ev.clientX, ev.clientY);
      const dx = cur.x - startPt.x + grabOffset.x;
      const dy = cur.y - startPt.y + grabOffset.y;
      if (typeof opts.onMove === 'function') opts.onMove(dx, dy, cur, ev);
      else el.setAttribute('transform', `translate(${dx.toFixed(1)}, ${dy.toFixed(1)})`);
    });

    const endDrag = (ev, cancelled) => {
      if (!dragging) return;
      dragging = false;
      el.style.cursor = 'grab';
      if (cancelled) {
        snapBack();
        return;
      }
      const cur = clientToSvg(ev.clientX, ev.clientY);
      let handled = false;
      if (typeof opts.onDrop === 'function') handled = Boolean(opts.onDrop(cur, ev));
      if (!handled) snapBack();
    };

    el.addEventListener('pointerup', (ev) => endDrag(ev, false));
    el.addEventListener('pointercancel', (ev) => endDrag(ev, true));
  }

  // -------------------------------------------------------------------------
  // 4. GLOBAL WCAG KEYBOARD ESCAPE, FOCUS TRAP & ARIA-LIVE TOASTS (#13)
  // -------------------------------------------------------------------------
  let lastModalOpener = null;
  function initKeyboardAccessibility() {
    const tc = document.getElementById('toast-container');
    if (tc && !tc.getAttribute('aria-live')) tc.setAttribute('aria-live', 'polite');

    document.addEventListener('focusin', (ev) => {
      const target = ev.target;
      if (!target || !target.closest) return;
      if (!target.closest('.modal-backdrop, .nulab-modal-backdrop, [role="dialog"]')) {
        lastModalOpener = target;
      }
    });

    document.addEventListener('keydown', (ev) => {
      const openModals = document.querySelectorAll(
        '.modal-backdrop:not(.hidden), .nulab-modal-backdrop:not(.hidden), [role="dialog"]:not(.hidden)'
      );
      if (openModals.length === 0) return;
      const top = openModals[openModals.length - 1];

      if (ev.key === 'Escape') {
        top.classList.add('hidden');
        if (lastModalOpener && typeof lastModalOpener.focus === 'function') {
          try { lastModalOpener.focus(); } catch (_) {}
        }
        return;
      }

      if (ev.key === 'Tab') {
        const focusables = [...top.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (ev.shiftKey && document.activeElement === first) {
          ev.preventDefault();
          last.focus();
        } else if (!ev.shiftKey && document.activeElement === last) {
          ev.preventDefault();
          first.focus();
        }
      }
    });
  }

  // -------------------------------------------------------------------------
  // 5. UNIFIED LAB SUITE (PPE, QUIZ, WASTE, AUDIT, PhLE, CALC, ZOOM, PRINT)
  // -------------------------------------------------------------------------
  function mountLabSuite(config) {
    if (!config || !config.experimentId) return null;
    const storageKey = `nu_lab_suite_${config.experimentId}_v1`;
    let suiteState = {
      ppe: { gown: false, goggles: false, gloves: false, sds: false },
      ppeWarnedInGraded: false,
      wasteWarnedInGraded: false,
      preQuizScore: null,
      preQuizAnswers: {},
      wasteSorted: {},
      wasteErrors: 0,
      phleAnswers: {},
      rubricAnswer: '',
      rubricScore: null,
      cbSafe: false,
      tapAssist: false,
      benchZoom: 100
    };
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) suiteState = Object.assign(suiteState, JSON.parse(raw));
    } catch (_) {}

    const saveSuite = () => {
      try {
        localStorage.setItem(storageKey, JSON.stringify(suiteState));
      } catch (_) {}
    };

    const isPpeDone = () =>
      Boolean(suiteState.ppe.gown && suiteState.ppe.goggles && suiteState.ppe.gloves && suiteState.ppe.sds);
    const wasteItems = config.wasteItems || [];
    const isWasteDone = () =>
      wasteItems.length > 0 && wasteItems.every((w) => suiteState.wasteSorted[w.id] === w.correctBin);
    const preQuiz = config.preQuiz || [];
    const phleItems = config.phleQuestions || [];

    // Soft-gate helpers (#15): one-time -5% safety deduction + warning in Graded Mode
    const requirePpe = (onWarn) => {
      if (isPpeDone()) return true;
      const msg = 'PPE & Safety Gate incomplete! Complete gown, goggles, gloves, and GHS brief.';
      if (!suiteState.ppeWarnedInGraded) {
        suiteState.ppeWarnedInGraded = true;
        saveSuite();
        if (typeof config.onSafetyDeduction === 'function') {
          config.onSafetyDeduction(5, 'Initiated wet-bench step before completing PPE & GHS Safety Gate.');
        }
      }
      if (typeof onWarn === 'function') onWarn(msg);
      else if (typeof config.notify === 'function') config.notify(`${msg} (-5% safety soft-gate applied once).`, 'warn');
      return false;
    };

    const requireWaste = (onWarn) => {
      if (isWasteDone()) return true;
      const msg = 'DENR DAO 2013-22 Waste Segregation incomplete!';
      if (!suiteState.wasteWarnedInGraded) {
        suiteState.wasteWarnedInGraded = true;
        saveSuite();
        if (typeof config.onSafetyDeduction === 'function') {
          config.onSafetyDeduction(5, 'Finalized submission before completing DENR waste segregation.');
        }
      }
      if (typeof onWarn === 'function') onWarn(msg);
      else if (typeof config.notify === 'function') config.notify(`${msg} (-5% safety soft-gate applied once).`, 'warn');
      return false;
    };

    // Apply persisted Color-Blind & High-Contrast mode
    if (suiteState.cbSafe) document.body.classList.add('cb-safe');
    try {
      if (localStorage.getItem('nu_high_contrast_v1') === '1') document.body.classList.add('nu-high-contrast');
    } catch (_) {}

    // Mount Policy Notice Bar (#14)
    const policyBar = document.createElement('div');
    policyBar.id = 'nulab-policy-bar';
    policyBar.className = 'nulab-policy-bar hidden no-print';

    // Mount Suite Toolbar right below header
    const bar = document.createElement('div');
    bar.id = 'nulab-suite-bar';
    bar.className = 'nulab-suite-bar no-print';
    bar.setAttribute('aria-label', 'Laboratory Safety, Assessment, and Accessibility Controls');
    bar.innerHTML = `
      <div class="nulab-suite-group">
        <button id="nulab-btn-ppe" type="button" class="nulab-btn">PPE &amp; Safety Gate</button>
        <button id="nulab-btn-prequiz" type="button" class="nulab-btn">Pre-Lab Quiz</button>
        <button id="nulab-btn-waste" type="button" class="nulab-btn">DENR Waste Station</button>
        <button id="nulab-btn-audit" type="button" class="nulab-btn">Technique Audit &amp; PhLE</button>
        <button id="nulab-btn-calc" type="button" class="nulab-btn" title="Open Molarity, % Yield, H-H pH & Reagent MW Reference">🧮 Lab Calc &amp; MW</button>
      </div>
      <div class="nulab-suite-group">
        <button id="nulab-btn-resume" type="button" class="nulab-btn" title="Restore saved cloud bench snapshot from another device">Resume Cloud State</button>
        <button id="nulab-btn-zoom" type="button" class="nulab-btn" title="Adjust workbench zoom for touch screens">Zoom: 100%</button>
        <button id="nulab-btn-cb" type="button" class="nulab-btn" title="Toggle color-blind safe high-contrast labels">Color-Blind Mode</button>
        <button id="nulab-btn-print" type="button" class="nulab-btn nulab-btn-navy">Print / PDF Report</button>
        <button type="button" data-pwa-install-btn class="nulab-btn nulab-btn-primary hidden">Install Offline App</button>
      </div>
    `;

    // Mount Formal Academic Print Sheet (#18)
    const printSheet = document.createElement('div');
    printSheet.id = 'nulab-print-sheet';
    printSheet.className = 'nulab-print-sheet';

    const anchor = config.mountAfterSelector
      ? document.querySelector(config.mountAfterSelector)
      : document.querySelector('header');
    if (anchor && anchor.parentNode) {
      anchor.parentNode.insertBefore(printSheet, anchor.nextSibling);
      anchor.parentNode.insertBefore(policyBar, printSheet.nextSibling);
      anchor.parentNode.insertBefore(bar, policyBar.nextSibling);
    } else {
      document.body.prepend(bar);
      document.body.prepend(policyBar);
      document.body.prepend(printSheet);
    }

    // Mount Shared Modal Container
    const modal = document.createElement('div');
    modal.id = 'nulab-suite-modal';
    modal.className = 'nulab-modal-backdrop hidden';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.innerHTML = `<div id="nulab-suite-modal-card" class="nulab-modal-card"></div>`;
    modal.addEventListener('click', (ev) => {
      if (ev.target === modal) modal.classList.add('hidden');
    });
    document.body.appendChild(modal);

    const openSuiteModal = (kicker, title, bodyHtml) => {
      const card = document.getElementById('nulab-suite-modal-card');
      if (!card) return;
      card.innerHTML = `
        <div class="nulab-modal-head">
          <div>
            <div class="nulab-kicker">${escapeHtml(kicker)}</div>
            <h3>${escapeHtml(title)}</h3>
          </div>
          <button type="button" class="nulab-btn" id="nulab-modal-close-btn">Close</button>
        </div>
        <div id="nulab-suite-modal-body" style="padding-top:0.9rem;">${bodyHtml}</div>
      `;
      const closeBtn = document.getElementById('nulab-modal-close-btn');
      if (closeBtn) closeBtn.onclick = () => modal.classList.add('hidden');
      modal.classList.remove('hidden');
      if (closeBtn) closeBtn.focus();
    };

    const updateToolbarLabels = () => {
      const bPpe = document.getElementById('nulab-btn-ppe');
      const bQuiz = document.getElementById('nulab-btn-prequiz');
      const bWaste = document.getElementById('nulab-btn-waste');
      const bZoom = document.getElementById('nulab-btn-zoom');
      const bCb = document.getElementById('nulab-btn-cb');
      if (bPpe) {
        const ok = isPpeDone();
        bPpe.textContent = ok ? 'PPE Ready ✓' : 'PPE & Safety Gate';
        bPpe.className = ok ? 'nulab-btn nulab-btn-done' : 'nulab-btn nulab-btn-warn';
      }
      if (bQuiz) {
        const done = suiteState.preQuizScore !== null;
        bQuiz.textContent = done ? `Pre-Lab Quiz (${suiteState.preQuizScore}/${preQuiz.length})` : 'Pre-Lab Quiz';
        bQuiz.className = done && suiteState.preQuizScore >= Math.ceil(preQuiz.length * 0.75)
          ? 'nulab-btn nulab-btn-done'
          : 'nulab-btn';
      }
      if (bWaste) {
        const ok = isWasteDone();
        bWaste.textContent = ok ? 'Waste Segregated ✓' : 'DENR Waste Station';
        bWaste.className = ok ? 'nulab-btn nulab-btn-done' : 'nulab-btn';
      }
      if (bZoom) bZoom.textContent = `Zoom: ${suiteState.benchZoom}%`;
      if (bCb) {
        bCb.textContent = suiteState.cbSafe ? 'Color-Blind: ON' : 'Color-Blind Mode';
        bCb.className = suiteState.cbSafe ? 'nulab-btn nulab-btn-done' : 'nulab-btn';
      }
    };

    // --- Modal 1: PPE & GHS/PDEA Safety Inspection Gate (#4) ---
    const renderPpeModal = () => {
      const items = [
        { key: 'gown', title: 'Buttoned White Lab Gown', desc: 'Protects skin and clothing from corrosive acids, phenols, and aniline splashes.' },
        { key: 'goggles', title: 'ANSI Z87.1 Chemical Splash Goggles', desc: 'Mandatory indirect-vent eye protection during solvent transfers and reflux.' },
        { key: 'gloves', title: 'Nitrile Chemical-Resistant Gloves', desc: 'Prevents dermal absorption of aromatic amines (aniline) and halogenated solvents.' },
        { key: 'sds', title: 'GHS / PDEA Reagent Brief Acknowledged', desc: config.sdsSummary || 'Verified hazard pictograms, fume hood ventilation, and RA 9165 precursor logging.' }
      ];
      const cards = items
        .map(
          (it) => `
          <button type="button" data-ppe-key="${it.key}" class="nulab-check-card ${suiteState.ppe[it.key] ? 'checked' : ''}">
            <span style="font-size:16px;font-weight:800;color:${suiteState.ppe[it.key] ? '#059669' : '#64748B'};">${suiteState.ppe[it.key] ? '✓' : '○'}</span>
            <span>
              <div style="font-size:12.5px;font-weight:800;color:#0F172A;">${escapeHtml(it.title)}</div>
              <div style="font-size:11.5px;color:#475569;margin-top:2px;line-height:1.45;">${escapeHtml(it.desc)}</div>
            </span>
          </button>
        `
        )
        .join('');
      const body = `
        <p style="margin:0 0 0.85rem;font-size:12.5px;color:#334155;">Equip all mandatory Personal Protective Equipment and confirm reagent hazard protocols before wet-bench handling.</p>
        <div class="nulab-grid-2">${cards}</div>
        <div style="margin-top:0.9rem;display:flex;justify-content:space-between;align-items:center;gap:0.5rem;">
          <span style="font-size:12px;font-weight:700;color:${isPpeDone() ? '#065F46' : '#92400E'};">
            ${isPpeDone() ? '✓ All PPE & safety checks verified — Bench Cleared!' : 'Select all 4 safety items to clear the PPE inspection.'}
          </span>
          <button type="button" id="nulab-ppe-equip-all" class="nulab-btn nulab-btn-primary">Equip All Mandatory PPE</button>
        </div>
      `;
      openSuiteModal('Mandatory Pre-Lab Safety Check', 'PPE & GHS / PDEA Inspection Gate', body);
      document.querySelectorAll('[data-ppe-key]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const k = btn.getAttribute('data-ppe-key');
          suiteState.ppe[k] = !suiteState.ppe[k];
          playTone(suiteState.ppe[k] ? 'ok' : 'click');
          saveSuite();
          updateToolbarLabels();
          renderPpeModal();
        });
      });
      const eqAll = document.getElementById('nulab-ppe-equip-all');
      if (eqAll) {
        eqAll.onclick = () => {
          suiteState.ppe = { gown: true, goggles: true, gloves: true, sds: true };
          playTone('ok');
          saveSuite();
          updateToolbarLabels();
          renderPpeModal();
        };
      }
    };

    // --- Modal 2: Pre-Lab Readiness Mini-Quiz (#6) ---
    const renderPreQuizModal = () => {
      if (preQuiz.length === 0) return;
      const html = preQuiz
        .map((q, idx) => {
          const chosen = suiteState.preQuizAnswers[idx];
          const opts = q.options
            .map((opt, oi) => {
              let cls = 'nulab-option-btn';
              if (chosen !== undefined) {
                if (oi === q.answer) cls += ' opt-correct';
                else if (oi === chosen) cls += ' opt-wrong';
              }
              return `<button type="button" class="${cls}" data-pq="${idx}" data-opt="${oi}">${String.fromCharCode(65 + oi)}. ${escapeHtml(opt)}</button>`;
            })
            .join('');
          const rationale =
            chosen !== undefined
              ? `<div style="margin-top:0.45rem;font-size:11.5px;color:#334155;background:#F8FAFC;padding:0.5rem 0.65rem;border-radius:8px;border:1px solid #E2E8F0;"><strong>Rationale:</strong> ${escapeHtml(q.rationale)}</div>`
              : '';
          return `
            <div style="border:1px solid #E2E8F0;border-radius:12px;padding:0.8rem;margin-bottom:0.75rem;">
              <div style="font-size:12.5px;font-weight:800;color:#0F172A;">Q${idx + 1}. ${escapeHtml(q.q)}</div>
              <div>${opts}</div>
              ${rationale}
            </div>
          `;
        })
        .join('');
      const answeredCount = Object.keys(suiteState.preQuizAnswers).length;
      const correctCount = preQuiz.reduce((acc, q, i) => acc + (suiteState.preQuizAnswers[i] === q.answer ? 1 : 0), 0);
      openSuiteModal(
        'Pre-Lab Conceptual Readiness',
        `${config.shortTitle || 'Experiment'} — Pre-Lab Mini-Quiz`,
        `${html}
         <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;font-weight:700;color:#0F172A;">
           <span>Score: ${correctCount} / ${preQuiz.length} (${answeredCount}/${preQuiz.length} answered)</span>
           <button type="button" id="nulab-pq-reset" class="nulab-btn">Retake Quiz</button>
         </div>`
      );
      document.querySelectorAll('[data-pq]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const qi = Number(btn.getAttribute('data-pq'));
          const oi = Number(btn.getAttribute('data-opt'));
          suiteState.preQuizAnswers[qi] = oi;
          const sc = preQuiz.reduce((acc, q, i) => acc + (suiteState.preQuizAnswers[i] === q.answer ? 1 : 0), 0);
          suiteState.preQuizScore = sc;
          playTone(oi === preQuiz[qi].answer ? 'ok' : 'warn');
          saveSuite();
          updateToolbarLabels();
          renderPreQuizModal();
        });
      });
      const rBtn = document.getElementById('nulab-pq-reset');
      if (rBtn) {
        rBtn.onclick = () => {
          suiteState.preQuizAnswers = {};
          suiteState.preQuizScore = null;
          saveSuite();
          updateToolbarLabels();
          renderPreQuizModal();
        };
      }
    };

    // --- Modal 3: DENR DAO 2013-22 Waste Segregation Station (#5) ---
    const renderWasteModal = () => {
      const bins = [
        { id: 'halogenated', label: 'Halogenated Organic (DCM / CHCl₃)' },
        { id: 'non_halogenated', label: 'Non-Halogenated Organic (Ethanol / Pet. Ether)' },
        { id: 'aqueous_acid_base', label: 'Aqueous Acid / Base Filtrates' },
        { id: 'solid_contaminated', label: 'Solid Contaminated (Silica / Filter Paper / Drying Salt)' }
      ];
      const rows = wasteItems
        .map((item) => {
          const picked = suiteState.wasteSorted[item.id];
          const isOk = picked === item.correctBin;
          const btnRow = bins
            .map((b) => {
              const active = picked === b.id;
              const style = active
                ? isOk
                  ? 'background:#ECFDF5;border-color:#10B981;color:#065F46;'
                  : 'background:#FEF2F2;border-color:#EF4444;color:#991B1B;'
                : '';
              return `<button type="button" class="nulab-btn" style="font-size:11px;min-height:32px;${style}" data-waste-item="${item.id}" data-waste-bin="${b.id}">${escapeHtml(b.label)}</button>`;
            })
            .join('');
          return `
            <div style="border:1px solid #E2E8F0;border-radius:12px;padding:0.75rem;margin-bottom:0.7rem;background:${isOk ? '#F0FDFA' : '#FFFFFF'};">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;">
                <strong style="font-size:12.5px;color:#0F172A;">${escapeHtml(item.label)}</strong>
                <span style="font-size:11px;font-weight:700;color:${isOk ? '#065F46' : (picked ? '#991B1B' : '#64748B')};">
                  ${isOk ? '✓ Segregated Correctly' : (picked ? '✖ Wrong Carboy — Retry' : 'Pending Disposal')}
                </span>
              </div>
              <div style="font-size:11.5px;color:#475569;margin:3px 0 8px;">${escapeHtml(item.hint || '')}</div>
              <div style="display:flex;flex-wrap:wrap;gap:0.4rem;">${btnRow}</div>
            </div>
          `;
        })
        .join('');
      openSuiteModal(
        'DENR DAO 2013-22 Hazardous Waste Compliance',
        'Chemical Waste Segregation Station',
        `<p style="margin:0 0 0.8rem;font-size:12.5px;color:#334155;">Route every waste stream from this experiment into the correct labeled laboratory carboy before finalizing your report.</p>
         ${rows}
         <div style="font-size:12px;font-weight:700;color:${isWasteDone() ? '#065F46' : '#475569'};">
           ${isWasteDone() ? '✓ All chemical waste streams properly segregated per DENR DAO 2013-22!' : `Incorrect attempts: ${suiteState.wasteErrors}`}
         </div>`
      );
      document.querySelectorAll('[data-waste-item]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const itemId = btn.getAttribute('data-waste-item');
          const binId = btn.getAttribute('data-waste-bin');
          const item = wasteItems.find((w) => w.id === itemId);
          if (!item) return;
          suiteState.wasteSorted[itemId] = binId;
          if (binId === item.correctBin) {
            playTone('ok');
          } else {
            suiteState.wasteErrors += 1;
            playTone('warn');
            if (typeof config.onSafetyDeduction === 'function') {
              config.onSafetyDeduction(3, `Misrouted ${item.label} into wrong waste carboy.`);
            }
          }
          saveSuite();
          updateToolbarLabels();
          renderWasteModal();
        });
      });
    };

    // --- Modal 4: Technique Mistake Audit + PhLE Board Practice + Auto-Rubric (#7, #8) ---
    const renderAuditAndPhleModal = () => {
      const deductions = typeof config.getDeductions === 'function' ? config.getDeductions() : [];
      const auditHtml =
        deductions.length === 0
          ? `<div style="padding:0.75rem;border-radius:10px;background:#ECFDF5;border:1px solid #A7F3D0;color:#065F46;font-size:12.5px;font-weight:700;">✓ Zero procedural or safety deductions recorded so far — exemplary wet-lab technique!</div>`
          : `<ul style="margin:0;padding-left:1.2rem;font-size:12px;color:#991B1B;line-height:1.6;">${deductions
              .map((d) => `<li><strong>${escapeHtml(d)}</strong></li>`)
              .join('')}</ul>`;

      const phleHtml = phleItems
        .map((q, idx) => {
          const chosen = suiteState.phleAnswers[idx];
          const opts = q.options
            .map((opt, oi) => {
              let cls = 'nulab-option-btn';
              if (chosen !== undefined) {
                if (oi === q.answer) cls += ' opt-correct';
                else if (oi === chosen) cls += ' opt-wrong';
              }
              return `<button type="button" class="${cls}" data-phle="${idx}" data-opt="${oi}">${String.fromCharCode(65 + oi)}. ${escapeHtml(opt)}</button>`;
            })
            .join('');
          const rat =
            chosen !== undefined
              ? `<div style="margin-top:0.4rem;font-size:11.5px;color:#334155;background:#F8FAFC;padding:0.45rem 0.65rem;border-radius:8px;border:1px solid #E2E8F0;"><strong>PhLE Pearl:</strong> ${escapeHtml(q.rationale)}</div>`
              : '';
          return `
            <div style="border:1px solid #E2E8F0;border-radius:12px;padding:0.75rem;margin-bottom:0.65rem;">
              <div style="font-size:12.5px;font-weight:800;color:#0F172A;">PhLE #${idx + 1}. ${escapeHtml(q.q)}</div>
              <div>${opts}</div>
              ${rat}
            </div>
          `;
        })
        .join('');

      const phleCorrect = phleItems.reduce((acc, q, i) => acc + (suiteState.phleAnswers[i] === q.answer ? 1 : 0), 0);
      const rubricKeywords = config.rubricKeywords || [];
      const rubricPrompt = config.rubricPrompt || 'Explain how the chemical principle in this experiment ensures pharmaceutical purity and yield.';

      const body = `
        <div style="margin-bottom:1rem;">
          <div style="font-size:12px;font-weight:800;color:#0F172A;margin-bottom:0.4rem;">1. Wet-Lab Technique Audit &amp; Deduction Log</div>
          ${auditHtml}
        </div>
        <div style="margin-bottom:1rem;border-top:1px solid #E2E8F0;padding-top:0.85rem;">
          <div style="font-size:12px;font-weight:800;color:#0F172A;margin-bottom:0.35rem;">2. Auto-Graded Post-Lab Short Answer (Keyword Rubric)</div>
          <p style="margin:0 0 0.45rem;font-size:12px;color:#475569;">${escapeHtml(rubricPrompt)}</p>
          <textarea id="nulab-rubric-input" rows="3" style="width:100%;border:1px solid #CBD5E1;border-radius:10px;padding:0.6rem;font-size:12.5px;font-family:inherit;" placeholder="Write your concise pharmaceutical chemistry explanation...">${escapeHtml(suiteState.rubricAnswer || '')}</textarea>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:0.45rem;gap:0.5rem;">
            <span id="nulab-rubric-feedback" style="font-size:12px;font-weight:700;color:#0F766E;">
              ${suiteState.rubricScore !== null ? `Rubric Concept Match: ${suiteState.rubricScore}%` : 'Click Evaluate Answer to check key concepts.'}
            </span>
            <button type="button" id="nulab-rubric-eval" class="nulab-btn nulab-btn-primary">Evaluate Answer</button>
          </div>
        </div>
        <div style="border-top:1px solid #E2E8F0;padding-top:0.85rem;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.5rem;">
            <span style="font-size:12px;font-weight:800;color:#0F172A;">3. PhLE Board-Style Practice (${phleCorrect}/${phleItems.length} Correct)</span>
          </div>
          ${phleHtml}
        </div>
      `;

      openSuiteModal('Post-Lab Debrief & Board Review', 'Technique Audit, Auto-Rubric & PhLE Practice', body);

      document.querySelectorAll('[data-phle]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const qi = Number(btn.getAttribute('data-phle'));
          const oi = Number(btn.getAttribute('data-opt'));
          suiteState.phleAnswers[qi] = oi;
          playTone(oi === phleItems[qi].answer ? 'ok' : 'warn');
          saveSuite();
          renderAuditAndPhleModal();
        });
      });

      const evalBtn = document.getElementById('nulab-rubric-eval');
      if (evalBtn) {
        evalBtn.onclick = () => {
          const txt = (document.getElementById('nulab-rubric-input')?.value || '').trim();
          suiteState.rubricAnswer = txt;
          const lower = txt.toLowerCase();
          const matched = rubricKeywords.filter((kw) => kw.terms.some((t) => lower.includes(t.toLowerCase())));
          const pct = rubricKeywords.length ? Math.round((matched.length / rubricKeywords.length) * 100) : 100;
          suiteState.rubricScore = pct;
          saveSuite();
          const fb = document.getElementById('nulab-rubric-feedback');
          const missing = rubricKeywords.filter((kw) => !matched.includes(kw)).map((k) => k.label);
          if (fb) {
            fb.textContent =
              missing.length === 0
                ? `Rubric Concept Match: 100% — All core concepts covered!`
                : `Rubric Concept Match: ${pct}% — Consider mentioning: ${missing.join(', ')}`;
          }
          playTone(pct >= 75 ? 'ok' : 'warn');
        };
      }
    };

    // --- Modal 5: Floating Lab Calculator & Reagent MW Reference (#19) ---
    const renderCalcModal = () => {
      const reagents = [
        ['Salicylic Acid', '138.12', '1.44 g/cm³', '159 °C (m.p.)'],
        ['Acetic Anhydride', '102.09', '1.082 g/mL', '140 °C (b.p.)'],
        ['Aspirin (ASA)', '180.16', '1.40 g/cm³', '135–136 °C (m.p.)'],
        ['Aniline', '93.13', '1.022 g/mL', '184 °C (b.p.)'],
        ['Acetanilide', '135.17', '1.219 g/cm³', '113–115 °C (m.p.)'],
        ['Sucrose', '342.30', '1.587 g/cm³', '186 °C (dec.)'],
        ['Ethanol', '46.07', '0.789 g/mL', '78.4 °C (b.p.)'],
        ['Benzaldehyde', '106.12', '1.044 g/mL', '178 °C (b.p.)'],
        ['Benzoic Acid', '122.12', '1.27 g/cm³', '122.4 °C (m.p.)'],
        ['PABA', '137.14', '1.374 g/cm³', '187–189 °C (m.p.)'],
        ['Benzocaine', '165.19', '1.17 g/cm³', '88–90 °C (m.p.)'],
        ['p-Aminophenol', '109.13', '1.21 g/cm³', '187 °C (m.p.)'],
        ['Paracetamol', '151.16', '1.263 g/cm³', '169–171 °C (m.p.)'],
        ['DCM (CH₂Cl₂)', '84.93', '1.33 g/mL', '40.0 °C (b.p.)']
      ];
      const body = `
        <div style="margin-bottom:0.9rem;">
          <div style="font-size:12px;font-weight:800;margin-bottom:0.35rem;">1. Stoichiometry, Mass ↔ Moles &amp; % Yield</div>
          <div class="nulab-calc-row">
            <div><label>Mass (g)</label><input id="nc-mass" type="number" step="0.01" value="2.00"></div>
            <div><label>MW (g/mol)</label><input id="nc-mw" type="number" step="0.01" value="138.12"></div>
            <div><label>Actual Yield (g)</label><input id="nc-act" type="number" step="0.01" value="2.10"></div>
            <div><label>Product MW (g/mol)</label><input id="nc-pmw" type="number" step="0.01" value="180.16"></div>
          </div>
          <div id="nc-stoich-out" style="font-size:12px;font-weight:700;color:#0F766E;"></div>
        </div>
        <div style="border-top:1px solid #E2E8F0;padding-top:0.75rem;margin-bottom:0.9rem;">
          <div style="font-size:12px;font-weight:800;margin-bottom:0.35rem;">2. Dilution (C₁V₁ = C₂V₂) &amp; Henderson–Hasselbalch</div>
          <div class="nulab-calc-row">
            <div><label>C₁ (M)</label><input id="nc-c1" type="number" step="0.1" value="6.0"></div>
            <div><label>C₂ (M)</label><input id="nc-c2" type="number" step="0.1" value="0.5"></div>
            <div><label>V₂ (mL)</label><input id="nc-v2" type="number" step="1" value="50"></div>
            <div><label>pKₐ / pH</label><input id="nc-pka" type="number" step="0.1" value="4.2"></div>
          </div>
          <div class="nulab-calc-row" style="grid-template-columns:1fr 2fr;">
            <div><label>Solution pH</label><input id="nc-ph" type="number" step="0.1" value="5.2"></div>
            <div id="nc-hh-out" style="display:flex;align-items:center;font-size:12px;font-weight:700;color:#1E3A8A;"></div>
          </div>
        </div>
        <div style="border-top:1px solid #E2E8F0;padding-top:0.75rem;">
          <div style="font-size:12px;font-weight:800;margin-bottom:0.35rem;">3. NU Pharmacy Reagent Reference Table</div>
          <div style="max-height:190px;overflow-y:auto;">
            <table class="nulab-mw-table">
              <thead><tr><th>Reagent</th><th>MW (g/mol)</th><th>Density</th><th>m.p. / b.p.</th></tr></thead>
              <tbody>${reagents.map((r) => `<tr><td><strong>${r[0]}</strong></td><td>${r[1]}</td><td>${r[2]}</td><td>${r[3]}</td></tr>`).join('')}</tbody>
            </table>
          </div>
        </div>
      `;
      openSuiteModal('Offline Chemistry Utility', 'Lab Calculator & Reagent MW Reference', body);
      const recompute = () => {
        const mass = parseFloat(document.getElementById('nc-mass')?.value) || 0;
        const mw = parseFloat(document.getElementById('nc-mw')?.value) || 1;
        const act = parseFloat(document.getElementById('nc-act')?.value) || 0;
        const pmw = parseFloat(document.getElementById('nc-pmw')?.value) || 1;
        const moles = mass / mw;
        const theo = moles * pmw;
        const pct = theo > 0 ? (act / theo) * 100 : 0;
        const sOut = document.getElementById('nc-stoich-out');
        if (sOut) sOut.textContent = `Moles = ${moles.toFixed(4)} mol • Theoretical = ${theo.toFixed(3)} g • % Yield = ${pct.toFixed(1)}%`;

        const c1 = parseFloat(document.getElementById('nc-c1')?.value) || 1;
        const c2 = parseFloat(document.getElementById('nc-c2')?.value) || 0;
        const v2 = parseFloat(document.getElementById('nc-v2')?.value) || 0;
        const v1 = (c2 * v2) / c1;
        const pka = parseFloat(document.getElementById('nc-pka')?.value) || 4.2;
        const ph = parseFloat(document.getElementById('nc-ph')?.value) || 5.2;
        const ratio = Math.pow(10, ph - pka);
        const pctIonAcid = (ratio / (1 + ratio)) * 100;
        const hOut = document.getElementById('nc-hh-out');
        if (hOut) hOut.textContent = `Dilution V₁ = ${v1.toFixed(2)} mL • [A⁻]/[HA] = ${ratio.toFixed(2)} (${pctIonAcid.toFixed(1)}% ionized acid)`;
      };
      ['nc-mass', 'nc-mw', 'nc-act', 'nc-pmw', 'nc-c1', 'nc-c2', 'nc-v2', 'nc-pka', 'nc-ph'].forEach((id) => {
        document.getElementById(id)?.addEventListener('input', recompute);
      });
      recompute();
    };

    // --- Formal Print / PDF Report (#18) ---
    const triggerFormalPrint = () => {
      const meta = typeof config.getPrintMeta === 'function' ? config.getPrintMeta() : {};
      const profile = global.NULabSync && global.NULabSync.getCurrentProfile ? global.NULabSync.getCurrentProfile() : null;
      const studentName = meta.studentName || profile?.fullName || '____________________________';
      const studentNum = meta.studentNumber || profile?.studentNumber || '______________';
      const section = meta.courseSection || profile?.courseSection || 'BSPH ____';
      const deductions = typeof config.getDeductions === 'function' ? config.getDeductions() : [];
      printSheet.innerHTML = `
        <div class="nulab-print-header-row">
          <div>
            <div style="font-size:9pt;font-weight:700;text-transform:uppercase;color:#1E3A8A;">National University — College of Allied Health • Department of Pharmacy</div>
            <h1 style="margin:2px 0 0;font-size:14pt;font-weight:800;">${escapeHtml(config.title || 'Virtual Laboratory Report')}</h1>
            <div style="font-size:9.5pt;color:#475569;">Pharmaceutical Organic &amp; Medicinal Chemistry Official Digital Submission</div>
          </div>
          <div style="text-align:right;font-family:monospace;font-size:9pt;">
            <div><strong>Dataset:</strong> ${escapeHtml(meta.datasetCode || 'N/A')}</div>
            <div><strong>Checksum:</strong> ${escapeHtml(meta.checksum || 'PENDING')}</div>
            <div><strong>Date:</strong> ${new Date().toLocaleDateString()}</div>
          </div>
        </div>
        <div class="nulab-print-meta">
          <div><strong>Student Name:</strong> ${escapeHtml(studentName)}</div>
          <div><strong>Student No.:</strong> ${escapeHtml(studentNum)}</div>
          <div><strong>Course &amp; Section:</strong> ${escapeHtml(section)}</div>
          <div><strong>Mode:</strong> ${escapeHtml(meta.mode || 'Guided')}</div>
          <div><strong>Scores:</strong> Proc ${escapeHtml(meta.proceduralScore ?? 100)}% | Safety ${escapeHtml(meta.safetyScore ?? 100)}%</div>
          <div><strong>PPE / Waste:</strong> ${isPpeDone() ? 'Verified' : 'Incomplete'} / ${isWasteDone() ? 'Segregated' : 'Pending'}</div>
        </div>
        ${deductions.length ? `<div style="margin-top:8px;font-size:8.5pt;color:#7F1D1D;"><strong>Technique Audit Notes:</strong> ${escapeHtml(deductions.join(' • '))}</div>` : ''}
        <div class="nulab-print-signatures">
          <div class="nulab-print-sig-line">Student Signature &amp; Date</div>
          <div class="nulab-print-sig-line">Laboratory Instructor Verification</div>
        </div>
      `;
      global.print();
    };

    // --- Bench Zoom Cycle (#11) ---
    const applyZoom = () => {
      const sel = config.benchSvgSelector || 'svg[id*="bench"]';
      const targets = document.querySelectorAll(sel);
      targets.forEach((target) => {
        const wrap = target.parentElement;
        if (wrap) wrap.classList.add('bench-zoom-wrap');
        target.classList.add('bench-zoom-target');
        target.style.transform = '';
        target.style.width = suiteState.benchZoom === 100 ? '100%' : `${suiteState.benchZoom}%`;
        target.style.maxWidth = suiteState.benchZoom === 100 ? '100%' : 'none';
      });
      updateToolbarLabels();
    };

    // Wire Toolbar Buttons
    document.getElementById('nulab-btn-ppe').onclick = renderPpeModal;
    document.getElementById('nulab-btn-prequiz').onclick = renderPreQuizModal;
    document.getElementById('nulab-btn-waste').onclick = renderWasteModal;
    document.getElementById('nulab-btn-audit').onclick = renderAuditAndPhleModal;
    document.getElementById('nulab-btn-calc').onclick = renderCalcModal;
    document.getElementById('nulab-btn-print').onclick = triggerFormalPrint;

    document.getElementById('nulab-btn-zoom').onclick = () => {
      const levels = [100, 125, 150, 85];
      const nextIdx = (levels.indexOf(suiteState.benchZoom) + 1) % levels.length;
      suiteState.benchZoom = levels[nextIdx];
      saveSuite();
      applyZoom();
    };

    document.getElementById('nulab-btn-cb').onclick = () => {
      suiteState.cbSafe = !suiteState.cbSafe;
      document.body.classList.toggle('cb-safe', suiteState.cbSafe);
      saveSuite();
      updateToolbarLabels();
      playTone('click');
    };

    // Cloud State Resume Button (#10)
    const resumeBtn = document.getElementById('nulab-btn-resume');
    if (resumeBtn) {
      resumeBtn.onclick = async () => {
        if (!global.NULabSync || typeof global.NULabSync.loadLatestSnapshot !== 'function') {
          if (typeof config.notify === 'function') config.notify('Sign in on the NU Lab Portal to resume saved cloud snapshots.', 'warn');
          return;
        }
        resumeBtn.textContent = 'Checking Cloud...';
        try {
          const snap = await global.NULabSync.loadLatestSnapshot(config.experimentId);
          if (!snap || !snap.stateSnapshot) {
            if (typeof config.notify === 'function') config.notify('No saved cloud bench snapshot found for this experiment yet.', 'info');
          } else if (typeof config.applyCloudSnapshot === 'function') {
            config.applyCloudSnapshot(snap.stateSnapshot, snap);
            playTone('ok');
            if (typeof config.notify === 'function') config.notify(`Restored cloud bench snapshot (${snap.datasetCode} · ${snap.progressPercent}%).`, 'ok');
          }
        } catch (err) {
          console.error(err);
          if (typeof config.notify === 'function') config.notify('Could not fetch cloud snapshot right now.', 'warn');
        } finally {
          resumeBtn.textContent = 'Resume Cloud State';
        }
      };
    }

    // Load Instructor Policy / Deadlines (#14) normalized
    const loadPolicy = () => {
      if (!global.NULabSync || typeof global.NULabSync.onAuthReady !== 'function') return false;
      global.NULabSync.onAuthReady(async ({ user }) => {
        if (!user || typeof global.NULabSync.getLabConfig !== 'function') return;
        try {
          const cfg = await global.NULabSync.getLabConfig(config.experimentId);
          if (!cfg) return;
          const isPastDue = Boolean(cfg.deadlineIso && Date.now() > new Date(cfg.deadlineIso).getTime());
          const normalized = {
            gradedEnabled: cfg.gradedEnabled !== false,
            deadlineIso: cfg.deadlineIso || '',
            isPastDue,
            maxGradedAttempts: Number(cfg.maxGradedAttempts || 0),
            timeLimitMinutes: Number(cfg.timeLimitMinutes || 0)
          };
          const parts = [];
          if (normalized.deadlineIso) {
            const dt = new Date(normalized.deadlineIso);
            parts.push(`Deadline: ${dt.toLocaleString()}${isPastDue ? ' (Past Due — Late Flag Active)' : ''}`);
          }
          if (normalized.maxGradedAttempts > 0) parts.push(`Max Graded Attempts: ${normalized.maxGradedAttempts}`);
          if (normalized.timeLimitMinutes > 0) parts.push(`Time Limit: ${normalized.timeLimitMinutes} min`);
          if (!normalized.gradedEnabled) parts.push('Graded Mode Currently Paused by Instructor');
          if (parts.length > 0) {
            policyBar.innerHTML = `<span><strong>Instructor Policy:</strong> ${escapeHtml(parts.join(' · '))}</span>`;
            policyBar.classList.remove('hidden');
          }
          if (typeof config.onPolicyLoaded === 'function') config.onPolicyLoaded(normalized);
        } catch (_) {}
      });
      return true;
    };
    if (!loadPolicy()) {
      let tries = 0;
      const iv = setInterval(() => {
        tries += 1;
        if (loadPolicy() || tries > 25) clearInterval(iv);
      }, 250);
    }

    updateToolbarLabels();
    applyZoom();
    document.querySelectorAll(config.benchSvgSelector || 'svg[id*="bench"]').forEach(enhanceSvgA11y);

    return {
      isPpeDone,
      isWasteDone,
      requirePpe,
      requireWaste,
      getSuiteSummary: () => ({
        ppeVerified: isPpeDone(),
        wasteSegregated: isWasteDone(),
        preQuizScore: suiteState.preQuizScore ?? -1,
        rubricScore: suiteState.rubricScore ?? -1
      }),
      openPpeModal: renderPpeModal,
      openWasteModal: renderWasteModal,
      openAuditModal: renderAuditAndPhleModal,
      openCalcModal: renderCalcModal,
      printReport: triggerFormalPrint
    };
  }

  function bootstrap() {
    initPWA();
    initSwUpdateListener();
    initKeyboardAccessibility();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }

  global.NULabCore = {
    playTone,
    mountLabSuite,
    escapeHtml,
    attachSvgDrag,
    enhanceSvgA11y
  };
})(window);
