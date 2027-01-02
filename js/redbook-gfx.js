/**
 * Redbook Math App — Editorial Math Canvas Graphics Engine v2.0 (RB_GFX)
 * Shared 60fps HiDPI rendering kit for Grade 1 & Grade 2 interactive math labs.
 * Design language: Desmos + Brilliant.org (Editorial Math Design System v2)
 *
 * Modules:
 *  - RB_GFX.P            : Curated muted editorial color & surface tokens
 *  - RB_GFX.trackEngine  : Non-invasive hover/press/drag interaction tracker (hover-capable pointers only)
 *  - RB_GFX.UI           : Stage surfaces, dot-grid paper, segmented tabs, tactile buttons,
 *                          slim stepper, track slider, frosted drag pills, slim accent captions
 *  - RB_GFX.MathText     : Auto italic-serif math variables + Pretendard Korean/tabular numbers + vertical fractions
 *  - RB_GFX.S3D          : Studio 2-light 3D polyhedra, contact shadows, seam-free smooth lathe, studio primitives
 *  - RB_GFX.Art          : High-craft editorial vector assets (animals, seesaw, ice cream, piggy bank,
 *                          alpine landscape, hiker, glass thermometer, ocean/diver/pressure gauge,
 *                          backpacks, crossbody bags, beveled dice, embossed coins, studio spinner, bungeoppang)
 */
(function (window) {
  'use strict';

  if (window.RB_GFX && window.RB_GFX.__version === '2.3.0') return;

  const FONT_SANS = "'Pretendard Variable', 'Pretendard', -apple-system, BlinkMacSystemFont, 'Malgun Gothic', sans-serif";
  const FONT_MATH = "'KaTeX_Math', 'STIX Two Text', 'Cambria Math', 'Georgia', 'Times New Roman', serif";

  // Curated Editorial Math v2 Palette (muted natural tones, WCAG AA contrast)
  const P = {
    bg: '#ffffff',
    labBg: '#fafbfc',
    surface: '#f8fafc',
    surfaceWarm: '#fdfbf7',
    surfaceCool: '#f6f9fc',
    dot: 'rgba(148, 163, 184, 0.28)',
    ink: '#0f172a',
    sub: '#334155',
    muted: '#64748b',
    subtle: '#94a3b8',
    border: '#cbd5e1',
    borderLight: '#e2e8f0',
    hairline: 'rgba(15, 23, 42, 0.08)',

    primary: '#2563eb',
    primaryHover: '#1d4ed8',
    primaryDark: '#1e40af',
    primarySoft: '#eff6ff',
    primaryBorder: '#bfdbfe',

    emerald: '#059669',
    emeraldDark: '#047857',
    emeraldSoft: '#ecfdf5',
    emeraldBorder: '#a7f3d0',

    rose: '#e11d48',
    roseDark: '#be123c',
    roseSoft: '#fff1f2',
    roseBorder: '#fecdd3',

    amber: '#d97706',
    amberDark: '#b45309',
    amberSoft: '#fffbeb',
    amberBorder: '#fde68a',

    sky: '#0284c7',
    skyDark: '#0369a1',
    skySoft: '#f0f9ff',
    skyBorder: '#bae6fd',

    purple: '#6d28d9',
    purpleSoft: '#f5f3ff',
    purpleBorder: '#ddd6fe',

    sage: '#2f855a',
    sageLight: '#48a878',
    sageDark: '#225e43',
    terracotta: '#c2593f',
    slateDeep: '#1e293b'
  };

  function fontPx(ctx, rawSize) {
    if (typeof window.rbFontPx === 'function') return window.rbFontPx(ctx, rawSize);
    return Number(rawSize) || 13;
  }

  function rrect(ctx, x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r || 0, Math.abs(w) / 2, Math.abs(h) / 2));
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function fillStrokeBox(ctx, x, y, w, h, r, fill, stroke, lw) {
    rrect(ctx, x, y, w, h, r);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1.25; ctx.stroke(); }
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function mixRgb(a, b, t) {
    const k = clamp(t, 0, 1);
    return [
      Math.round(a[0] + (b[0] - a[0]) * k),
      Math.round(a[1] + (b[1] - a[1]) * k),
      Math.round(a[2] + (b[2] - a[2]) * k)
    ];
  }

  function rgba(rgb, a) {
    return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`;
  }

  function prefersReducedMotion() {
    return typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  // =========================================================================
  // 0. Dynamic Mathematical Motion Engine v2.0 (window.rbMotion)
  //    - 100% backwards-compatible drop-in upgrade for all 16 G1/G2 units
  //    - Respects prefers-reduced-motion: reduce & isPreview (0 idle rAF)
  //    - Adds interruptible 2nd-order damped spring, slosh waves, staggerProg
  // =========================================================================
  (function initRbMotionV2() {
    const ENGINE_NAMES = [
      'AlgebraLabEngine', 'IntegerLabEngine', 'PrimeLabEngine', 'CoordLabEngine',
      'GeomBaseEngine', 'PlaneGeomEngine', 'SolidGeomEngine', 'StatsLabEngine',
      'RationalLabEngine', 'PolyLabEngine', 'IneqSysLabEngine', 'LinearFuncLabEngine',
      'TriGeomLabEngine', 'QuadGeomLabEngine', 'SimPythagLabEngine', 'ProbLabEngine'
    ];

    const EASINGS = {
      linear: (t) => t,
      outQuad: (t) => 1 - (1 - t) * (1 - t),
      outCubic: (t) => 1 - Math.pow(1 - t, 3),
      outQuart: (t) => 1 - Math.pow(1 - t, 4),
      outQuint: (t) => 1 - Math.pow(1 - t, 5),
      outExpo: (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
      inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
      inOutQuart: (t) => (t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2),
      outBack: (t) => {
        const c1 = 1.55, c3 = c1 + 1;
        return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
      },
      springDamped: (t) => 1 - Math.cos(t * Math.PI * 2.5) * Math.exp(-4.2 * t)
    };

    const _followMap = new Map();
    const _tweens = new Map();
    const _springs = new Map();
    const _progs = new Map();
    const _waves = new Map();
    const _enters = new Map();
    const _bursts = [];
    let _rafId = 0;
    let _lastTick = 0;
    let _cachedReduced = prefersReducedMotion();

    try {
      if (typeof window !== 'undefined' && window.matchMedia) {
        const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
        const onChange = () => { _cachedReduced = !!mq.matches; };
        if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onChange);
        else if (typeof mq.addListener === 'function') mq.addListener(onChange);
      }
    } catch (_e) {}

    function isReducedMotion() {
      return !!(window.__RB_INSTANT_MOTION__ || _cachedReduced);
    }

    function _curSub() {
      try {
        if (typeof state !== 'undefined' && state && state.subStep) return String(state.subStep);
      } catch (_e) {}
      try {
        if (typeof window.state !== 'undefined' && window.state && window.state.subStep) return String(window.state.subStep);
      } catch (_e) {}
      try {
        // Fallback: inspect active engine's currentCode
        for (let i = 0; i < ENGINE_NAMES.length; i++) {
          const eng = window[ENGINE_NAMES[i]];
          if (eng && eng.currentCode) return String(eng.currentCode);
        }
      } catch (_e) {}
      return 'g';
    }

    function _sk(key) {
      return _curSub() + '::' + String(key);
    }

    function _notifyRender() {
      for (let i = 0; i < ENGINE_NAMES.length; i++) {
        const eng = window[ENGINE_NAMES[i]];
        if (eng) {
          if (typeof eng.scheduleRender === 'function') { eng.scheduleRender(); return; }
          if (typeof eng.render === 'function') { eng.render(); return; }
        }
      }
    }

    function _tick(now) {
      _rafId = 0;
      const dt = _lastTick ? Math.min(0.032, Math.max(0.004, (now - _lastTick) / 1000)) : 0.016;
      _lastTick = now;
      let active = false;

      _tweens.forEach((tw, k) => {
        const raw = Math.min(1, Math.max(0, (now - tw.start) / tw.dur));
        const fn = EASINGS[tw.ease] || EASINGS.outCubic;
        const e = raw >= 1 ? 1 : fn(raw);
        tw.rec.cur = tw.from + (tw.to - tw.from) * e;
        if (raw >= 1) {
          tw.rec.cur = tw.to;
          _tweens.delete(k);
        } else {
          active = true;
        }
      });

      _springs.forEach((sp) => {
        if (!sp.active) return;
        // 2-substep semi-implicit Euler for unconditional stability
        const subDt = dt * 0.5;
        for (let s = 0; s < 2; s++) {
          const force = -sp.stiffness * (sp.cur - sp.target) - sp.damping * sp.vel;
          sp.vel += (force / sp.mass) * subDt;
          sp.cur += sp.vel * subDt;
        }
        if (Math.abs(sp.cur - sp.target) < sp.eps && Math.abs(sp.vel) < sp.velEps) {
          sp.cur = sp.target;
          sp.vel = 0;
          sp.active = false;
        } else {
          active = true;
        }
      });

      _progs.forEach((pr) => {
        if (pr.done) return;
        const raw = Math.min(1, Math.max(0, (now - pr.start) / pr.dur));
        const fn = EASINGS[pr.ease] || EASINGS.outCubic;
        pr.val = raw >= 1 ? 1 : fn(raw);
        if (raw >= 1) {
          pr.val = 1;
          pr.done = true;
        } else {
          active = true;
        }
      });

      _waves.forEach((w, k) => {
        const tSec = Math.max(0, (now - w.start) / 1000);
        const env = Math.exp(-w.decay * tSec);
        if (env < 0.015 || tSec > 3.2) {
          w.val = 0;
          _waves.delete(k);
        } else {
          w.val = w.amp * Math.sin(tSec * Math.PI * 2 * w.freq) * env;
          active = true;
        }
      });

      for (let i = _bursts.length - 1; i >= 0; i--) {
        const b = _bursts[i];
        if (now - b.start >= b.dur) _bursts.splice(i, 1);
        else active = true;
      }

      _notifyRender();
      if (active) _rafId = requestAnimationFrame(_tick);
      else _lastTick = 0;
    }

    function _ensureLoop() {
      if (!_rafId) {
        _lastTick = performance.now();
        _rafId = requestAnimationFrame(_tick);
      }
    }

    window.rbMotion = {
      __version: '2.0.0',
      easings: EASINGS,
      isReducedMotion,

      follow(key, targetVal, durMs, easeName, isPreview) {
        const tgt = Number(targetVal);
        if (!Number.isFinite(tgt)) return 0;
        if (isPreview || isReducedMotion()) return tgt;
        const k = _sk(key);
        if (!_followMap.has(k)) {
          _followMap.set(k, { cur: tgt, target: tgt });
          return tgt;
        }
        const rec = _followMap.get(k);
        if (Math.abs(rec.target - tgt) > 1e-5) {
          rec.target = tgt;
          _tweens.set(k, {
            from: rec.cur,
            to: tgt,
            start: performance.now(),
            dur: Math.max(80, durMs || 380),
            ease: easeName || 'outQuart',
            rec
          });
          _ensureLoop();
        }
        return rec.cur;
      },

      // Interruptible 2nd-order damped spring (preserves momentum on retarget)
      spring(key, targetVal, opts, isPreview) {
        const tgt = Number(targetVal);
        if (!Number.isFinite(tgt)) return 0;
        if (isPreview || isReducedMotion()) return tgt;
        const o = opts || {};
        const k = _sk(key);
        const stiffness = o.stiffness || 210;
        const damping = o.damping || 20;
        const mass = o.mass || 1;
        const eps = o.precision || 0.002;
        const velEps = o.velPrecision || 0.012;
        let sp = _springs.get(k);
        if (!sp) {
          sp = { cur: tgt, target: tgt, vel: 0, stiffness, damping, mass, eps, velEps, active: false };
          _springs.set(k, sp);
          return tgt;
        }
        sp.stiffness = stiffness;
        sp.damping = damping;
        sp.mass = mass;
        sp.eps = eps;
        sp.velEps = velEps;
        if (Math.abs(sp.target - tgt) > eps * 0.25) {
          sp.target = tgt;
          sp.active = true;
          _ensureLoop();
        }
        return sp.cur;
      },

      impulse(key, deltaVel, opts) {
        if (isReducedMotion()) return;
        const k = _sk(key);
        const sp = _springs.get(k);
        if (sp) {
          sp.vel += Number(deltaVel) || 0;
          sp.active = true;
          _ensureLoop();
        } else if (opts && Number.isFinite(opts.base)) {
          _springs.set(k, {
            cur: opts.base,
            target: opts.base,
            vel: Number(deltaVel) || 0,
            stiffness: opts.stiffness || 210,
            damping: opts.damping || 16,
            mass: opts.mass || 1,
            eps: opts.precision || 0.002,
            velEps: opts.velPrecision || 0.012,
            active: true
          });
          _ensureLoop();
        }
      },

      kickWave(key, amp, freqHz, decay) {
        if (isReducedMotion()) return;
        const k = _sk(key);
        _waves.set(k, {
          amp: Number(amp) || 1,
          freq: Number(freqHz) || 2.6,
          decay: Number(decay) || 3.4,
          start: performance.now(),
          val: 0
        });
        _ensureLoop();
      },

      wave(key, isPreview) {
        if (isPreview || isReducedMotion()) return 0;
        const w = _waves.get(_sk(key));
        return w ? w.val : 0;
      },

      snap(key, val) {
        const tgt = Number(val) || 0;
        const k = _sk(key);
        _tweens.delete(k);
        _followMap.set(k, { cur: tgt, target: tgt });
        const sp = _springs.get(k);
        if (sp) { sp.cur = tgt; sp.target = tgt; sp.vel = 0; sp.active = false; }
      },

      trigger(key, durMs, easeName) {
        if (isReducedMotion()) return;
        const k = _sk(key);
        _progs.set(k, {
          val: 0,
          start: performance.now(),
          dur: Math.max(90, durMs || 460),
          ease: easeName || 'outQuart',
          done: false
        });
        _ensureLoop();
        _notifyRender();
      },

      prog(key, settledVal, isPreview) {
        const def = settledVal != null ? settledVal : 1;
        if (isPreview || isReducedMotion()) return def;
        const k = _sk(key);
        const pr = _progs.get(k);
        if (!pr) return def;
        return pr.done ? def : pr.val;
      },

      // Crisp short stagger (30-50ms per item, non-blocking) for bars/cards/diagonals
      staggerProg(key, idx, total, staggerMs, durMs, isPreview) {
        if (isPreview || isReducedMotion()) return 1;
        const k = _sk(key);
        const pr = _progs.get(k);
        if (!pr || pr.done) return 1;
        const stg = Math.max(18, Math.min(60, staggerMs || 38));
        const itemDur = Math.max(140, durMs || 280);
        const elapsed = performance.now() - pr.start;
        // Slight non-uniform taper so later items finish cleanly
        const delay = idx * stg * (1 - Math.min(0.25, idx * 0.025));
        const raw = clamp((elapsed - delay) / itemDur, 0, 1);
        return EASINGS.outQuart(raw);
      },

      // Auto-trigger once per unique tag (e.g., dataset/tab/substep switch)
      enter(key, tag, durMs, easeName, isPreview) {
        if (isPreview || isReducedMotion()) return 1;
        const k = _sk(key);
        const prev = _enters.get(k);
        if (prev !== tag) {
          _enters.set(k, tag);
          this.trigger(key, durMs || 360, easeName || 'outQuart');
          return 0.01;
        }
        return this.prog(key, 1, isPreview);
      },

      isRunning(key) {
        const k = _sk(key);
        if (_tweens.has(k)) return true;
        const sp = _springs.get(k);
        if (sp && sp.active) return true;
        const pr = _progs.get(k);
        if (pr && !pr.done) return true;
        if (_waves.has(k)) return true;
        return false;
      },

      burst(x, y, color, label, durMs) {
        if (isReducedMotion()) return;
        if (_bursts.length > 14) _bursts.shift();
        _bursts.push({
          sub: _curSub(),
          x, y,
          color: color || '#2563eb',
          label: label || '',
          start: performance.now(),
          dur: Math.max(200, durMs || 480)
        });
        _ensureLoop();
      },

      drawSnapRing(x, y, color, label) {
        this.burst(x, y, color || P.primary, label || '', 380);
      },

      drawBursts(ctx, isPreview) {
        if (isPreview || !_bursts.length) return;
        const now = performance.now();
        const sub = _curSub();
        ctx.save();
        for (let i = 0; i < _bursts.length; i++) {
          const b = _bursts[i];
          if (b.sub !== sub) continue;
          const t = Math.min(1, Math.max(0, (now - b.start) / b.dur));
          const e = EASINGS.outQuart(t);
          const alpha = Math.max(0, 1 - t);
          const rad = 8 + 28 * e;
          ctx.save();
          ctx.globalAlpha = alpha * 0.7;
          ctx.strokeStyle = b.color;
          ctx.lineWidth = 2.4 * (1 - 0.5 * t);
          ctx.beginPath();
          ctx.arc(b.x, b.y, rad, 0, Math.PI * 2);
          ctx.stroke();
          if (b.label) {
            ctx.globalAlpha = Math.min(1, alpha * 1.25);
            const fz = fontPx(ctx, 12);
            ctx.font = `800 ${fz}px ${FONT_SANS}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.lineWidth = 4;
            ctx.strokeStyle = 'rgba(255,255,255,0.95)';
            ctx.lineJoin = 'round';
            const ly = b.y - 12 - 16 * e;
            ctx.strokeText(b.label, b.x, ly);
            ctx.fillStyle = b.color;
            ctx.fillText(b.label, b.x, ly);
          }
          ctx.restore();
        }
        ctx.restore();
      },

      quadPt(x0, y0, cx, cy, x1, y1, t) {
        const u = Math.max(0, Math.min(1, t));
        const m = 1 - u;
        return {
          x: m * m * x0 + 2 * m * u * cx + u * u * x1,
          y: m * m * y0 + 2 * m * u * cy + u * u * y1
        };
      },

      drawPartialQuad(ctx, x0, y0, cx, cy, x1, y1, tEnd, opts) {
        const u = Math.max(0, Math.min(1, tEnd));
        if (u <= 0.01) return null;
        const o = opts || {};
        const q0x = x0 + (cx - x0) * u;
        const q0y = y0 + (cy - y0) * u;
        const m = 1 - u;
        const ex = m * m * x0 + 2 * m * u * cx + u * u * x1;
        const ey = m * m * y0 + 2 * m * u * cy + u * u * y1;
        ctx.save();
        ctx.strokeStyle = o.color || '#e11d48';
        ctx.lineWidth = o.lw || 2.4;
        if (o.dash) ctx.setLineDash(o.dash);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(q0x, q0y, ex, ey);
        ctx.stroke();
        ctx.setLineDash([]);
        if (o.arrow !== false && u > 0.07) {
          const ang = Math.atan2(ey - q0y, ex - q0x);
          const ah = o.arrowSize || 7.5;
          ctx.fillStyle = o.color || '#e11d48';
          ctx.beginPath();
          ctx.moveTo(ex, ey);
          ctx.lineTo(ex - ah * Math.cos(ang - 0.45), ey - ah * Math.sin(ang - 0.45));
          ctx.lineTo(ex - ah * Math.cos(ang + 0.45), ey - ah * Math.sin(ang + 0.45));
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
        return { x: ex, y: ey };
      },

      drawFlipToken(ctx, cx, cy, w, h, flipT, front, back, opts) {
        const p = Math.max(0, Math.min(1, flipT));
        const o = opts || {};
        const face = p < 0.5 ? front : back;
        const sx = Math.max(0.08, Math.abs(Math.cos(Math.PI * p)));
        const lift = Math.sin(Math.PI * p) * (o.liftPx != null ? o.liftPx : 6);
        const r = o.r != null ? o.r : 9;
        ctx.save();
        if (lift > 0.6 || o.dragging) {
          ctx.fillStyle = 'rgba(15, 23, 42, 0.13)';
          rrect(ctx, cx - (w * sx) / 2 + 1.5, cy - h / 2 + 3.5, w * sx, h, r);
          ctx.fill();
        }
        ctx.translate(cx, cy - lift);
        ctx.scale(sx, 1);
        rrect(ctx, -w / 2, -h / 2, w, h, r);
        ctx.fillStyle = face.bg || '#ffffff';
        ctx.fill();
        const midFlash = p > 0.34 && p < 0.66;
        ctx.strokeStyle = midFlash ? (o.flashColor || '#f59e0b') : (face.border || '#2563eb');
        ctx.lineWidth = midFlash ? 2.6 : (o.lw || 1.8);
        ctx.stroke();

        const fz = fontPx(ctx, o.fontSize || 13.8);
        ctx.font = `800 ${fz}px ${FONT_SANS}`;
        ctx.fillStyle = face.color || '#0f172a';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (typeof window.rbFillTextSafe === 'function') {
          window.rbFillTextSafe(ctx, face.text || '', 0, 0, w - 10);
        } else {
          ctx.fillText(face.text || '', 0, 0);
        }
        ctx.restore();
      }
    };
  })();

  // =========================================================================
  // 1. Non-Invasive Micro-Interaction Tracker (Hover, Press & Canvas A11y)
  // =========================================================================
  function syncCanvasAriaLabel(canvas) {
    if (!canvas || typeof document === 'undefined') return;
    if (!canvas.getAttribute('role')) canvas.setAttribute('role', 'img');
    const pill = document.getElementById('coord-display');
    const pillTxt = pill ? String(pill.textContent || '').trim() : '';
    const title = String(document.title || '수학 인터랙티브 실험실').trim();
    const label = pillTxt ? `${title} — ${pillTxt}` : `${title} 인터랙티브 캔버스`;
    if (canvas.getAttribute('aria-label') !== label) {
      canvas.setAttribute('aria-label', label);
    }
  }

  function trackEngine(engine) {
    if (!engine || !engine.canvas || engine._rbGfxTracked) return;
    const c = engine.canvas;
    engine._rbGfxTracked = true;
    engine._hoverRole = null;
    engine._pressRole = null;
    syncCanvasAriaLabel(c);

    try {
      const pill = typeof document !== 'undefined' && document.getElementById('coord-display');
      if (pill && typeof MutationObserver !== 'undefined' && !pill._rbAriaObserved) {
        pill._rbAriaObserved = true;
        new MutationObserver(() => syncCanvasAriaLabel(c)).observe(pill, { childList: true, characterData: true, subtree: true });
      }
    } catch (_e) {}

    const getPt = (e) => {
      if (typeof engine.toCanvasXY === 'function') return engine.toCanvasXY(e);
      if (typeof engine.toLocal === 'function') return engine.toLocal(e);
      if (typeof engine.getCanvasXY === 'function') return engine.getCanvasXY(e);
      const rect = c.getBoundingClientRect();
      return {
        x: (e.clientX - rect.left) * ((engine.width || rect.width) / Math.max(1, rect.width)),
        y: (e.clientY - rect.top) * ((engine.height || rect.height) / Math.max(1, rect.height))
      };
    };

    const hitAt = (x, y) => {
      if (typeof engine.findHit === 'function') return engine.findHit(x, y);
      if (typeof engine.hitTest === 'function') return engine.hitTest(x, y);
      const regs = engine.hitRegions || [];
      for (let i = regs.length - 1; i >= 0; i--) {
        const h = regs[i];
        if (h.shape === 'circle') {
          if (Math.hypot(x - h.cx, y - h.cy) <= (h.r || 20)) return h;
        } else if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) {
          return h;
        }
      }
      return null;
    };

    const requestRedraw = () => {
      if (typeof engine.scheduleRender === 'function') engine.scheduleRender();
      else if (typeof engine.render === 'function') engine.render();
    };

    c.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return; // better-ui: hover effects only on hover-capable pointers
      const pt = getPt(e);
      const hit = hitAt(pt.x, pt.y);
      const nextRole = hit ? (hit.role || '__hit__') : null;
      if (nextRole !== engine._hoverRole) {
        engine._hoverRole = nextRole;
        requestRedraw();
      }
    });

    c.addEventListener('pointerleave', () => {
      if (engine._hoverRole !== null || engine._pressRole !== null) {
        engine._hoverRole = null;
        engine._pressRole = null;
        requestRedraw();
      }
    });

    c.addEventListener('pointerdown', (e) => {
      const pt = getPt(e);
      const hit = hitAt(pt.x, pt.y);
      const nextPress = hit ? (hit.role || '__hit__') : null;
      if (nextPress !== engine._pressRole) {
        engine._pressRole = nextPress;
        requestRedraw();
      }
    });

    const clearPress = () => {
      if (engine._pressRole !== null) {
        engine._pressRole = null;
        requestRedraw();
      }
    };
    window.addEventListener('pointerup', clearPress);
    window.addEventListener('pointercancel', clearPress);
  }

  function isHovered(engine, role) {
    return !!(engine && role && engine._hoverRole === role);
  }

  function isPressed(engine, role) {
    return !!(engine && role && engine._pressRole === role);
  }

  // =========================================================================
  // 2. Canvas Math Typography Engine (Italic Serif Vars + Pretendard Text)
  // =========================================================================
  const UNIT_WORDS = new Set([
    'cm', 'mm', 'km', 'kg', 'mg', 'ml', 'mL', 'ppm', 'atm', 'px', 'deg',
    'sin', 'cos', 'tan', 'log', 'min', 'max', 'sec', 'hr', 'AM', 'PM',
    'RHS', 'RHA', 'SAS', 'ASA', 'SSS', 'AA', 'AI', 'CO', 'OK', 'OX', 'm', 'g', 'L', 's'
  ]);

  function tokenizeMathString(str) {
    const raw = String(str == null ? '' : str)
      .replace(/(\d|\)|\w)\s*-\s*(\d|\(|\w)/g, '$1 − $2')
      .replace(/(^|\s|\()-(\d)/g, '$1−$2');
    const tokens = [];
    // Split keeping single ASCII math variables separate from Korean, numbers, operators, and units
    const re = /([A-Za-z]+|[0-9]+(?:\.[0-9]+)?|[^A-Za-z0-9]+)/g;
    let m;
    while ((m = re.exec(raw)) !== null) {
      const part = m[0];
      if (/^[A-Za-z]+$/.test(part)) {
        const isMathVar = part.length === 1 && !UNIT_WORDS.has(part);
        // Special case: 'm' preceded by number+space like '200 m' is unit; standalone 'm =' is var
        const prev = tokens.length ? tokens[tokens.length - 1].text : '';
        const prev2 = tokens.length > 1 ? tokens[tokens.length - 2].text : '';
        const afterNumber = /[0-9]$/.test(prev.trim()) || (prev === ' ' && /[0-9]$/.test(prev2));
        const afterDegree = prev.endsWith('°');
        if ((part === 'm' && afterNumber) || ((part === 'C' || part === 'F') && afterDegree)) {
          tokens.push({ text: part, math: false });
        } else if (part === 'x' || part === 'y' || part === 'z' || part === 'a' || part === 'b' || part === 'c' || part === 'l' || part === 'n' || part === 'r' || part === 'h' || part === 'O') {
          tokens.push({ text: part, math: !afterNumber || part === 'x' || part === 'y' || part === 'a' || part === 'b' });
        } else {
          tokens.push({ text: part, math: isMathVar && !afterNumber });
        }
      } else {
        tokens.push({ text: part, math: false });
      }
    }
    return tokens;
  }

  const MathText = {
    draw(ctx, x, y, text, opts) {
      const o = opts || {};
      const fz = fontPx(ctx, o.size || 13);
      const wt = o.weight || '700';
      const col = o.color || P.ink;
      const align = o.align || 'center';
      const tokens = tokenizeMathString(text);

      ctx.save();
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';

      let totalW = 0;
      const widths = tokens.map((tk) => {
        ctx.font = tk.math
          ? `italic ${wt} ${(fz * 1.07).toFixed(1)}px ${FONT_MATH}`
          : `${wt} ${fz}px ${FONT_SANS}`;
        const w = ctx.measureText(tk.text).width + (tk.math ? 1.2 : 0);
        totalW += w;
        return w;
      });

      let scaleX = 1;
      if (o.maxW && totalW > o.maxW && o.maxW > 20) {
        scaleX = Math.max(0.84, o.maxW / totalW);
      }

      const drawW = totalW * scaleX;
      let curX = align === 'center' ? x - drawW / 2 : (align === 'right' ? x - drawW : x);

      if (o.halo) {
        ctx.lineJoin = 'round';
        ctx.lineWidth = o.haloWidth || 4;
        ctx.strokeStyle = o.haloColor || 'rgba(255,255,255,0.95)';
      }

      ctx.fillStyle = col;
      tokens.forEach((tk, i) => {
        ctx.font = tk.math
          ? `italic ${wt} ${(fz * 1.07).toFixed(1)}px ${FONT_MATH}`
          : `${wt} ${fz}px ${FONT_SANS}`;
        const tw = widths[i] * scaleX;
        const dy = tk.math ? -0.3 : 0;
        if (o.halo) ctx.strokeText(tk.text, curX, y + dy, scaleX < 1 ? tw : undefined);
        ctx.fillText(tk.text, curX, y + dy, scaleX < 1 ? tw : undefined);
        curX += tw;
      });
      ctx.restore();
      return drawW;
    },

    drawPill(ctx, x, y, text, opts) {
      const o = opts || {};
      const fz = fontPx(ctx, o.size || 11.5);
      const wt = o.weight || '700';
      const tokens = tokenizeMathString(text);
      ctx.save();
      let totalW = 0;
      tokens.forEach((tk) => {
        ctx.font = tk.math
          ? `italic ${wt} ${(fz * 1.07).toFixed(1)}px ${FONT_MATH}`
          : `${wt} ${fz}px ${FONT_SANS}`;
        totalW += ctx.measureText(tk.text).width + (tk.math ? 1.2 : 0);
      });
      const padX = o.padX != null ? o.padX : 10;
      const h = o.h || Math.max(24, fz + 11);
      const w = totalW + padX * 2;
      const bx = o.align === 'left' ? x : (o.align === 'right' ? x - w : x - w / 2);
      const by = y - h / 2;

      if (o.shadow !== false) {
        ctx.shadowColor = 'rgba(15, 23, 42, 0.08)';
        ctx.shadowBlur = 8;
        ctx.shadowOffsetY = 2;
      }
      fillStrokeBox(ctx, bx, by, w, h, o.r != null ? o.r : h / 2, o.bg || 'rgba(255,255,255,0.94)', o.border || P.borderLight, o.lw || 1.2);
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.restore();
      this.draw(ctx, bx + w / 2, y, text, { size: o.size || 11.5, weight: wt, color: o.color || P.ink, align: 'center' });
      return { x: bx, y: by, w, h };
    },

    // Standalone True Stacked Vertical Fraction (numerator over horizontal vinculum over denominator)
    drawFraction(ctx, cx, cy, num, den, opts) {
      const o = opts || {};
      const fz = fontPx(ctx, o.size || 11.5);
      const wt = o.weight || '700';
      const col = o.color || P.ink;
      const subFz = Math.max(9.5, fz * 0.86);
      const numStr = String(num == null ? '' : num);
      const denStr = String(den == null ? '' : den);

      const measureRun = (str) => {
        const toks = tokenizeMathString(str);
        let tw = 0;
        toks.forEach((tk) => {
          ctx.font = tk.math
            ? `italic ${wt} ${(subFz * 1.08).toFixed(1)}px ${FONT_MATH}`
            : `${wt} ${subFz.toFixed(1)}px ${FONT_SANS}`;
          tw += ctx.measureText(tk.text).width + (tk.math ? 1.1 : 0);
        });
        return tw;
      };

      ctx.save();
      const nw = measureRun(numStr);
      const dw = measureRun(denStr);
      const barW = Math.max(nw, dw) + 6;
      const gap = Math.max(2.2, subFz * 0.24);
      const numY = cy - gap - subFz * 0.48;
      const denY = cy + gap + subFz * 0.50;

      if (o.halo) {
        ctx.strokeStyle = o.haloColor || 'rgba(255,255,255,0.92)';
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(cx - barW / 2 - 1, cy); ctx.lineTo(cx + barW / 2 + 1, cy); ctx.stroke();
      }
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(1.25, fz * 0.11);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - barW / 2, cy);
      ctx.lineTo(cx + barW / 2, cy);
      ctx.stroke();

      this.draw(ctx, cx, numY, numStr, { size: subFz / Math.max(1, fontPx(ctx, 13) / 13), weight: wt, color: col, align: 'center', halo: o.halo, haloColor: o.haloColor });
      this.draw(ctx, cx, denY, denStr, { size: subFz / Math.max(1, fontPx(ctx, 13) / 13), weight: wt, color: col, align: 'center', halo: o.halo, haloColor: o.haloColor });
      ctx.restore();
      return { w: barW + 4, h: subFz * 2 + gap * 2 + 4 };
    },

    // Inline Expression with Automatic Stacked Vertical Fractions (e.g. "AD/AB = DE/BC", "y = 8/x", "P = 3/6")
    drawInlineExpr(ctx, x, y, expr, opts) {
      const o = opts || {};
      const fz = fontPx(ctx, o.size || 11.6);
      const wt = o.weight || '700';
      const col = o.color || P.ink;
      const raw = String(expr == null ? '' : expr);
      const fracRe = /([A-Za-z0-9²³π]+)\/([A-Za-z0-9²³π]+)/g;
      const parts = [];
      let last = 0;
      let m;
      while ((m = fracRe.exec(raw)) !== null) {
        if (m.index > last) parts.push({ type: 'text', text: raw.slice(last, m.index) });
        parts.push({ type: 'frac', num: m[1], den: m[2] });
        last = m.index + m[0].length;
      }
      if (last < raw.length) parts.push({ type: 'text', text: raw.slice(last) });
      if (!parts.some((p) => p.type === 'frac')) {
        this.draw(ctx, x, y, raw, o);
        return { w: 0, h: fz * 1.4 };
      }

      const subFz = Math.max(9.5, fz * 0.84);
      const measureText = (str, sizePx) => {
        const toks = tokenizeMathString(str);
        let tw = 0;
        toks.forEach((tk) => {
          ctx.font = tk.math
            ? `italic ${wt} ${(sizePx * 1.07).toFixed(1)}px ${FONT_MATH}`
            : `${wt} ${sizePx.toFixed(1)}px ${FONT_SANS}`;
          tw += ctx.measureText(tk.text).width + (tk.math ? 1.1 : 0);
        });
        return tw;
      };

      ctx.save();
      let totalW = 0;
      parts.forEach((p) => {
        if (p.type === 'text') {
          p.w = measureText(p.text, fz);
        } else {
          p.w = Math.max(measureText(p.num, subFz), measureText(p.den, subFz)) + 10;
        }
        totalW += p.w;
      });

      const align = o.align || 'center';
      let curX = align === 'left' ? x : (align === 'right' ? x - totalW : x - totalW / 2);
      parts.forEach((p) => {
        if (p.type === 'text') {
          this.draw(ctx, curX, y, p.text, { size: o.size || 11.6, weight: wt, color: col, align: 'left', halo: o.halo, haloColor: o.haloColor });
        } else {
          this.drawFraction(ctx, curX + p.w / 2, y, p.num, p.den, { size: o.size || 11.6, weight: wt, color: col, halo: o.halo, haloColor: o.haloColor });
        }
        curX += p.w;
      });
      ctx.restore();
      return { w: totalW, h: subFz * 2 + 10 };
    },

    // Frosted Pill Badge with Stacked Vertical Fractions inside
    drawFracPill(ctx, x, y, expr, opts) {
      const o = opts || {};
      const fz = fontPx(ctx, o.size || 11.2);
      const wt = o.weight || '700';
      const subFz = Math.max(9.5, fz * 0.84);
      const raw = String(expr == null ? '' : expr);
      const fracRe = /([A-Za-z0-9²³π]+)\/([A-Za-z0-9²³π]+)/g;
      const hasFrac = fracRe.test(raw);
      if (!hasFrac) return this.drawPill(ctx, x, y, raw, o);

      fracRe.lastIndex = 0;
      const parts = [];
      let last = 0, m;
      while ((m = fracRe.exec(raw)) !== null) {
        if (m.index > last) parts.push({ type: 'text', text: raw.slice(last, m.index) });
        parts.push({ type: 'frac', num: m[1], den: m[2] });
        last = m.index + m[0].length;
      }
      if (last < raw.length) parts.push({ type: 'text', text: raw.slice(last) });

      const measureText = (str, sizePx) => {
        const toks = tokenizeMathString(str);
        let tw = 0;
        toks.forEach((tk) => {
          ctx.font = tk.math
            ? `italic ${wt} ${(sizePx * 1.07).toFixed(1)}px ${FONT_MATH}`
            : `${wt} ${sizePx.toFixed(1)}px ${FONT_SANS}`;
          tw += ctx.measureText(tk.text).width + (tk.math ? 1.1 : 0);
        });
        return tw;
      };

      ctx.save();
      let totalW = 0;
      parts.forEach((p) => {
        totalW += p.type === 'text'
          ? measureText(p.text, fz)
          : (Math.max(measureText(p.num, subFz), measureText(p.den, subFz)) + 10);
      });
      const padX = o.padX != null ? o.padX : 12;
      const h = o.h || Math.max(36, Math.ceil(subFz * 2 + 16));
      const w = totalW + padX * 2;
      const bx = o.align === 'left' ? x : (o.align === 'right' ? x - w : x - w / 2);
      const by = y - h / 2;

      if (o.shadow !== false) {
        ctx.shadowColor = 'rgba(15, 23, 42, 0.08)';
        ctx.shadowBlur = 8;
        ctx.shadowOffsetY = 2;
      }
      fillStrokeBox(ctx, bx, by, w, h, o.r != null ? o.r : Math.min(12, h / 2), o.bg || 'rgba(255,255,255,0.95)', o.border || P.borderLight, o.lw || 1.2);
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      ctx.restore();
      this.drawInlineExpr(ctx, bx + w / 2, y, raw, { size: o.size || 11.2, weight: wt, color: o.color || P.ink, align: 'center' });
      return { x: bx, y: by, w, h };
    }
  };

  // =========================================================================
  // 3. Editorial UI & Surface Primitives (Diet Chrome + Hover/Press Polish)
  // =========================================================================
  const UI = {
    drawPaperBg(ctx, w, h, opts) {
      const o = opts || {};
      ctx.save();
      ctx.fillStyle = o.bg || P.labBg;
      ctx.fillRect(0, 0, w, h);
      if (o.dots !== false) {
        const step = o.dotStep || 20;
        ctx.fillStyle = o.dotColor || P.dot;
        for (let gx = step; gx < w - 6; gx += step) {
          for (let gy = step; gy < h - 6; gy += step) {
            ctx.beginPath();
            ctx.arc(gx, gy, 1.05, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      ctx.restore();
    },

    drawStage(ctx, x, y, w, h, opts) {
      const o = opts || {};
      const r = o.r != null ? o.r : 14;
      ctx.save();
      if (o.shadow !== false) {
        ctx.shadowColor = 'rgba(15, 23, 42, 0.05)';
        ctx.shadowBlur = 14;
        ctx.shadowOffsetY = 3;
      }
      fillStrokeBox(ctx, x, y, w, h, r, o.bg || '#ffffff', o.border || 'rgba(148,163,184,0.34)', o.lw || 1.15);
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      if (o.dots) {
        ctx.save();
        rrect(ctx, x + 1, y + 1, w - 2, h - 2, Math.max(0, r - 1));
        ctx.clip();
        const step = o.dotStep || 20;
        ctx.fillStyle = 'rgba(148, 163, 184, 0.24)';
        for (let gx = x + step; gx < x + w - 8; gx += step) {
          for (let gy = y + step; gy < y + h - 8; gy += step) {
            ctx.beginPath();
            ctx.arc(gx, gy, 1.0, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }
      ctx.restore();
    },

    // Slim left-accent caption strip (replaces heavy bordered footer box)
    drawSlimCaption(ctx, area, y, h, opts, isPreview) {
      if (h < 16) return;
      const o = opts || {};
      const accent = o.accent || P.primary;
      const bg = o.bg || 'rgba(248, 250, 252, 0.96)';
      const col = o.color || P.sub;
      const text = String(o.text || '');
      const fz = isPreview ? Math.min(10, Math.max(8.2, h * 0.4)) : fontPx(ctx, 10.6);

      ctx.save();
      ctx.font = `600 ${fz}px ${FONT_SANS}`;
      const maxTw = Math.max(100, area.w - 28);
      const lines = (typeof window.rbSplitBalancedLines === 'function' && !isPreview)
        ? window.rbSplitBalancedLines(ctx, text, maxTw)
        : [text];
      const lh = fz * 1.24;
      const neededH = lines.length > 1 ? Math.max(h, Math.ceil(lines.length * lh + 10)) : Math.max(h, isPreview ? h : 28);
      const boxY = y - Math.max(0, neededH - h);

      fillStrokeBox(ctx, area.x, boxY, area.w, neededH, 9, bg, 'rgba(203, 213, 225, 0.55)', 1);
      // Crisp 3px editorial left accent bar
      rrect(ctx, area.x + 1, boxY + 5, 3.2, neededH - 10, 2);
      ctx.fillStyle = accent;
      ctx.fill();

      const startY = boxY + neededH / 2 - ((lines.length - 1) * lh) / 2;
      lines.forEach((ln, i) => {
        MathText.draw(ctx, area.x + 14, startY + i * lh, ln, {
          size: isPreview ? fz : 10.6,
          weight: '600',
          color: col,
          align: 'left',
          maxW: maxTw
        });
      });
      ctx.restore();
    },

    // Segmented editorial tab bar (Desmos/Apple clean floating pill with 210ms outQuart glide)
    drawSegTabs(engine, ctx, area, tabs, activeIdx, onSelect, isPreview) {
      if (engine) trackEngine(engine);
      const compact = area.h < 195;
      const h = compact ? 28 : 34;
      const pad = 3;
      const n = Math.max(1, tabs.length);

      ctx.save();
      fillStrokeBox(ctx, area.x, area.y, area.w, h, 10, '#f1f5f9', 'rgba(203, 213, 225, 0.6)', 1);

      const innerW = area.w - pad * 2;
      const bw = innerW / n;
      const ty = area.y + pad;
      const th = h - pad * 2;
      const safeActive = clamp(activeIdx || 0, 0, n - 1);
      const segKey = `seg_${n}_${Math.round(area.y)}`;
      const animIdx = (!isPreview && window.rbMotion)
        ? window.rbMotion.follow(segKey, safeActive, 210, 'outQuart', isPreview)
        : safeActive;
      const pillX = area.x + pad + animIdx * bw;

      // Hover highlights under non-active segments
      tabs.forEach((item, i) => {
        if (i === safeActive) return;
        const tx = area.x + pad + i * bw;
        const role = `seg_tab_${i}`;
        if (!isPreview && isHovered(engine, role)) {
          fillStrokeBox(ctx, tx + 1, ty + 1, bw - 2, th - 2, 7, 'rgba(255,255,255,0.65)', null, 0);
        }
      });

      // Smoothly gliding active floating pill
      ctx.save();
      const activePressed = !isPreview && isPressed(engine, `seg_tab_${safeActive}`);
      if (activePressed) {
        ctx.translate(pillX + bw / 2, ty + th / 2);
        ctx.scale(0.98, 0.96);
        ctx.translate(-(pillX + bw / 2), -(ty + th / 2));
      }
      ctx.shadowColor = 'rgba(15, 23, 42, 0.10)';
      ctx.shadowBlur = 6;
      ctx.shadowOffsetY = 1.5;
      fillStrokeBox(ctx, pillX, ty, bw, th, 7.5, '#ffffff', 'rgba(37, 99, 235, 0.28)', 1.15);
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.restore();

      tabs.forEach((item, i) => {
        const lbl = typeof item === 'string' ? item : (item.chipLabel || item.label || String(i + 1));
        const tx = area.x + pad + i * bw;
        const role = `seg_tab_${i}`;
        const active = i === safeActive;
        const hov = !isPreview && isHovered(engine, role);
        const prs = !isPreview && isPressed(engine, role);

        ctx.save();
        if (prs && !active) {
          ctx.translate(tx + bw / 2, ty + th / 2);
          ctx.scale(0.98, 0.96);
          ctx.translate(-(tx + bw / 2), -(ty + th / 2));
        }
        MathText.draw(ctx, tx + bw / 2, ty + th / 2 + 0.5, lbl, {
          size: compact ? 9.8 : (n >= 5 ? 10.2 : 11.2),
          weight: active ? '800' : '600',
          color: active ? P.primaryDark : (hov ? P.ink : P.muted),
          align: 'center',
          maxW: bw - 10
        });
        ctx.restore();

        if (!isPreview && onSelect) {
          engine.addHit({ x: tx, y: ty, w: bw, h: th, role, onClick: () => onSelect(i) });
        }
      });
      ctx.restore();

      const gap = compact ? 6 : 10;
      return {
        x: area.x,
        y: area.y + h + gap,
        w: area.w,
        h: Math.max(48, area.h - h - gap),
        compact
      };
    },

    // Tactile Editorial Button with hover/press physics
    drawBtn(engine, ctx, x, y, w, h, label, opts, isPreview) {
      if (engine) trackEngine(engine);
      const o = opts || {};
      const role = o.role || `btn_${Math.round(x)}_${Math.round(y)}`;
      const active = !!o.active;
      const disabled = !!o.disabled;
      const hov = !isPreview && !disabled && isHovered(engine, role);
      const prs = !isPreview && !disabled && isPressed(engine, role);

      let bg = o.bg || (disabled ? '#f1f5f9' : (active ? P.primary : '#ffffff'));
      let border = o.border || (disabled ? '#e2e8f0' : (active ? P.primaryHover : (hov ? '#93c5fd' : P.border)));
      let col = o.color || (disabled ? '#94a3b8' : (active ? '#ffffff' : (hov ? P.primaryDark : P.ink)));
      if (hov && !o.bg && !active) bg = '#f8fbff';

      ctx.save();
      if (prs) {
        ctx.translate(x + w / 2, y + h / 2);
        ctx.scale(0.97, 0.96);
        ctx.translate(-(x + w / 2), -(y + h / 2));
      }
      if (!disabled && !prs) {
        ctx.shadowColor = active ? 'rgba(37, 99, 235, 0.22)' : 'rgba(15, 23, 42, 0.06)';
        ctx.shadowBlur = hov ? 9 : 4;
        ctx.shadowOffsetY = hov ? 2.5 : 1.2;
      }
      fillStrokeBox(ctx, x, y, w, h, o.r != null ? o.r : 8.5, bg, border, active ? 1.4 : 1.15);
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;

      // Subtle top inner specular highlight on filled primary buttons
      if (active && !disabled) {
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x + 8, y + 1.2);
        ctx.lineTo(x + w - 8, y + 1.2);
        ctx.stroke();
      }

      MathText.draw(ctx, x + w / 2, y + h / 2 + 0.5, String(label == null ? '' : label), {
        size: o.size || 11.2,
        weight: o.weight || (active ? '700' : '600'),
        color: col,
        align: 'center',
        maxW: w - 12
      });
      ctx.restore();

      if (!isPreview && !disabled && o.onClick) {
        engine.addHit({ x, y, w, h, role, onClick: o.onClick });
      }
    },

    // Clean Editorial Track Slider (Desmos-inspired tactile rail & thumb)
    drawTrackSlider(engine, ctx, x0, x1, y, minV, maxV, val, opts, isPreview) {
      if (engine) trackEngine(engine);
      const o = opts || {};
      const col = o.color || P.primary;
      const role = o.role || 'track_handle';
      const span = Math.max(1e-6, maxV - minV);
      const cy = Math.max(16, Math.min((engine.height || 500) - 16, y));
      const tRaw = clamp((val - minV) / span, 0, 1);
      const hov = !isPreview && (isHovered(engine, role) || isHovered(engine, role + '_rail'));
      const dragging = !isPreview && !!(engine && (engine.activeDrag || engine.dragging || engine.dragTarget));
      const t = (!isPreview && window.rbMotion)
        ? (dragging ? (window.rbMotion.snap('sl_' + role, tRaw), tRaw) : window.rbMotion.follow('sl_' + role, tRaw, 150, 'outQuart', isPreview))
        : tRaw;
      const hx = x0 + t * (x1 - x0);

      ctx.save();
      // Background rail with subtle inner depression
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(x0, cy); ctx.lineTo(x1, cy); ctx.stroke();

      // Active rail with gentle luminosity
      ctx.strokeStyle = col;
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(x0, cy); ctx.lineTo(hx, cy); ctx.stroke();

      // Ticks
      if (Array.isArray(o.ticks)) {
        o.ticks.forEach((tv) => {
          const tf = (tv - minV) / span;
          const tx = x0 + tf * (x1 - x0);
          const isCur = Math.abs(tv - val) < 1e-6;
          ctx.fillStyle = isCur ? '#ffffff' : (tv < val ? 'rgba(255,255,255,0.75)' : '#cbd5e1');
          ctx.beginPath(); ctx.arc(tx, cy, 2.2, 0, Math.PI * 2); ctx.fill();
          if (o.showTickLabels && cy + 16 <= (engine.height || 600)) {
            const al = tf <= 0.04 ? 'left' : (tf >= 0.96 ? 'right' : 'center');
            const fmt = o.tickFormatter || o.tickFmt;
            MathText.draw(ctx, tx, cy + 16, fmt ? fmt(tv) : String(tv), {
              size: 9.4,
              weight: isCur ? '800' : '600',
              color: isCur ? col : P.muted,
              align: al
            });
          }
        });
      }

      // Labels above track
      if (o.leftLabel && cy - 16 >= 4) {
        MathText.draw(ctx, x0, cy - 16, o.leftLabel, { size: 10.4, weight: '700', color: P.sub, align: 'left' });
      }
      if (o.rightLabel && cy - 16 >= 4) {
        MathText.draw(ctx, x1, cy - 16, o.rightLabel, { size: 10.8, weight: '800', color: col, align: 'right' });
      }

      // Outer interactive halo on hover/drag
      if (hov || dragging) {
        ctx.fillStyle = col;
        ctx.globalAlpha = dragging ? 0.22 : 0.14;
        ctx.beginPath(); ctx.arc(hx, cy, dragging ? 18 : 15.5, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
      }

      // Tactile white knob with crisp colored ring + drop shadow
      ctx.shadowColor = 'rgba(15, 23, 42, 0.20)';
      ctx.shadowBlur = dragging ? 10 : 6;
      ctx.shadowOffsetY = dragging ? 3 : 1.5;
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.arc(hx, cy, dragging ? 11.2 : 10.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;

      // Clean center grip dot
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(hx, cy, 4.2, 0, Math.PI * 2); ctx.fill();
      ctx.restore();

      if (!isPreview && o.onChange) {
        const updateFromX = (px) => {
          const ratio = clamp((px - x0) / Math.max(1, x1 - x0), 0, 1);
          const step = o.step || 1;
          const rawV = minV + ratio * (maxV - minV);
          const snapped = step > 0 ? Math.round((rawV - minV) / step) * step + minV : rawV;
          o.onChange(Number(clamp(snapped, minV, maxV).toFixed(6)));
        };
        engine.addHit({
          x: Math.max(0, x0 - 12), y: Math.max(0, cy - 14),
          w: Math.max(12, (x1 - x0) + 24), h: 28,
          role: role + '_rail',
          draggable: true,
          onClick: (px) => updateFromX(px),
          onDrag: (px) => updateFromX(px)
        });
        engine.addHit({
          shape: 'circle', cx: hx, cy: cy, r: 28,
          draggable: true, role,
          onDrag: (px) => updateFromX(px)
        });
      }
      return hx;
    },

    // Slim Editorial Stepper Bar (replaces dark LED black/yellow pill)
    drawSlimStepper(engine, ctx, x, y, w, label, val, min, max, step, onChange, isPreview, unit) {
      if (engine) trackEngine(engine);
      const h = 34;
      const u = unit || '';
      const dispVal = `${Number(Number(val).toFixed(2))}${u}`;
      const compact = w < 250;
      const btnW = compact ? 26 : 28;
      const gap = 4;

      ctx.save();
      fillStrokeBox(ctx, x, y, w, h, 10, '#ffffff', 'rgba(203,213,225,0.75)', 1.1);

      ctx.font = `800 ${fontPx(ctx, 11.4)}px ${FONT_SANS}`;
      const valW = Math.max(46, Math.min(82, Math.ceil(ctx.measureText(dispVal).width) + 16));
      const rightX = x + w - (btnW * 2 + valW + gap * 2) - 5;
      const maxLabelW = Math.max(40, rightX - (x + 12) - 6);

      MathText.draw(ctx, x + 11, y + h / 2, label, {
        size: compact ? 10.4 : 11.2,
        weight: '700',
        color: P.sub,
        align: 'left',
        maxW: maxLabelW
      });

      const canDec = val - step >= min - 1e-6;
      const canInc = val + step <= max + 1e-6;

      this.drawBtn(engine, ctx, rightX, y + 4, btnW, 26, '−', {
        r: 7, size: 13, weight: '800', disabled: !canDec, role: 'stepper_dec',
        onClick: canDec ? () => onChange(Number(Math.max(min, val - step).toFixed(4))) : null
      }, isPreview);

      const vx = rightX + btnW + gap;
      fillStrokeBox(ctx, vx, y + 4, valW, 26, 7, P.primarySoft, P.primaryBorder, 1.15);
      MathText.draw(ctx, vx + valW / 2, y + h / 2 + 0.5, dispVal, {
        size: 11.2, weight: '800', color: P.primaryDark, align: 'center'
      });

      const px = vx + valW + gap;
      this.drawBtn(engine, ctx, px, y + 4, btnW, 26, '+', {
        r: 7, size: 13, weight: '800', disabled: !canInc, role: 'stepper_inc',
        onClick: canInc ? () => onChange(Number(Math.min(max, val + step).toFixed(4))) : null
      }, isPreview);

      ctx.restore();
      return y + h + 8;
    },

    // Sleek 1-line frameless editorial eyebrow (replaces bulky boxed header cards)
    drawEyebrow(ctx, x, y, w, text, opts) {
      if (!text) return y;
      const o = opts || {};
      const accent = o.accent || P.primary;
      const cy = y + 9;
      ctx.save();
      ctx.fillStyle = accent;
      ctx.beginPath(); ctx.arc(x + 4, cy, 3.2, 0, Math.PI * 2); ctx.fill();
      MathText.draw(ctx, x + 13, cy + 0.4, String(text), {
        size: o.size || 10.6,
        weight: o.weight || '600',
        color: o.color || P.muted,
        align: 'left',
        maxW: Math.max(80, w - 18)
      });
      ctx.restore();
      return y + (o.gap != null ? o.gap : 22);
    },

    // Tactile draggable vertex / control point with hover & active lift
    drawDragHandle(engine, ctx, x, y, opts, isPreview) {
      if (engine) trackEngine(engine);
      const o = opts || {};
      const col = o.color || P.primary;
      const role = o.role || null;
      const hov = !isPreview && role && isHovered(engine, role);
      const prs = !isPreview && role && isPressed(engine, role);
      const r = o.r != null ? o.r : 10.5;
      ctx.save();
      ctx.fillStyle = col;
      ctx.globalAlpha = prs ? 0.24 : (hov ? 0.18 : 0.12);
      ctx.beginPath(); ctx.arc(x, y, r + (prs ? 8 : (hov ? 6.5 : 4.5)), 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.shadowColor = 'rgba(15, 23, 42, 0.22)';
      ctx.shadowBlur = prs ? 10 : (hov ? 8 : 5);
      ctx.shadowOffsetY = prs ? 3 : 1.5;
      ctx.fillStyle = col;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(x, y, prs ? r * 1.08 : r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      if (o.label) {
        MathText.draw(ctx, x, y + 0.5, o.label, { size: o.fontSize || 10.2, weight: '800', color: o.textColor || '#ffffff', align: 'center' });
      }
      ctx.restore();
    },

    // Sleek Frosted Editorial Drag Hint Pill (replaces harsh black/yellow badges)
    drawDragPill(ctx, x, y, text, opts) {
      const o = opts || {};
      const col = o.color || P.primary;
      return MathText.drawPill(ctx, x, y, text || '드래그', {
        size: o.size || 10.2,
        weight: '700',
        color: col,
        bg: 'rgba(255, 255, 255, 0.94)',
        border: o.border || 'rgba(37, 99, 235, 0.35)',
        lw: 1.25,
        padX: 10,
        h: o.h || 23,
        shadow: true
      });
    }
  };

  // =========================================================================
  // 4. Studio 2D-Canvas 3D Renderer (Option A: 2-Light Shading + Contact Shadow + Seam-Free Lathe)
  // =========================================================================
  const S3D = {
    deg: (d) => (d * Math.PI) / 180,

    rotPt(v, yaw, pitch) {
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      const cp = Math.cos(pitch), sp = Math.sin(pitch);
      const x1 = v[0] * cy + v[2] * sy;
      const z1 = -v[0] * sy + v[2] * cy;
      const y2 = v[1] * cp - z1 * sp;
      const z2 = v[1] * sp + z1 * cp;
      return [x1, y2, z2];
    },

    proj(v, cx, cy, scale, yaw, pitch) {
      const r = this.rotPt(v, yaw, pitch);
      const persp = 1 / (1 - r[2] * 0.14);
      return [cx + r[0] * scale * persp, cy - r[1] * scale * persp, r[2]];
    },

    drawContactShadow(ctx, cx, yBot, rx, ry, alpha) {
      ctx.save();
      const grad = ctx.createRadialGradient(cx, yBot, rx * 0.08, cx, yBot, rx);
      grad.addColorStop(0, `rgba(15, 23, 42, ${alpha != null ? alpha : 0.16})`);
      grad.addColorStop(0.55, `rgba(15, 23, 42, ${(alpha != null ? alpha : 0.16) * 0.42})`);
      grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
      ctx.translate(cx, yBot);
      ctx.scale(1, Math.max(0.18, ry / Math.max(1, rx)));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    },

    drawOrbitHint(ctx, area) {
      const bx = area.x + area.w - 12;
      const by = area.y + area.h - 14;
      ctx.save();
      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      ctx.strokeStyle = 'rgba(148,163,184,0.45)';
      ctx.lineWidth = 1;
      rrect(ctx, bx - 84, by - 12, 84, 22, 11);
      ctx.fill(); ctx.stroke();
      ctx.strokeStyle = P.primary;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(bx - 70, by - 1, 6.5, 3.2, -0.2, 0.2, Math.PI * 1.75);
      ctx.stroke();
      MathText.draw(ctx, bx - 36, by - 0.5, '3D 회전', { size: 9.6, weight: '700', color: P.muted, align: 'center' });
      ctx.restore();
    },

    // Studio 2-Light Polyhedron Mesh Renderer
    drawMesh(ctx, verts, faces, cx, cy, scale, yaw, pitch, opts) {
      const o = opts || {};
      const pts = verts.map((v) => this.proj(v, cx, cy, scale, yaw, pitch));
      const baseRgb = o.rgb || [37, 99, 235];
      const strokeCol = o.stroke || '#1e293b';
      const alpha = o.alpha != null ? o.alpha : 0.88;

      // Ground contact shadow beneath lowest projected vertex
      let minX = Infinity, maxX = -Infinity, maxY = -Infinity;
      pts.forEach((p) => {
        if (p[0] < minX) minX = p[0];
        if (p[0] > maxX) maxX = p[0];
        if (p[1] > maxY) maxY = p[1];
      });
      if (o.shadow !== false) {
        const shRx = Math.max(24, (maxX - minX) * 0.44);
        this.drawContactShadow(ctx, cx, maxY + Math.max(10, scale * 0.14), shRx, shRx * 0.24, 0.14);
      }

      // 2-Light setup: Key light upper-left-front + cool rim bounce
      const L1 = [-0.46, 0.72, 0.52];
      const L2 = [0.65, -0.25, 0.72];

      const sorted = faces.map((f, idx) => {
        const p0 = this.rotPt(verts[f[0]], yaw, pitch);
        const p1 = this.rotPt(verts[f[1]], yaw, pitch);
        const p2 = this.rotPt(verts[f[2]], yaw, pitch);
        const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
        const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const len = Math.hypot(nx, ny, nz) || 1;
        nx /= len; ny /= len; nz /= len;
        let mx = 0, my = 0, mz = 0;
        f.forEach((vi) => {
          const rv = this.rotPt(verts[vi], yaw, pitch);
          mx += rv[0]; my += rv[1]; mz += rv[2];
        });
        mx /= f.length; my /= f.length; mz /= f.length;
        if (nx * mx + ny * my + nz * mz < 0) { nx = -nx; ny = -ny; nz = -nz; }

        const d1 = Math.max(0, nx * L1[0] + ny * L1[1] + nz * L1[2]);
        const d2 = Math.max(0, nx * L2[0] + ny * L2[1] + nz * L2[2]);
        const spec = Math.pow(Math.max(0, nx * (-0.25) + ny * 0.45 + nz * 0.86), 9) * 0.24;
        return { f, idx, z: mz, nz, d1, d2, spec };
      }).sort((a, b) => a.z - b.z);

      // 1) Hidden back edges (delicate dashed slate)
      if (o.showHidden !== false) {
        ctx.save();
        ctx.strokeStyle = 'rgba(51, 65, 85, 0.30)';
        ctx.lineWidth = 1.15;
        ctx.setLineDash([4, 3.5]);
        ctx.lineJoin = 'round';
        sorted.forEach(({ f, nz }) => {
          if (nz >= 0) return;
          ctx.beginPath();
          f.forEach((vi, i) => {
            const p = pts[vi];
            if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
          });
          ctx.closePath();
          ctx.stroke();
        });
        ctx.restore();
      }

      // 2) Painter-sorted studio shaded faces
      sorted.forEach(({ f, idx, nz, d1, d2, spec }) => {
        if (o.cullBack && nz < -0.05) return;
        const rawRgb = (o.faceColors && o.faceColors[idx]) ? o.faceColors[idx] : baseRgb;
        // Studio tonal shading: lit faces shift gently toward crisp warm white, shadowed faces deepen richly
        const lit = clamp(0.32 + d1 * 0.62 + d2 * 0.14, 0, 1.15);
        let col;
        if (lit >= 0.65) {
          col = mixRgb(rawRgb, [255, 255, 255], clamp((lit - 0.65) * 0.65 + spec, 0, 0.52));
        } else {
          col = mixRgb(rawRgb, [24, 34, 54], clamp((0.65 - lit) * 0.68, 0, 0.45));
        }

        // Subtle face linear gradient for planar light falloff
        let fx0 = Infinity, fy0 = Infinity, fx1 = -Infinity, fy1 = -Infinity;
        f.forEach((vi) => {
          const p = pts[vi];
          if (p[0] < fx0) fx0 = p[0]; if (p[0] > fx1) fx1 = p[0];
          if (p[1] < fy0) fy0 = p[1]; if (p[1] > fy1) fy1 = p[1];
        });
        const hiCol = mixRgb(col, [255, 255, 255], 0.16);
        const loCol = mixRgb(col, [15, 23, 42], 0.10);
        const fAlpha = nz >= 0 ? alpha : alpha * 0.24;

        ctx.save();
        ctx.beginPath();
        f.forEach((vi, i) => {
          const p = pts[vi];
          if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
        });
        ctx.closePath();

        const fg = ctx.createLinearGradient(fx0, fy0, fx1, fy1);
        fg.addColorStop(0, rgba(hiCol, fAlpha));
        fg.addColorStop(1, rgba(loCol, fAlpha));
        ctx.fillStyle = fg;
        ctx.fill();

        if (nz >= -0.02 || !o.showHidden) {
          // Subtle luminous bevel inside front edges
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
          ctx.lineWidth = (o.lw || 1.55) + 0.8;
          ctx.lineJoin = 'round';
          ctx.stroke();

          ctx.strokeStyle = strokeCol;
          ctx.lineWidth = o.lw || 1.45;
          ctx.lineJoin = 'round';
          ctx.stroke();
        }
        ctx.restore();
      });

      if (o.showVerts) {
        pts.forEach((p) => {
          ctx.save();
          ctx.shadowColor = 'rgba(15,23,42,0.22)';
          ctx.shadowBlur = 4;
          ctx.fillStyle = P.rose;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.arc(p[0], p[1], 3.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.restore();
        });
      }
      return pts;
    },

    // Seam-Free Smooth Studio 3D Lathe Surface of Revolution
    drawLathe(ctx, profile, sweepDeg, cx, cy, scale, opts) {
      const o = opts || {};
      const tilt = o.tilt != null ? o.tilt : 0.28;
      const rgb = o.rgb || [37, 99, 235];
      const degClamped = clamp(sweepDeg, 0, 360);
      const maxRad = this.deg(degClamped);

      let minY = Infinity, maxY = -Infinity, maxR = 0;
      profile.forEach(([r, y]) => {
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        if (r > maxR) maxR = r;
      });

      // Contact shadow grounded under rotated solid
      if (degClamped > 15 && maxR > 0.05) {
        const shRx = maxR * scale * (0.72 + 0.32 * (degClamped / 360));
        this.drawContactShadow(ctx, cx, cy - minY * scale + maxR * scale * tilt + 10, shRx, shRx * 0.26, 0.13);
      }

      // Vertical rotation axis l (clean slate dash)
      const axTop = cy - maxY * scale - 24;
      const axBot = cy - minY * scale + 20;
      ctx.save();
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1.35;
      ctx.setLineDash([5, 3.5]);
      ctx.beginPath(); ctx.moveTo(cx, axTop); ctx.lineTo(cx, axBot); ctx.stroke();
      ctx.setLineDash([]);

      // Sleek curved rotation orbit arrow around axis top
      ctx.strokeStyle = P.primary;
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.ellipse(cx, axTop + 8, 12, 4.4, 0, 0.2 * Math.PI, 1.82 * Math.PI);
      ctx.stroke();
      // Tiny arrowhead on ellipse tip
      const ea = 1.82 * Math.PI;
      const ex = cx + Math.cos(ea) * 12, ey = axTop + 8 + Math.sin(ea) * 4.4;
      ctx.fillStyle = P.primary;
      ctx.beginPath();
      ctx.moveTo(ex + 2, ey + 2); ctx.lineTo(ex - 4, ey - 1); ctx.lineTo(ex - 1, ey - 5); ctx.closePath();
      ctx.fill();
      ctx.restore();

      // True italic serif axis label 'l' (never confused with 'I' or '1')
      MathText.draw(ctx, cx + 18, axTop + 4, 'l', { size: 13.5, weight: '700', color: P.ink, align: 'left', halo: true });

      const to2 = (r, y, a) => [
        cx + r * Math.cos(a) * scale,
        cy - y * scale + r * Math.sin(a) * scale * tilt
      ];

      // Seam-free smooth shaded revolution strips (high density, zero internal wireframe mesh!)
      if (degClamped >= 6) {
        const steps = Math.max(24, Math.round((degClamped / 360) * 90));
        const overlap = 0.012;
        const quads = [];
        for (let k = 0; k < steps; k++) {
          const a0 = (k / steps) * maxRad;
          const a1 = Math.min(maxRad, ((k + 1) / steps) * maxRad + (k < steps - 1 ? overlap : 0));
          const am = (a0 + a1) * 0.5;
          const depth = Math.sin(am);
          // Smooth cylindrical studio shading (key light at angle -0.75 + soft ambient + glossy specular band)
          const diff = 0.5 + 0.5 * Math.cos(am + 0.72);
          const spec = Math.pow(Math.max(0, Math.cos(am + 0.55)), 14) * 0.42;

          for (let j = 0; j < profile.length - 1; j++) {
            const [r0, y0] = profile[j];
            const [r1, y1] = profile[j + 1];
            const dr = r1 - r0, dy = y1 - y0;
            const segLen = Math.hypot(dr, dy) || 1;
            const isFlatCap = Math.abs(dy) < 0.03 && Math.abs(dr) > 0.05;
            const ny = -dr / segLen; // vertical normal contribution
            const shadeMix = isFlatCap
              ? (y0 >= 0 ? 0.84 : 0.42)
              : clamp(0.30 + diff * 0.58 + ny * 0.12 + spec, 0.18, 1.15);

            quads.push({
              pts: [to2(r0, y0, a0), to2(r0, y0, a1), to2(r1, y1, a1), to2(r1, y1, a0)],
              z: depth * Math.max(0.05, (r0 + r1) * 0.5) + (isFlatCap ? (y0 > 0 ? 0.01 : -0.01) : 0),
              shadeMix,
              isBack: depth < 0
            });
          }
        }

        quads.sort((a, b) => a.z - b.z);
        quads.forEach(({ pts, shadeMix, isBack }) => {
          const cRgb = shadeMix >= 0.62
            ? mixRgb(rgb, [255, 255, 255], clamp((shadeMix - 0.62) * 0.92, 0, 0.65))
            : mixRgb(rgb, [18, 28, 48], clamp((0.62 - shadeMix) * 0.72, 0, 0.48));
          const colStr = rgba(cRgb, isBack ? 0.58 : 0.97);
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(pts[0][0], pts[0][1]);
          ctx.lineTo(pts[1][0], pts[1][1]);
          ctx.lineTo(pts[2][0], pts[2][1]);
          ctx.lineTo(pts[3][0], pts[3][1]);
          ctx.closePath();
          ctx.fillStyle = colStr;
          ctx.fill();
          ctx.restore();
        });

        // Clean outer silhouette rim curves at key profile radii
        const rimCol = rgba(mixRgb(rgb, [15, 23, 42], 0.52), 0.72);
        ctx.save();
        ctx.strokeStyle = rimCol;
        ctx.lineWidth = 1.35;
        profile.forEach(([r, y]) => {
          if (r < 0.06) return;
          ctx.beginPath();
          for (let k = 0; k <= 48; k++) {
            const a = (k / 48) * maxRad;
            const [px, py] = to2(r, y, a);
            if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.stroke();
        });

        // Leading cut-plane cross-section cap when partially swept (< 355°)
        if (degClamped < 355) {
          ctx.beginPath();
          profile.forEach(([r, y], i) => {
            const [px, py] = to2(r, y, maxRad);
            if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          });
          ctx.closePath();
          ctx.fillStyle = rgba(mixRgb(rgb, [255, 255, 255], 0.45), 0.58);
          ctx.fill();
          ctx.strokeStyle = rgba(mixRgb(rgb, [15, 23, 42], 0.45), 0.85);
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
        ctx.restore();
      }

      // Generating 2D profile (crisp coral-rose accent plane)
      const side = o.profileSide != null ? o.profileSide : -1;
      ctx.save();
      ctx.beginPath();
      profile.forEach(([r, y], i) => {
        const px = cx + side * r * scale;
        const py = cy - y * scale;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fillStyle = degClamped < 350 ? 'rgba(225, 29, 72, 0.22)' : 'rgba(225, 29, 72, 0.13)';
      ctx.fill();
      ctx.strokeStyle = P.rose;
      ctx.lineWidth = 2.1;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();
    },

    drawCyl(ctx, cx, cy, rx, h, opts) {
      const o = opts || {};
      const ry = rx * (o.tilt || 0.3);
      const yTop = cy - h / 2, yBot = cy + h / 2;
      const baseRgb = o.rgb || [59, 130, 246];
      const stroke = o.stroke || '#1e293b';

      if (o.shadow !== false) this.drawContactShadow(ctx, cx, yBot + ry + 6, rx * 1.04, ry * 0.82, 0.13);

      ctx.save();
      // Curved studio lateral gradient
      const lg = ctx.createLinearGradient(cx - rx, cy, cx + rx, cy);
      lg.addColorStop(0, rgba(mixRgb(baseRgb, [20, 30, 50], 0.24), 0.34));
      lg.addColorStop(0.28, rgba(mixRgb(baseRgb, [255, 255, 255], 0.55), 0.36));
      lg.addColorStop(0.68, rgba(baseRgb, 0.26));
      lg.addColorStop(1, rgba(mixRgb(baseRgb, [15, 23, 42], 0.35), 0.36));

      ctx.beginPath();
      ctx.ellipse(cx, yBot, rx, ry, 0, 0, Math.PI, false);
      ctx.lineTo(cx - rx, yTop);
      ctx.ellipse(cx, yTop, rx, ry, 0, Math.PI, 0, false);
      ctx.closePath();
      ctx.fillStyle = o.fill || lg;
      ctx.fill();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = o.lw || 1.7;
      ctx.stroke();

      ctx.save();
      ctx.setLineDash([4, 3.5]);
      ctx.strokeStyle = 'rgba(71, 85, 105, 0.45)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.ellipse(cx, yBot, rx, ry, 0, Math.PI, Math.PI * 2, false);
      ctx.stroke();
      ctx.restore();

      const tg = ctx.createLinearGradient(cx - rx, yTop - ry, cx + rx, yTop + ry);
      tg.addColorStop(0, rgba(mixRgb(baseRgb, [255, 255, 255], 0.52), 0.55));
      tg.addColorStop(1, rgba(baseRgb, 0.32));
      ctx.beginPath();
      ctx.ellipse(cx, yTop, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = o.topFill || tg;
      ctx.fill();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = o.lw || 1.7;
      ctx.stroke();
      ctx.restore();
    },

    drawCone(ctx, cx, cy, rx, h, opts) {
      const o = opts || {};
      const ry = rx * (o.tilt || 0.3);
      const yApex = cy - h / 2, yBot = cy + h / 2;
      const baseRgb = o.rgb || [217, 119, 6];
      const stroke = o.stroke || '#1e293b';

      if (o.shadow !== false) this.drawContactShadow(ctx, cx, yBot + ry + 6, rx * 1.02, ry * 0.8, 0.13);

      ctx.save();
      const lg = ctx.createLinearGradient(cx - rx, cy, cx + rx, cy);
      lg.addColorStop(0, rgba(mixRgb(baseRgb, [20, 30, 50], 0.2), 0.34));
      lg.addColorStop(0.32, rgba(mixRgb(baseRgb, [255, 255, 255], 0.55), 0.38));
      lg.addColorStop(1, rgba(mixRgb(baseRgb, [15, 23, 42], 0.32), 0.36));

      ctx.beginPath();
      ctx.moveTo(cx, yApex);
      ctx.lineTo(cx + rx, yBot);
      ctx.ellipse(cx, yBot, rx, ry, 0, 0, Math.PI, false);
      ctx.closePath();
      ctx.fillStyle = o.fill || lg;
      ctx.fill();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = o.lw || 1.7;
      ctx.lineJoin = 'round';
      ctx.stroke();

      ctx.save();
      ctx.setLineDash([4, 3.5]);
      ctx.strokeStyle = 'rgba(71, 85, 105, 0.45)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.ellipse(cx, yBot, rx, ry, 0, Math.PI, Math.PI * 2, false);
      ctx.stroke();
      ctx.restore();
      ctx.restore();
    },

    drawSphere(ctx, cx, cy, r, opts) {
      const o = opts || {};
      if (o.shadow !== false) this.drawContactShadow(ctx, cx, cy + r + 8, r * 0.86, r * 0.22, 0.14);
      ctx.save();
      const grad = ctx.createRadialGradient(cx - r * 0.34, cy - r * 0.34, r * 0.06, cx, cy, r * 1.05);
      grad.addColorStop(0, o.hi || '#ffffff');
      grad.addColorStop(0.45, o.mid || '#93c5fd');
      grad.addColorStop(0.88, o.lo || '#2563eb');
      grad.addColorStop(1, '#1e3a8a');
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = grad; ctx.fill();
      ctx.strokeStyle = o.stroke || '#1e293b'; ctx.lineWidth = o.lw || 1.7; ctx.stroke();

      // Subtle rim specular highlight
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(cx, cy, r - 2.5, Math.PI * 1.12, Math.PI * 1.55); ctx.stroke();

      // Equator ellipse
      ctx.beginPath(); ctx.ellipse(cx, cy, r, r * 0.3, 0, 0, Math.PI, false);
      ctx.strokeStyle = 'rgba(15,23,42,0.48)'; ctx.lineWidth = 1.3; ctx.stroke();
      ctx.save(); ctx.setLineDash([4, 3.5]);
      ctx.beginPath(); ctx.ellipse(cx, cy, r, r * 0.3, 0, Math.PI, Math.PI * 2, false);
      ctx.strokeStyle = 'rgba(15,23,42,0.32)'; ctx.stroke(); ctx.restore();
      ctx.restore();
    }
  };

  // =========================================================================
  // 5. High-Craft Editorial Vector Asset Library (Brilliant.org Aesthetic)
  // =========================================================================
  const Art = {
    // Soft ground shadow helper
    groundShadow(ctx, cx, y, rx, ry, alpha) {
      S3D.drawContactShadow(ctx, cx, y, rx, ry, alpha != null ? alpha : 0.14);
    },

    // --- Cute Editorial Bear (g1_unit3 4-1 seesaw) ---
    drawBear(ctx, cx, cy, r) {
      ctx.save();
      ctx.translate(cx, cy);
      // Ears
      [-0.68, 0.68].forEach((sx) => {
        ctx.fillStyle = '#8b5e3c'; ctx.strokeStyle = '#5c3d28'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(sx * r, -0.66 * r, r * 0.30, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#d4a373';
        ctx.beginPath(); ctx.arc(sx * r, -0.66 * r, r * 0.15, 0, Math.PI * 2); ctx.fill();
      });
      // Rounded body + belly
      const bodyG = ctx.createRadialGradient(-r * 0.25, -r * 0.25, r * 0.1, 0, 0, r * 1.15);
      bodyG.addColorStop(0, '#b07d56'); bodyG.addColorStop(1, '#7c4f31');
      ctx.fillStyle = bodyG; ctx.strokeStyle = '#5c3d28'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.ellipse(0, 0.18 * r, r * 0.92, r * 0.86, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      // Cream muzzle
      ctx.fillStyle = '#f5ebe0';
      ctx.beginPath(); ctx.ellipse(0, 0.14 * r, r * 0.42, r * 0.30, 0, 0, Math.PI * 2); ctx.fill();
      // Eyes + catchlights
      ctx.fillStyle = '#1e293b';
      [-0.32, 0.32].forEach((sx) => {
        ctx.beginPath(); ctx.arc(sx * r, -0.14 * r, r * 0.085, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(sx * r - r * 0.025, -0.165 * r, r * 0.028, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#1e293b';
      });
      // Nose + gentle smile
      ctx.fillStyle = '#3b2416';
      ctx.beginPath(); ctx.ellipse(0, 0.04 * r, r * 0.14, r * 0.10, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#5c3d28'; ctx.lineWidth = 1.3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(0, 0.13 * r, r * 0.14, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
      ctx.restore();
    },

    // --- Cute Editorial Rabbit (g1_unit3 4-1 seesaw) ---
    drawRabbit(ctx, cx, cy, r) {
      ctx.save();
      ctx.translate(cx, cy);
      // Tall ears
      [-0.32, 0.32].forEach((sx, idx) => {
        ctx.save();
        ctx.translate(sx * r, -0.78 * r);
        ctx.rotate(idx === 0 ? -0.16 : 0.16);
        ctx.fillStyle = '#fffbf5'; ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.ellipse(0, -0.32 * r, r * 0.24, r * 0.56, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#fecdd3';
        ctx.beginPath(); ctx.ellipse(0, -0.30 * r, r * 0.11, r * 0.36, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      });
      // Soft cream head/body
      const rg = ctx.createRadialGradient(-r * 0.22, -r * 0.22, r * 0.1, 0, 0, r);
      rg.addColorStop(0, '#ffffff'); rg.addColorStop(1, '#e8edf2');
      ctx.fillStyle = rg; ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(0, 0.08 * r, r * 0.86, r * 0.78, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      // Rosy cheeks
      ctx.fillStyle = 'rgba(251, 113, 133, 0.26)';
      ctx.beginPath(); ctx.ellipse(-0.46 * r, 0.18 * r, r * 0.18, r * 0.11, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(0.46 * r, 0.18 * r, r * 0.18, r * 0.11, 0, 0, Math.PI * 2); ctx.fill();
      // Eyes
      [-0.28, 0.28].forEach((sx) => {
        ctx.fillStyle = '#1e293b';
        ctx.beginPath(); ctx.arc(sx * r, -0.04 * r, r * 0.09, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(sx * r - r * 0.025, -0.065 * r, r * 0.03, 0, Math.PI * 2); ctx.fill();
      });
      // Pink nose
      ctx.fillStyle = '#f43f5e';
      ctx.beginPath(); ctx.ellipse(0, 0.12 * r, r * 0.10, r * 0.07, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    },

    // --- Cute Editorial Panda (g1_unit3 4-1 seesaw) ---
    drawPanda(ctx, cx, cy, r) {
      ctx.save();
      ctx.translate(cx, cy);
      // Black ears
      [-0.66, 0.66].forEach((sx) => {
        ctx.fillStyle = '#1e293b';
        ctx.beginPath(); ctx.arc(sx * r, -0.66 * r, r * 0.30, 0, Math.PI * 2); ctx.fill();
      });
      // White head/body
      const pg = ctx.createRadialGradient(-r * 0.25, -r * 0.25, r * 0.1, 0, 0, r * 1.1);
      pg.addColorStop(0, '#ffffff'); pg.addColorStop(1, '#e2e8f0');
      ctx.fillStyle = pg; ctx.strokeStyle = '#334155'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.ellipse(0, 0.14 * r, r * 0.94, r * 0.86, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      // Iconic eye patches
      [-0.34, 0.34].forEach((sx, idx) => {
        ctx.save();
        ctx.translate(sx * r, -0.04 * r);
        ctx.rotate(idx === 0 ? -0.25 : 0.25);
        ctx.fillStyle = '#1e293b';
        ctx.beginPath(); ctx.ellipse(0, 0, r * 0.23, r * 0.17, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(-r * 0.03, -r * 0.03, r * 0.055, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      });
      // Nose & smile
      ctx.fillStyle = '#1e293b';
      ctx.beginPath(); ctx.ellipse(0, 0.15 * r, r * 0.13, r * 0.085, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#334155'; ctx.lineWidth = 1.3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(0, 0.22 * r, r * 0.13, 0.18 * Math.PI, 0.82 * Math.PI); ctx.stroke();
      ctx.restore();
    },

    // --- Architectural Wood Seesaw with Bear+Rabbit vs Panda ---
    drawAnimalSeesaw(ctx, cx, cy, span, tiltRad, opts) {
      const o = opts || {};
      const balanced = !!o.balanced;
      const half = span * 0.48;
      ctx.save();

      // Ground contact shadow
      this.groundShadow(ctx, cx, cy + 56, span * 0.42, 10, 0.11);

      // Fulcrum metallic triangle pedestal
      const fg = ctx.createLinearGradient(cx - 22, cy, cx + 22, cy + 48);
      fg.addColorStop(0, balanced ? '#10b981' : '#64748b');
      fg.addColorStop(1, balanced ? '#047857' : '#334155');
      ctx.fillStyle = fg;
      ctx.strokeStyle = balanced ? '#065f46' : '#1e293b';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy + 2);
      ctx.lineTo(cx - 26, cy + 48);
      ctx.lineTo(cx + 26, cy + 48);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      fillStrokeBox(ctx, cx - 38, cy + 45, 76, 10, 5, '#334155', '#0f172a', 1.2);

      // Tilted beechwood beam + characters sitting right on plank!
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(tiltRad);

      // Beechwood plank with bevel gradient
      const bg = ctx.createLinearGradient(0, -7, 0, 7);
      bg.addColorStop(0, '#f3d299');
      bg.addColorStop(0.5, '#d9a45b');
      bg.addColorStop(1, '#b67d35');
      ctx.shadowColor = 'rgba(15, 23, 42, 0.16)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 3;
      fillStrokeBox(ctx, -half, -6, half * 2, 12, 6, bg, '#8c5a1e', 1.4);
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;

      // Left seat: Bear (78 kg) + Rabbit (x kg)
      const lx = -half * 0.66;
      const rx = half * 0.68;
      this.drawBear(ctx, lx - 22, -26, 22);
      this.drawRabbit(ctx, lx + 20, -20, 15.5);
      // Right seat: Panda (85 kg)
      this.drawPanda(ctx, rx, -27, 23.5);

      ctx.restore();

      // Brushed brass/white pivot pin
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = balanced ? P.emerald : '#1e293b';
      ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.arc(cx, cy, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = balanced ? P.emerald : P.primary;
      ctx.beginPath(); ctx.arc(cx, cy, 2.8, 0, Math.PI * 2); ctx.fill();

      // Clean floating non-overlapping weight pills anchored above ends
      const lEndX = cx - Math.cos(tiltRad) * (half * 0.66);
      const lEndY = cy - Math.sin(tiltRad) * (half * 0.66);
      const rEndX = cx + Math.cos(tiltRad) * (half * 0.68);
      const rEndY = cy + Math.sin(tiltRad) * (half * 0.68);

      MathText.drawPill(ctx, lEndX, lEndY + 30, o.leftText || '78 + x kg', {
        size: 11.2, weight: '800', color: P.primaryDark, bg: '#eff6ff', border: P.primaryBorder, padX: 12, h: 26
      });
      MathText.drawPill(ctx, rEndX, rEndY + 30, o.rightText || '85 kg', {
        size: 11.2, weight: '800', color: P.amberDark, bg: '#fffbeb', border: P.amberBorder, padX: 12, h: 26
      });
      ctx.restore();
    },

    // --- Waffle Ice Cream Cone (g1_unit3 1-1) ---
    drawIceCreamCone(ctx, cx, cy, sc, flavorIdx) {
      const s = sc || 1;
      const flavors = [
        { hi: '#ffe4ec', mid: '#f472b6', lo: '#db2777', bd: '#be185d' }, // strawberry
        { hi: '#fefce8', mid: '#fde68a', lo: '#eab308', bd: '#a16207' }, // vanilla
        { hi: '#d1fae5', mid: '#6ee7b7', lo: '#10b981', bd: '#047857' }  // mint
      ];
      const fl = flavors[(flavorIdx || 0) % flavors.length];
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(s, s);
      this.groundShadow(ctx, 0, 26, 11, 3.5, 0.13);

      // Waffle cone
      const cg = ctx.createLinearGradient(-11, -2, 11, 24);
      cg.addColorStop(0, '#f3c778'); cg.addColorStop(1, '#c68332');
      ctx.fillStyle = cg; ctx.strokeStyle = '#92551b'; ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(-11, -2); ctx.lineTo(11, -2); ctx.lineTo(0, 24); ctx.closePath();
      ctx.fill();
      // Subtle waffle crosshatch clipped inside cone
      ctx.save(); ctx.clip();
      ctx.strokeStyle = 'rgba(146, 85, 27, 0.28)'; ctx.lineWidth = 0.9;
      for (let d = -14; d <= 18; d += 5.5) {
        ctx.beginPath(); ctx.moveTo(d, -4); ctx.lineTo(d + 14, 24); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(d, 24); ctx.lineTo(d + 14, -4); ctx.stroke();
      }
      ctx.restore();
      ctx.beginPath(); ctx.moveTo(-11, -2); ctx.lineTo(11, -2); ctx.lineTo(0, 24); ctx.closePath(); ctx.stroke();

      // Creamy ice-cream scoop + ruffled base
      const sg = ctx.createRadialGradient(-4, -14, 2, 0, -9, 14);
      sg.addColorStop(0, fl.hi); sg.addColorStop(0.65, fl.mid); sg.addColorStop(1, fl.lo);
      ctx.fillStyle = sg; ctx.strokeStyle = fl.bd; ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(0, -10, 12.2, Math.PI * 0.95, Math.PI * 2.05);
      ctx.arc(7.5, -3, 4.4, 0, Math.PI);
      ctx.arc(0, -2.5, 4.6, 0, Math.PI);
      ctx.arc(-7.5, -3, 4.4, 0, Math.PI);
      ctx.closePath();
      ctx.fill(); ctx.stroke();

      // Gloss highlight dot
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.beginPath(); ctx.ellipse(-4.5, -15, 3.6, 2.0, -0.45, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    },

    // --- Ceramic Piggy Bank + Floating 500₩ Coins ---
    drawPiggyBank(ctx, cx, cy, r) {
      ctx.save();
      ctx.translate(cx, cy);
      this.groundShadow(ctx, 0, r * 0.82, r * 0.95, r * 0.22, 0.14);

      // Stubby ceramic legs
      ctx.fillStyle = '#f472b6'; ctx.strokeStyle = '#be185d'; ctx.lineWidth = 1.4;
      fillStrokeBox(ctx, -r * 0.56, r * 0.42, r * 0.26, r * 0.34, 5, '#f472b6', '#be185d', 1.3);
      fillStrokeBox(ctx, r * 0.30, r * 0.42, r * 0.26, r * 0.34, 5, '#f472b6', '#be185d', 1.3);

      // Ears
      ctx.beginPath(); ctx.ellipse(-r * 0.48, -r * 0.56, r * 0.20, r * 0.26, -0.35, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(r * 0.48, -r * 0.56, r * 0.20, r * 0.26, 0.35, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

      // Ceramic body with glossy radial shading
      const pg = ctx.createRadialGradient(-r * 0.30, -r * 0.28, r * 0.12, 0, 0, r * 1.05);
      pg.addColorStop(0, '#ffe4ef'); pg.addColorStop(0.55, '#fbcfe8'); pg.addColorStop(1, '#f472b6');
      ctx.fillStyle = pg; ctx.strokeStyle = '#be185d'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.ellipse(0, 0, r * 0.96, r * 0.72, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

      // Gloss reflection arc
      ctx.strokeStyle = 'rgba(255,255,255,0.72)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(-r * 0.24, -r * 0.14, r * 0.44, Math.PI * 1.12, Math.PI * 1.48); ctx.stroke();

      // Coin slot + brass coin dropping in
      ctx.strokeStyle = '#831843'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-r * 0.24, -r * 0.50); ctx.lineTo(r * 0.24, -r * 0.50); ctx.stroke();
      this.drawEmbossedCoin(ctx, 0, -r * 0.96, r * 0.30, true, '500');

      // Snout + eyes + rosy cheeks
      ctx.fillStyle = '#f9a8d4'; ctx.strokeStyle = '#be185d'; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.ellipse(0, r * 0.14, r * 0.30, r * 0.21, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#831843';
      ctx.beginPath(); ctx.ellipse(-r * 0.09, r * 0.14, r * 0.045, r * 0.065, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(r * 0.09, r * 0.14, r * 0.045, r * 0.065, 0, 0, Math.PI * 2); ctx.fill();

      [-0.36, 0.36].forEach((sx) => {
        ctx.fillStyle = '#1e293b';
        ctx.beginPath(); ctx.arc(sx * r, -r * 0.10, r * 0.075, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(sx * r - r * 0.02, -r * 0.125, r * 0.025, 0, Math.PI * 2); ctx.fill();
      });
      ctx.restore();
    },

    // --- Editorial Alpine Mountain Scene (g2_ch4 1-1) ---
    drawMountainScene(ctx, rect, opts) {
      const o = opts || {};
      const { x, y, w, h } = rect;
      const alt = clamp(o.alt != null ? o.alt : 200, 0, 600);
      const temp = Number((20 - 0.006 * alt).toFixed(1));
      const ribH = 30;
      const mLeft = x + 28;
      const mRight = x + w - 106;
      const mBase = y + h - ribH - 22; // generous clearance above ribbon so '0m' is NEVER clipped!
      const mTop = y + 36;

      ctx.save();
      rrect(ctx, x, y, w, h, 14);
      ctx.clip();

      // Atmospheric soft sky gradient
      const sky = ctx.createLinearGradient(0, y, 0, y + h);
      sky.addColorStop(0, '#dbeafe');
      sky.addColorStop(0.58, '#eff6ff');
      sky.addColorStop(1, '#f0fdf4');
      ctx.fillStyle = sky;
      ctx.fillRect(x, y, w, h);

      // Soft translucent clouds
      const drawCloud = (cx, cy, s) => {
        ctx.fillStyle = 'rgba(255,255,255,0.78)';
        ctx.beginPath();
        ctx.arc(cx, cy, 13 * s, 0, Math.PI * 2);
        ctx.arc(cx + 14 * s, cy - 4 * s, 16 * s, 0, Math.PI * 2);
        ctx.arc(cx + 28 * s, cy, 12 * s, 0, Math.PI * 2);
        ctx.fill();
      };
      drawCloud(x + 62, y + 40, 0.95);
      drawCloud(x + w * 0.44, y + 26, 0.78);

      // Distant misty ridge layer
      ctx.fillStyle = 'rgba(148, 163, 184, 0.22)';
      ctx.beginPath();
      ctx.moveTo(x - 10, mBase + 16);
      ctx.lineTo(x + w * 0.24, y + h * 0.48);
      ctx.lineTo(x + w * 0.48, y + h * 0.58);
      ctx.lineTo(x + w * 0.72, y + h * 0.30);
      ctx.lineTo(x + w + 10, mBase + 16);
      ctx.closePath();
      ctx.fill();

      // Soft rolling meadow ground
      const groundG = ctx.createLinearGradient(0, mBase - 4, 0, y + h);
      groundG.addColorStop(0, '#d1fae5');
      groundG.addColorStop(1, '#a7f3d0');
      ctx.fillStyle = groundG;
      ctx.fillRect(x, mBase, w, y + h - mBase);

      // Main Mountain: Sunlit sage slope (left) + deep spruce shaded ridge (right)
      const slopeG = ctx.createLinearGradient(mLeft, mBase, mRight, mTop);
      slopeG.addColorStop(0, '#52b788');
      slopeG.addColorStop(0.58, '#40916c');
      slopeG.addColorStop(1, '#2d6a4f');
      ctx.fillStyle = slopeG;
      ctx.beginPath();
      ctx.moveTo(mLeft - 24, mBase);
      ctx.lineTo(mRight, mTop);
      ctx.lineTo(mRight + 12, mBase);
      ctx.closePath();
      ctx.fill();

      // Shaded right facet of peak for genuine 3D alpine volume
      ctx.fillStyle = '#1b4332';
      ctx.beginPath();
      ctx.moveTo(mRight, mTop);
      ctx.lineTo(mRight + 52, mBase);
      ctx.lineTo(mRight + 10, mBase);
      ctx.closePath();
      ctx.fill();

      // Crisp organic snow cap (lit white + cool glacial shadow side)
      const capY = mTop + (mBase - mTop) * 0.19;
      const capLX = mRight - (mRight - (mLeft - 24)) * 0.19;
      const capRX = mRight + 52 * 0.19;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(mRight, mTop);
      ctx.lineTo(capLX, capY);
      ctx.lineTo(capLX + 16, capY - 6);
      ctx.lineTo(mRight + 2, capY + 2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#e0f2fe';
      ctx.beginPath();
      ctx.moveTo(mRight, mTop);
      ctx.lineTo(mRight + 2, capY + 2);
      ctx.lineTo(capRX, capY - 2);
      ctx.closePath();
      ctx.fill();

      // Stylized subtle alpine pine trees at foothills
      const drawPine = (px, py, s) => {
        ctx.fillStyle = '#2d6a4f';
        ctx.beginPath(); ctx.moveTo(px, py - 18 * s); ctx.lineTo(px - 7 * s, py); ctx.lineTo(px + 7 * s, py); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#1b4332';
        ctx.beginPath(); ctx.moveTo(px, py - 18 * s); ctx.lineTo(px, py); ctx.lineTo(px + 7 * s, py); ctx.closePath(); ctx.fill();
      };
      drawPine(mRight - 14, mBase, 0.9);
      drawPine(mRight - 32, mBase, 0.68);
      drawPine(mLeft + 52, mBase, 0.75);

      // Subtle dashed altitude contour lines & clean slope trail
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(mLeft, mBase);
      ctx.lineTo(mRight - 10, mTop + 10);
      ctx.stroke();

      [0, 200, 400, 600].forEach((m) => {
        const r = m / 600;
        const mx = mLeft + r * (mRight - mLeft - 10);
        const my = mBase - r * (mBase - mTop - 10);
        if (m > 0) {
          ctx.save();
          ctx.strokeStyle = 'rgba(15, 23, 42, 0.10)';
          ctx.setLineDash([4, 4]);
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(x + w - 92, my); ctx.stroke();
          ctx.restore();
        }
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#1b4332';
        ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.arc(mx, my, 3.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        // Clean halo label with guaranteed visibility above ribbon
        const lx = m === 0 ? mx + 22 : mx + 10;
        const ly = m === 0 ? my + 1 : my + 15;
        MathText.draw(ctx, lx, ly, `${m} m`, {
          size: 10.2, weight: '700', color: '#14532d', align: 'center', halo: true
        });
      });

      // Draggable Hiker along slope
      const frac = alt / 600;
      const hx = mLeft + frac * (mRight - mLeft - 10);
      const hy = mBase - frac * (mBase - mTop - 10) - 18;
      this.drawHiker(ctx, hx, hy, 1.12);
      UI.drawDragPill(ctx, clamp(hx, x + 46, mRight - 22), Math.max(y + 18, hy - 34), '↗ 끌기', {
        color: P.primary, size: 9.8, h: 22
      });

      // Right-side Laboratory Glass Mercury Thermometer Card
      const cardW = 74;
      const cardX = x + w - cardW - 12;
      const cardY = y + 14;
      const cardH = h - ribH - 28;
      ctx.save();
      ctx.shadowColor = 'rgba(15,23,42,0.08)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 3;
      fillStrokeBox(ctx, cardX, cardY, cardW, cardH, 12, 'rgba(255,255,255,0.95)', 'rgba(203,213,225,0.75)', 1.1);
      ctx.restore();
      const mercR = o.mercuryRatio != null ? o.mercuryRatio : (temp - 14) / 8;
      this.drawGlassThermometer(ctx, cardX + cardW / 2 - 4, cardY + 18, cardH - 54, mercR, temp);
      MathText.draw(ctx, cardX + cardW / 2, cardY + cardH - 18, `${temp.toFixed(1)} °C`, {
        size: 12, weight: '800', color: temp >= 18 ? P.roseDark : P.primaryDark, align: 'center'
      });

      // Clean floating bottom readout ribbon inside scene
      const ribY = y + h - ribH - 8;
      fillStrokeBox(ctx, x + 12, ribY, w - 24, ribH, 9, 'rgba(255,255,255,0.94)', 'rgba(203,213,225,0.7)', 1);
      MathText.draw(ctx, x + w / 2, ribY + ribH / 2, `높이 x = ${alt} m  →  기온 y = ${temp.toFixed(1)} °C  (100 m마다 0.6 °C 하강)`, {
        size: 11.2, weight: '700', color: P.ink, align: 'center', maxW: w - 44
      });

      ctx.restore();
      rrect(ctx, x, y, w, h, 14);
      ctx.strokeStyle = 'rgba(148,163,184,0.45)';
      ctx.lineWidth = 1.15;
      ctx.stroke();

      return { mLeft, mRight, mBase, mTop, hx, hy };
    },

    drawHiker(ctx, cx, cy, scale) {
      const s = scale || 1;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(s, s);
      this.groundShadow(ctx, 1, 18, 11, 3.2, 0.18);
      // Shaded Backpack
      fillStrokeBox(ctx, -13, -9, 9, 15, 3.5, '#ea580c', '#9a3412', 1.2);
      // Boots & legs
      ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 2.8; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-2, 7); ctx.lineTo(-5.5, 16.5); ctx.moveTo(3, 7); ctx.lineTo(7, 16.5); ctx.stroke();
      // Jacket with highlight
      const jg = ctx.createLinearGradient(-6, -9, 7, 8);
      jg.addColorStop(0, '#3b82f6'); jg.addColorStop(1, '#1d4ed8');
      fillStrokeBox(ctx, -6, -9, 13, 17, 4.5, jg, '#1e3a8a', 1.2);
      // Head + Knit Beanie
      ctx.fillStyle = '#fed7aa'; ctx.strokeStyle = '#9a3412'; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.arc(1, -15, 6.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#e11d48';
      ctx.beginPath(); ctx.arc(1, -17, 6.6, Math.PI, 0); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.arc(1, -24, 2.2, 0, Math.PI * 2); ctx.fill();
      // Trekking pole
      ctx.strokeStyle = '#475569'; ctx.lineWidth = 1.7;
      ctx.beginPath(); ctx.moveTo(8, -2); ctx.lineTo(13, 17); ctx.stroke();
      ctx.restore();
    },

    drawGlassThermometer(ctx, cx, topY, h, ratio, tempC) {
      const clamped = clamp(ratio, 0.05, 1);
      const tubeW = 12, bulbR = 11.5;
      const bulbY = topY + h - bulbR;
      const tubeH = Math.max(30, h - bulbR - 4);
      const warm = tempC == null || tempC >= 18;
      const colHi = warm ? '#fb7185' : '#60a5fa';
      const colLo = warm ? '#e11d48' : '#2563eb';

      ctx.save();
      // Graduated scale ticks to the right
      ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 1.1;
      for (let i = 0; i <= 4; i++) {
        const ty = topY + 6 + (i / 4) * (tubeH - 14);
        const major = i % 2 === 0;
        ctx.beginPath(); ctx.moveTo(cx + tubeW / 2 + 3, ty); ctx.lineTo(cx + tubeW / 2 + (major ? 9 : 6), ty); ctx.stroke();
      }
      // Glass body
      fillStrokeBox(ctx, cx - tubeW / 2, topY, tubeW, tubeH + 6, tubeW / 2, '#f8fafc', '#64748b', 1.35);
      // Mercury column
      const fillH = Math.max(6, (tubeH - 8) * clamped);
      const mg = ctx.createLinearGradient(cx - 3, 0, cx + 3, 0);
      mg.addColorStop(0, colHi); mg.addColorStop(1, colLo);
      ctx.fillStyle = mg;
      rrect(ctx, cx - 3.2, topY + tubeH - fillH + 2, 6.4, fillH + 5, 3.2);
      ctx.fill();
      // Bulb
      const bg = ctx.createRadialGradient(cx - 3.5, bulbY - 3.5, 1.5, cx, bulbY, bulbR);
      bg.addColorStop(0, colHi); bg.addColorStop(1, colLo);
      ctx.fillStyle = bg; ctx.strokeStyle = '#475569'; ctx.lineWidth = 1.35;
      ctx.beginPath(); ctx.arc(cx, bulbY, bulbR, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      // Specular glass sheen
      ctx.fillStyle = 'rgba(255,255,255,0.62)';
      ctx.beginPath(); ctx.arc(cx - 3.5, bulbY - 3.5, 3.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(cx - tubeW / 2 + 2.2, topY + 6, 1.8, tubeH - 12);
      ctx.restore();
    },

    // --- Editorial Ocean Depth & Analog Pressure Gauge Scene (g2_ch4 2-1) ---
    drawOceanScene(ctx, rect, opts) {
      const o = opts || {};
      const { x, y, w, h } = rect;
      const depth = clamp(o.depth != null ? o.depth : 4, 0, 20);
      const atm = (1 + 0.1 * depth).toFixed(1);
      const ribH = 30;
      const surfY = y + 32;
      const depthSpan = Math.max(96, h - ribH - 72);

      ctx.save();
      rrect(ctx, x, y, w, h, 14);
      ctx.clip();

      // Morning sky above sea
      const skyG = ctx.createLinearGradient(0, y, 0, surfY);
      skyG.addColorStop(0, '#dbeafe'); skyG.addColorStop(1, '#f0f9ff');
      ctx.fillStyle = skyG; ctx.fillRect(x, y, w, surfY - y + 4);

      // Pelagic ocean gradient
      const seaG = ctx.createLinearGradient(0, surfY, 0, y + h);
      seaG.addColorStop(0, '#22a7e0');
      seaG.addColorStop(0.45, '#0369a1');
      seaG.addColorStop(1, '#0c2340');
      ctx.fillStyle = seaG; ctx.fillRect(x, surfY, w, y + h - surfY);

      // Underwater sunlit caustic shafts
      ctx.save();
      for (let i = 0; i < 4; i++) {
        const bx = x + 64 + i * (w * 0.2);
        const rayG = ctx.createLinearGradient(bx, surfY, bx - 40, surfY + depthSpan);
        rayG.addColorStop(0, 'rgba(224, 242, 254, 0.20)');
        rayG.addColorStop(1, 'rgba(224, 242, 254, 0)');
        ctx.fillStyle = rayG;
        ctx.beginPath();
        ctx.moveTo(bx, surfY); ctx.lineTo(bx + 36, surfY);
        ctx.lineTo(bx - 6, surfY + depthSpan); ctx.lineTo(bx - 52, surfY + depthSpan);
        ctx.closePath(); ctx.fill();
      }
      ctx.restore();

      // Gentle undulating sea surface highlight
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let wx = x; wx <= x + w; wx += 8) {
        const wy = surfY + Math.sin((wx - x) * 0.045) * 2.5;
        if (wx === x) ctx.moveTo(wx, wy); else ctx.lineTo(wx, wy);
      }
      ctx.stroke();

      // Subtle depth lines & crisp labels
      [0, 5, 10, 15, 20].forEach((dm) => {
        const dy = surfY + 14 + (dm / 20) * depthSpan;
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.moveTo(x + 50, dy); ctx.lineTo(x + w - 124, dy); ctx.stroke();
        ctx.setLineDash([]);
        MathText.draw(ctx, x + 28, dy, `${dm} m`, { size: 10.4, weight: '700', color: 'rgba(255,255,255,0.92)', align: 'center' });
      });

      // Detailed Scuba Diver
      const diverX = x + (w - 118) * 0.56;
      const diverY = surfY + 14 + (depth / 20) * depthSpan;
      this.drawScubaDiver(ctx, diverX, diverY, o.bubbleShift || 0);
      UI.drawDragPill(ctx, diverX, diverY + 26, '⇅ 끌기', { color: P.primary, size: 9.8, h: 22 });

      // Precision Analog Pressure Gauge Card
      const gx = x + w - 114, gw = 102, gh = 122, gy = y + 46;
      ctx.save();
      ctx.shadowColor = 'rgba(15,23,42,0.18)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 4;
      fillStrokeBox(ctx, gx, gy, gw, gh, 13, 'rgba(255,255,255,0.96)', 'rgba(186,230,253,0.85)', 1.2);
      ctx.restore();
      MathText.draw(ctx, gx + gw / 2, gy + 17, '수압계', { size: 11, weight: '800', color: P.sub, align: 'center' });

      // Gauge arc + graduated ticks + needle (supports spring-damped needleDepth)
      const dcx = gx + gw / 2, dcy = gy + 68, dr = 28;
      const needleDepth = o.needleDepth != null ? clamp(o.needleDepth, 0, 21) : depth;
      ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(dcx, dcy, dr, Math.PI, 0); ctx.stroke();
      const dialAng = Math.PI + (clamp(needleDepth, 0, 20) / 20) * Math.PI;
      ctx.strokeStyle = depth >= 14 ? P.rose : P.sky; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(dcx, dcy, dr, Math.PI, dialAng); ctx.stroke();

      for (let i = 0; i <= 4; i++) {
        const a = Math.PI + (i / 4) * Math.PI;
        ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(dcx + Math.cos(a) * (dr - 7), dcy + Math.sin(a) * (dr - 7));
        ctx.lineTo(dcx + Math.cos(a) * (dr - 3), dcy + Math.sin(a) * (dr - 3));
        ctx.stroke();
      }
      // Tapered gauge needle
      ctx.strokeStyle = P.rose; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(dcx, dcy);
      ctx.lineTo(dcx + Math.cos(dialAng) * (dr - 7), dcy + Math.sin(dialAng) * (dr - 7));
      ctx.stroke();
      ctx.fillStyle = P.ink; ctx.beginPath(); ctx.arc(dcx, dcy, 4, 0, Math.PI * 2); ctx.fill();

      MathText.draw(ctx, dcx, gy + gh - 20, `${atm} 기압`, { size: 12.6, weight: '800', color: P.primaryDark, align: 'center' });

      // Bottom readout ribbon
      const ribY = y + h - ribH - 8;
      fillStrokeBox(ctx, x + 12, ribY, w - 24, ribH, 9, 'rgba(255,255,255,0.95)', 'rgba(186,230,253,0.75)', 1);
      MathText.draw(ctx, x + w / 2, ribY + ribH / 2, `수심 x = ${depth} m  →  해수면 1기압 + 추가 압력 = ${atm} 기압`, {
        size: 11.2, weight: '700', color: P.ink, align: 'center', maxW: w - 44
      });

      ctx.restore();
      rrect(ctx, x, y, w, h, 14);
      ctx.strokeStyle = 'rgba(2,132,199,0.45)';
      ctx.lineWidth = 1.15;
      ctx.stroke();

      return { surfY, depthSpan, diverX, diverY };
    },

    drawScubaDiver(ctx, cx, cy, bubbleShift) {
      const bs = Number(bubbleShift) || 0;
      ctx.save();
      ctx.translate(cx, cy);
      // Rising glass bubbles (subtle buoyant oscillation when moving)
      [
        [20 + Math.sin(bs * 2.1) * 1.6, -12 - bs * 6, 2.8],
        [26 - Math.sin(bs * 1.7) * 1.8, -21 - bs * 9, 3.8],
        [21 + Math.cos(bs * 2.4) * 1.4, -31 - bs * 12, 2.2]
      ].forEach(([bx, by, br]) => {
        ctx.fillStyle = 'rgba(255,255,255,0.34)';
        ctx.strokeStyle = 'rgba(255,255,255,0.78)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      });
      // Flippers
      ctx.fillStyle = '#f59e0b'; ctx.strokeStyle = '#b45309'; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.moveTo(-16, -2); ctx.lineTo(-30, -8); ctx.lineTo(-29, 2); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-16, 4); ctx.lineTo(-30, 3); ctx.lineTo(-27, 11); ctx.closePath(); ctx.fill(); ctx.stroke();
      // Air tank with metallic band
      fillStrokeBox(ctx, -14, -12, 16, 7.5, 3.5, '#fbbf24', '#92400e', 1.15);
      // Wetsuit torso
      fillStrokeBox(ctx, -17, -5, 26, 11, 5.5, '#1e293b', '#38bdf8', 1.25);
      // Head + diving mask with glass glint
      ctx.fillStyle = '#fed7aa'; ctx.strokeStyle = '#78350f'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(13, -1, 7.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      fillStrokeBox(ctx, 11, -5.5, 9, 6.5, 3, '#7dd3fc', '#0284c7', 1.2);
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.fillRect(13, -4, 3.5, 1.8);
      ctx.restore();
    },

    // --- Editorial Upcycled Backpack (g2_ch8 1-2) ---
    drawBackpack(ctx, cx, cy, sc, colors) {
      const s = sc || 1;
      const c = colors || { main: '#f5c542', flap: '#e2ae2b', pocket: '#fae08c', stroke: '#7c5c12' };
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(s, s);
      this.groundShadow(ctx, 0, 22, 17, 4.2, 0.14);

      // Shoulder strap curves peeking at sides
      ctx.strokeStyle = c.stroke; ctx.lineWidth = 3.2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(-13, 3, 7, Math.PI * 0.6, Math.PI * 1.45); ctx.stroke();
      ctx.beginPath(); ctx.arc(13, 3, 7, -Math.PI * 0.45, Math.PI * 0.4); ctx.stroke();

      // Top carry handle loop
      ctx.strokeStyle = c.stroke; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.arc(0, -18, 6.5, Math.PI, 0); ctx.stroke();

      // Main rounded backpack body with soft shading
      const bg = ctx.createLinearGradient(-16, -18, 16, 20);
      bg.addColorStop(0, c.pocket); bg.addColorStop(0.45, c.main); bg.addColorStop(1, c.flap);
      ctx.fillStyle = bg; ctx.strokeStyle = c.stroke; ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-15, 18);
      ctx.lineTo(-15, -4);
      ctx.quadraticCurveTo(-15, -18, 0, -18);
      ctx.quadraticCurveTo(15, -18, 15, -4);
      ctx.lineTo(15, 18);
      ctx.quadraticCurveTo(15, 21, 11, 21);
      ctx.lineTo(-11, 21);
      ctx.quadraticCurveTo(-15, 21, -15, 18);
      ctx.closePath();
      ctx.fill(); ctx.stroke();

      // Front zippered pocket
      fillStrokeBox(ctx, -10.5, 4, 21, 12.5, 4, c.pocket, c.stroke, 1.25);
      // Zipper seam + small woven upcycle tag
      ctx.strokeStyle = c.stroke; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(-8, 7.5); ctx.lineTo(8, 7.5); ctx.stroke();
      fillStrokeBox(ctx, -4.5, -9, 9, 4.5, 1.5, 'rgba(255,255,255,0.85)', c.stroke, 0.9);
      ctx.restore();
    },

    // --- Editorial Upcycled Crossbody Bag (g2_ch8 1-2) ---
    drawCrossbag(ctx, cx, cy, sc, colors) {
      const s = sc || 1;
      const c = colors || { main: '#38b28a', flap: '#258c6b', light: '#81e6c3', stroke: '#134e3b' };
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(s, s);
      this.groundShadow(ctx, 0, 20, 19, 4, 0.14);

      // Arched crossbody shoulder strap
      ctx.strokeStyle = c.stroke; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-15, -4);
      ctx.quadraticCurveTo(-14, -24, 0, -24);
      ctx.quadraticCurveTo(14, -24, 15, -4);
      ctx.stroke();

      // Main satchel body
      const bg = ctx.createLinearGradient(-18, -6, 18, 18);
      bg.addColorStop(0, c.light); bg.addColorStop(0.5, c.main); bg.addColorStop(1, c.flap);
      fillStrokeBox(ctx, -18, -6, 36, 24, 7, bg, c.stroke, 1.6);

      // Fold-over flap with curved lower lip
      ctx.fillStyle = c.flap; ctx.strokeStyle = c.stroke; ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-18, -2);
      ctx.quadraticCurveTo(-18, -6, -13, -6);
      ctx.lineTo(13, -6);
      ctx.quadraticCurveTo(18, -6, 18, -2);
      ctx.lineTo(18, 4);
      ctx.quadraticCurveTo(0, 10, -18, 4);
      ctx.closePath();
      ctx.fill(); ctx.stroke();

      // Brass/white magnetic clasp buckle
      fillStrokeBox(ctx, -4, 3, 8, 7, 2.2, '#ffffff', c.stroke, 1.2);
      ctx.restore();
    },

    // --- 3D Beveled Die (g2_ch8) with optional tumble/hop roll physics ---
    drawBevelDie(ctx, cx, cy, sz, val, tint, opts) {
      const opt = opts || {};
      const t = opt.tumbleT != null ? clamp(opt.tumbleT, 0, 1) : 1;
      const airborne = t < 0.995;
      const hopY = airborne ? Math.sin(Math.PI * t) * Math.min(26, sz * 0.45) : 0;
      const spinAng = airborne ? (1 - t) * (1 - t) * Math.PI * 2.2 * (opt.dir || 1) : 0;
      const sc = airborne ? (1 + Math.sin(Math.PI * t) * 0.08) : 1;

      ctx.save();
      if (airborne) {
        this.groundShadow(ctx, cx, cy + sz * 0.56, sz * 0.46 * (1 - 0.32 * Math.sin(Math.PI * t)), 5.5, 0.16 * (1 - 0.45 * Math.sin(Math.PI * t)));
      }
      ctx.translate(cx, cy - hopY);
      if (spinAng) ctx.rotate(spinAng);
      if (sc !== 1) ctx.scale(sc, sc);

      const x = -sz / 2, y = -sz / 2, r = Math.max(5, sz * 0.2);
      ctx.shadowColor = 'rgba(15, 23, 42, 0.16)';
      ctx.shadowBlur = airborne ? 14 : 10;
      ctx.shadowOffsetY = airborne ? 6 : 3;
      const dg = ctx.createLinearGradient(x, y, x + sz, y + sz);
      dg.addColorStop(0, tint || '#ffffff');
      dg.addColorStop(1, tint ? tint : '#f1f5f9');
      fillStrokeBox(ctx, x, y, sz, sz, r, dg, '#334155', 1.6);
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;

      // Subtle inner bevel highlight
      rrect(ctx, x + 2, y + 2, sz - 4, sz - 4, Math.max(3, r - 2));
      ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.2; ctx.stroke();

      const pr = Math.max(2.3, sz * 0.088);
      const o = sz * 0.24;
      const pipMap = {
        1: [[0, 0]],
        2: [[-o, -o], [o, o]],
        3: [[-o, -o], [0, 0], [o, o]],
        4: [[-o, -o], [o, -o], [-o, o], [o, o]],
        5: [[-o, -o], [o, -o], [0, 0], [-o, o], [o, o]],
        6: [[-o, -o], [o, -o], [-o, 0], [o, 0], [-o, o], [o, o]]
      };
      (pipMap[val] || pipMap[1]).forEach(([dx, dy]) => {
        ctx.fillStyle = val === 1 ? P.rose : P.ink;
        ctx.beginPath(); ctx.arc(dx, dy, pr, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.28)';
        ctx.beginPath(); ctx.arc(dx - pr * 0.28, dy - pr * 0.28, pr * 0.34, 0, Math.PI * 2); ctx.fill();
      });
      ctx.restore();
    },

    // --- Metallic Embossed Coin (g2_ch8 & g1_unit3) with optional 3D parabolic flip ---
    drawEmbossedCoin(ctx, cx, cy, r, isHead, label, opts) {
      const opt = opts || {};
      const ft = opt.flipT != null ? clamp(opt.flipT, 0, 1) : 1;
      const flipping = ft < 0.995;
      const turns = opt.turns || 3;
      const hopY = flipping ? Math.sin(Math.PI * ft) * Math.min(30, r * 1.15) : 0;
      const cosPhase = flipping ? Math.cos(Math.PI * turns * ft) : 1;
      const sy = flipping ? Math.max(0.14, Math.abs(cosPhase)) : 1;
      const showHead = flipping ? (cosPhase >= 0 ? isHead : !isHead) : isHead;
      const showLbl = flipping ? (showHead ? '앞' : '뒤') : (label || (isHead ? '앞' : '뒤'));

      ctx.save();
      if (flipping) {
        this.groundShadow(ctx, cx, cy + r + 5, r * 0.9 * (1 - 0.35 * Math.sin(Math.PI * ft)), 4.5, 0.16 * (1 - 0.4 * Math.sin(Math.PI * ft)));
      }
      ctx.translate(cx, cy - hopY);
      ctx.scale(1, sy);

      ctx.shadowColor = 'rgba(15, 23, 42, 0.16)';
      ctx.shadowBlur = flipping ? 11 : 7; ctx.shadowOffsetY = flipping ? 4 : 2;
      const cg = ctx.createRadialGradient(-r * 0.32, -r * 0.32, r * 0.08, 0, 0, r);
      if (showHead) {
        cg.addColorStop(0, '#fef9c3'); cg.addColorStop(0.6, '#facc15'); cg.addColorStop(1, '#ca8a04');
      } else {
        cg.addColorStop(0, '#ffffff'); cg.addColorStop(0.6, '#cbd5e1'); cg.addColorStop(1, '#64748b');
      }
      ctx.fillStyle = cg;
      ctx.strokeStyle = showHead ? '#a16207' : '#475569';
      ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;

      // Milled inner rim
      ctx.strokeStyle = showHead ? 'rgba(133, 77, 14, 0.42)' : 'rgba(51, 65, 85, 0.36)';
      ctx.lineWidth = 1.15;
      ctx.setLineDash([2.2, 2.2]);
      ctx.beginPath(); ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);

      // Edge-on metallic specular flash during flip
      if (flipping && sy < 0.38) {
        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        ctx.beginPath(); ctx.arc(0, 0, r * 0.9, 0, Math.PI * 2); ctx.fill();
      } else {
        MathText.draw(ctx, 0, 0.5, showLbl, {
          size: Math.max(8.5, r * 0.54),
          weight: '800',
          color: showHead ? '#713f12' : '#1e293b',
          align: 'center'
        });
      }
      ctx.restore();
    },

    // --- Studio Spinner Wheel (g2_ch8) with optional motion sheen & tick kick ---
    drawStudioSpinner(ctx, cx, cy, R, sectors, angleRad, needleCol, opts) {
      const opt = opts || {};
      const n = sectors.length;
      const step = (Math.PI * 2) / n;
      const spinAng = angleRad + (opt.tickDeflect || 0);
      ctx.save();
      this.groundShadow(ctx, cx, cy + R + 7, R * 0.72, 7, 0.13);

      // Outer brushed slate bezel
      ctx.fillStyle = '#334155';
      ctx.beginPath(); ctx.arc(cx, cy, R + 5, 0, Math.PI * 2); ctx.fill();

      for (let i = 0; i < n; i++) {
        const a0 = -Math.PI / 2 + i * step;
        const a1 = a0 + step;
        ctx.fillStyle = sectors[i].bg;
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R, a0, a1); ctx.closePath(); ctx.fill(); ctx.stroke();
        const mid = (a0 + a1) / 2;
        const lr = R * 0.64;
        MathText.draw(ctx, cx + Math.cos(mid) * lr, cy + Math.sin(mid) * lr, sectors[i].label, {
          size: n >= 6 ? 10.2 : 11.8, weight: '800', color: P.ink, align: 'center', halo: true
        });
        // Brass peg at sector divider rim
        ctx.fillStyle = '#e2e8f0'; ctx.strokeStyle = '#475569'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(cx + Math.cos(a0) * (R - 2), cy + Math.sin(a0) * (R - 2), 2.3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      // Subtle radial dome gloss
      const dome = ctx.createRadialGradient(cx - R * 0.25, cy - R * 0.25, R * 0.1, cx, cy, R);
      dome.addColorStop(0, 'rgba(255,255,255,0.22)');
      dome.addColorStop(1, 'rgba(15,23,42,0.06)');
      ctx.fillStyle = dome;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();

      // Trailing motion arc glint when actively spinning
      if (opt.isSpinning) {
        ctx.save();
        ctx.strokeStyle = 'rgba(225, 29, 72, 0.24)';
        ctx.lineWidth = 6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.56, spinAng - 0.55, spinAng - 0.04);
        ctx.stroke();
        ctx.restore();
      }

      // Tapered pointer needle with shadow
      const tipX = cx + Math.cos(spinAng) * (R * 0.84);
      const tipY = cy + Math.sin(spinAng) * (R * 0.84);
      const perpX = -Math.sin(spinAng) * 4.5, perpY = Math.cos(spinAng) * 4.5;
      ctx.shadowColor = 'rgba(15,23,42,0.24)'; ctx.shadowBlur = 5; ctx.shadowOffsetY = 2;
      ctx.fillStyle = needleCol || P.rose;
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(cx + perpX, cy + perpY);
      ctx.lineTo(cx - Math.cos(spinAng) * 12, cy - Math.sin(spinAng) * 12);
      ctx.lineTo(cx - perpX, cy - perpY);
      ctx.closePath();
      ctx.fill();
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;

      // Center metallic cap
      ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(cx, cy, 6.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.restore();
      return { x: tipX, y: tipY };
    },

    // --- Cute Fish-Shaped Bungeoppang Pastry (g2_ch8 3-7) ---
    drawBungeoppang(ctx, cx, cy, w, h, isCream, selected) {
      ctx.save();
      ctx.translate(cx, cy);
      const rx = w * 0.36, ry = h * 0.42;
      const bg = ctx.createLinearGradient(0, -ry, 0, ry);
      if (isCream) {
        bg.addColorStop(0, '#fef08a'); bg.addColorStop(1, '#e5b84b');
      } else {
        bg.addColorStop(0, '#f3c083'); bg.addColorStop(1, '#c57a3c');
      }
      ctx.fillStyle = bg;
      ctx.strokeStyle = selected ? P.rose : (isCream ? '#a16207' : '#7c3f18');
      ctx.lineWidth = selected ? 2.4 : 1.5;

      // Fish body + tail fin
      ctx.beginPath();
      ctx.moveTo(rx * 0.72, 0);
      ctx.lineTo(rx * 1.32, -ry * 0.68);
      ctx.quadraticCurveTo(rx * 1.15, 0, rx * 1.32, ry * 0.68);
      ctx.closePath();
      ctx.fill(); ctx.stroke();

      ctx.beginPath();
      ctx.ellipse(-rx * 0.12, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();

      // Eye dot & waffle gill curve
      ctx.fillStyle = isCream ? '#854d0e' : '#5c2d0e';
      ctx.beginPath(); ctx.arc(-rx * 0.68, -ry * 0.16, 2.1, 0, Math.PI * 2); ctx.fill();
      MathText.draw(ctx, -rx * 0.02, 1, isCream ? '슈크림' : '팥', {
        size: 9.6, weight: '800', color: isCream ? '#713f12' : '#5c2d0e', align: 'center'
      });
      ctx.restore();
    },

    // --- Wave 2 Shared Editorial Vector Assets ---

    // Gravity-vertical Ferris Wheel (g1_coordinate 2-4) with optional pendulum gondola sway
    drawFerrisWheel(ctx, cx, cy, r, angleRad, opts) {
      const sway = (opts && opts.swayRad) ? clamp(opts.swayRad, -0.35, 0.35) : 0;
      ctx.save();
      this.groundShadow(ctx, cx, cy + r * 1.24, r * 0.92, 6, 0.14);
      // Steel A-frame support legs
      ctx.strokeStyle = '#475569'; ctx.lineWidth = 3.2; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx, cy); ctx.lineTo(cx - r * 0.58, cy + r * 1.20);
      ctx.moveTo(cx, cy); ctx.lineTo(cx + r * 0.58, cy + r * 1.20);
      ctx.stroke();
      // Cross brace + base plinth
      ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(cx - r * 0.36, cy + r * 0.74); ctx.lineTo(cx + r * 0.36, cy + r * 0.74); ctx.stroke();
      fillStrokeBox(ctx, cx - r * 0.78, cy + r * 1.16, r * 1.56, 7, 3.5, '#334155', '#1e293b', 1.1);

      // Concentric rim & subtle spokes
      ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2); ctx.stroke();

      for (let i = 0; i < 8; i++) {
        const a = angleRad + (i * Math.PI) / 4;
        const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
        const isA = i === 0;
        ctx.strokeStyle = isA ? P.rose : '#cbd5e1';
        ctx.lineWidth = isA ? 2.1 : 1.15;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(px, py); ctx.stroke();

        // Gravity-vertical hanging gondola with subtle pendulum sway on acceleration
        ctx.save();
        ctx.translate(px, py);
        if (sway) ctx.rotate(sway);
        ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 4); ctx.stroke();
        const gw = 16, gh = 13;
        ctx.save();
        ctx.shadowColor = 'rgba(15,23,42,0.14)'; ctx.shadowBlur = 4; ctx.shadowOffsetY = 1.5;
        fillStrokeBox(ctx, -gw / 2, 3, gw, gh, 4.5, isA ? P.rose : '#eff6ff', isA ? P.roseDark : P.primary, isA ? 1.5 : 1.2);
        ctx.restore();
        if (!isA) {
          ctx.fillStyle = 'rgba(255,255,255,0.85)';
          ctx.fillRect(-4.5, 5.5, 9, 4.5);
        } else {
          MathText.draw(ctx, 0, 9.8, 'A', { size: 8.6, weight: '800', color: '#ffffff', align: 'center' });
        }
        ctx.fillStyle = isA ? P.roseDark : '#475569';
        ctx.beginPath(); ctx.arc(0, 0, 2.2, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      // Center hub
      ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(cx, cy, 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.restore();
    },

    // Glass Water Bottle with Liquid Gradient, Specular Sheen & Sloshing Meniscus (g1_coordinate)
    _bottleLastPct: {},
    drawGlassBottle(ctx, cx, yBot, w, h, kind, pct, opts) {
      const opt = opts || {};
      const isPrev = !!opt.isPreview;
      const p = clamp(pct, 0, 1);
      const sloshKey = opt.sloshKey || `bottle_${kind}_${Math.round(cx)}`;
      if (!isPrev && window.rbMotion) {
        const prev = this._bottleLastPct[sloshKey];
        if (prev != null && Math.abs(prev - p) > 0.008) {
          const impulse = clamp((p - prev) * 26, -5.5, 5.5);
          window.rbMotion.kickWave(sloshKey, impulse, 3.1, 3.2);
        }
        this._bottleLastPct[sloshKey] = p;
      }
      const slosh = (!isPrev && opt.sloshAmp != null)
        ? opt.sloshAmp
        : ((!isPrev && window.rbMotion) ? window.rbMotion.wave(sloshKey, isPrev) : 0);

      ctx.save();
      this.groundShadow(ctx, cx, yBot + 4, w * 0.62, 5, 0.13);

      const shapePath = () => {
        ctx.beginPath();
        if (kind === 'A') {
          ctx.rect(cx - w / 2, yBot - h, w, h);
        } else if (kind === 'B') {
          ctx.moveTo(cx - w * 0.55, yBot);
          ctx.lineTo(cx - w * 0.26, yBot - h);
          ctx.lineTo(cx + w * 0.26, yBot - h);
          ctx.lineTo(cx + w * 0.55, yBot);
          ctx.closePath();
        } else {
          const nw = w * 0.42, mh = h * 0.52;
          ctx.moveTo(cx - w / 2, yBot);
          ctx.lineTo(cx - w / 2, yBot - mh);
          ctx.lineTo(cx - nw / 2, yBot - mh);
          ctx.lineTo(cx - nw / 2, yBot - h);
          ctx.lineTo(cx + nw / 2, yBot - h);
          ctx.lineTo(cx + nw / 2, yBot - mh);
          ctx.lineTo(cx + w / 2, yBot - mh);
          ctx.lineTo(cx + w / 2, yBot);
          ctx.closePath();
        }
      };

      let hFrac = p;
      if (kind === 'B') {
        hFrac = (1 - Math.sqrt(Math.max(0, 1 - 4 * 0.26 * 0.74 * p))) / (2 * 0.26);
      } else if (kind === 'C') {
        const vTot = 0.52 + 0.48 * 0.42;
        const vCur = p * vTot;
        hFrac = vCur <= 0.52 ? vCur : (0.52 + (vCur - 0.52) / 0.42);
      }

      ctx.save();
      shapePath();
      const glassG = ctx.createLinearGradient(cx - w / 2, yBot - h, cx + w / 2, yBot - h);
      glassG.addColorStop(0, '#eef6fc');
      glassG.addColorStop(0.28, '#ffffff');
      glassG.addColorStop(1, '#e6eff8');
      ctx.fillStyle = glassG;
      ctx.fill();
      ctx.clip();

      if (hFrac > 0.005) {
        const waterH = hFrac * h;
        const wy = yBot - waterH;
        const wg = ctx.createLinearGradient(0, wy, 0, yBot);
        wg.addColorStop(0, '#7dd3fc');
        wg.addColorStop(0.45, '#38bdf8');
        wg.addColorStop(1, '#0284c7');
        ctx.fillStyle = wg;

        // Sloshing water polygon with damped meniscus wave
        const leftX = cx - w * 0.7, rightX = cx + w * 0.7;
        ctx.beginPath();
        ctx.moveTo(leftX, yBot + 2);
        ctx.lineTo(leftX, wy - slosh * 0.85);
        ctx.bezierCurveTo(
          cx - w * 0.25, wy + slosh * 1.35,
          cx + w * 0.25, wy - slosh * 1.35,
          rightX, wy + slosh * 0.85
        );
        ctx.lineTo(rightX, yBot + 2);
        ctx.closePath();
        ctx.fill();

        // Shimmering meniscus highlight curve
        ctx.strokeStyle = 'rgba(224, 242, 254, 0.92)';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(leftX, wy - slosh * 0.85);
        ctx.bezierCurveTo(
          cx - w * 0.25, wy + slosh * 1.35,
          cx + w * 0.25, wy - slosh * 1.35,
          rightX, wy + slosh * 0.85
        );
        ctx.stroke();
      }
      // Vertical glass highlight stripe
      ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.fillRect(cx - w * 0.24, yBot - h + 3, Math.max(3, w * 0.12), h - 6);
      ctx.restore();

      shapePath();
      ctx.strokeStyle = '#334155'; ctx.lineWidth = 1.7; ctx.lineJoin = 'round'; ctx.stroke();
      // Top rim ellipse hint
      const topW = kind === 'A' ? w : (kind === 'B' ? w * 0.52 : w * 0.42);
      ctx.fillStyle = '#e2e8f0'; ctx.strokeStyle = '#334155'; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.ellipse(cx, yBot - h, topW / 2, 3.2, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

      MathText.draw(ctx, cx, yBot + 15, `물병 ${kind}`, { size: 10.6, weight: '800', color: P.ink, align: 'center' });
      ctx.restore();
      return hFrac;
    },

    // Editorial Athletics Stadium Track & Sprinter (g2_ch1_rational 0-1)
    drawStadiumScene(ctx, rect, opts) {
      const o = opts || {};
      const { x, y, w, h } = rect;
      const val = clamp(o.val != null ? o.val : 0.5, 0, 4);

      ctx.save();
      rrect(ctx, x, y, w, h, 14);
      ctx.clip();

      // Atmospheric morning sky
      const skyG = ctx.createLinearGradient(0, y, 0, y + h * 0.45);
      skyG.addColorStop(0, '#dbeafe'); skyG.addColorStop(1, '#f0f9ff');
      ctx.fillStyle = skyG; ctx.fillRect(x, y, w, h * 0.45);

      // Fluffy translucent clouds
      [[x + 76, y + 26, 0.9], [x + w - 78, y + 28, 0.8]].forEach(([cx, cy, s]) => {
        ctx.fillStyle = 'rgba(255,255,255,0.82)';
        ctx.beginPath();
        ctx.arc(cx, cy, 12 * s, 0, Math.PI * 2);
        ctx.arc(cx + 14 * s, cy - 3 * s, 15 * s, 0, Math.PI * 2);
        ctx.arc(cx + 28 * s, cy, 11 * s, 0, Math.PI * 2);
        ctx.fill();
      });

      // Architectural tiered stadium grandstand (soft muted slate)
      const standY = y + h * 0.27;
      const standH = 24;
      ctx.fillStyle = '#64748b'; ctx.fillRect(x, standY, w, standH);
      ctx.fillStyle = '#475569'; ctx.fillRect(x, standY + standH - 5, w, 5);
      ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1;
      for (let ry = standY + 6; ry < standY + standH - 4; ry += 6) {
        ctx.beginPath(); ctx.moveTo(x, ry); ctx.lineTo(x + w, ry); ctx.stroke();
      }
      // Subtle stadium awning overhang
      ctx.fillStyle = '#cbd5e1'; ctx.fillRect(x, standY - 4, w, 5);

      // Manicured muted sage infield turf
      const grassY = standY + standH;
      const grassH = 24;
      ctx.fillStyle = '#4ca678'; ctx.fillRect(x, grassY, w, grassH);
      ctx.fillStyle = '#3f9368';
      for (let gx = x; gx < x + w; gx += 40) ctx.fillRect(gx, grassY, 20, grassH);

      // Warm terracotta running track with subtle gradient & crisp lane lines
      const trackY = grassY + grassH;
      const trackG = ctx.createLinearGradient(0, trackY, 0, y + h);
      trackG.addColorStop(0, '#c85a32');
      trackG.addColorStop(0.55, '#b34a27');
      trackG.addColorStop(1, '#8c361a');
      ctx.fillStyle = trackG;
      ctx.fillRect(x, trackY, w, y + h - trackY);

      ctx.strokeStyle = 'rgba(255,255,255,0.72)'; ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x, trackY + 6); ctx.lineTo(x + w, trackY + 6);
      ctx.moveTo(x, trackY + 40); ctx.lineTo(x + w, trackY + 40);
      ctx.stroke();

      // Integrated precision number line
      const lineY = Math.min(y + h - 30, trackY + 60);
      const lx1 = x + 30, lx2 = x + w - 30, span = Math.max(80, lx2 - lx1);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(lx1, lineY); ctx.lineTo(lx2, lineY); ctx.stroke();

      for (let t = 0; t <= 40; t++) {
        const tx = lx1 + (t / 40) * span;
        const isInt = t % 10 === 0, isHalf = t % 5 === 0;
        ctx.strokeStyle = isInt ? '#ffffff' : (isHalf ? 'rgba(255,237,213,0.85)' : 'rgba(255,255,255,0.42)');
        ctx.lineWidth = isInt ? 2.1 : 1.05;
        ctx.beginPath();
        ctx.moveTo(tx, lineY - (isInt ? 9 : isHalf ? 6 : 3.5));
        ctx.lineTo(tx, lineY + (isInt ? 9 : isHalf ? 6 : 3.5));
        ctx.stroke();
        if (isInt) {
          MathText.draw(ctx, tx, lineY + 17, String(t / 10), { size: 11.8, weight: '800', color: '#ffffff', align: 'center' });
        }
      }

      // Sprinter sprite + drop marker + frosted pill P = val
      const px = lx1 + (val / 4) * span;
      this.groundShadow(ctx, px, trackY + 37, 13, 3.2, 0.25);
      // Stylized sprinter
      ctx.save();
      ctx.translate(px, trackY + 21);
      ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, 4); ctx.lineTo(-7, 15);
      ctx.moveTo(1, 4); ctx.lineTo(9, 13);
      ctx.stroke();
      // Jersey
      fillStrokeBox(ctx, -6, -8, 12, 13, 5, '#2563eb', '#1e3a8a', 1.2);
      // Arms pumping
      ctx.strokeStyle = '#fed7aa'; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(-4, -4); ctx.lineTo(-10, 1); ctx.moveTo(5, -4); ctx.lineTo(11, -7); ctx.stroke();
      // Head + headband
      ctx.fillStyle = '#fed7aa'; ctx.strokeStyle = '#9a3412'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(1, -14, 6.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#1e293b';
      ctx.beginPath(); ctx.arc(1, -16, 6.4, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
      ctx.strokeStyle = '#f43f5e'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-5, -15.5); ctx.lineTo(7, -15.5); ctx.stroke();
      ctx.restore();

      // Dashed vertical guide + glowing marker dot
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.6; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(px, trackY + 38); ctx.lineTo(px, lineY); ctx.stroke();
      ctx.restore();
      ctx.fillStyle = '#ffffff'; ctx.strokeStyle = P.primary; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(px, lineY, 6.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = P.primary; ctx.beginPath(); ctx.arc(px, lineY, 2.8, 0, Math.PI * 2); ctx.fill();

      const pillX = clamp(px, x + 52, x + w - 52);
      MathText.drawPill(ctx, pillX, y + 22, `P = ${val.toFixed(2)}`, {
        size: 11.4, weight: '800', color: P.primaryDark, bg: 'rgba(255,255,255,0.95)', border: P.primaryBorder, padX: 12, h: 26
      });

      ctx.restore();
      rrect(ctx, x, y, w, h, 14);
      ctx.strokeStyle = 'rgba(148,163,184,0.45)'; ctx.lineWidth = 1.15; ctx.stroke();
      return { lx1, lx2, span, trackY, lineY, px };
    },

    // Architectural A-Frame 2-Story Timber Log Cabin Backdrop (g2_ch7_similarity 3-1)
    drawLogCabinBackdrop(ctx, rect, A, B, C) {
      const { x, y, w, h } = rect;
      ctx.save();
      rrect(ctx, x, y, w, h, 14);
      ctx.clip();

      // Soft alpine sky
      const sky = ctx.createLinearGradient(0, y, 0, B.y);
      sky.addColorStop(0, '#dbeafe'); sky.addColorStop(1, '#f0f9ff');
      ctx.fillStyle = sky; ctx.fillRect(x, y, w, B.y - y + 4);

      // Soft clouds & distant hill silhouette
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath(); ctx.arc(x + 74, y + 36, 13, 0, Math.PI * 2); ctx.arc(x + 90, y + 32, 16, 0, Math.PI * 2); ctx.arc(x + 106, y + 36, 12, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(134, 189, 158, 0.28)';
      ctx.beginPath(); ctx.moveTo(x, B.y); ctx.quadraticCurveTo(x + w * 0.25, B.y - 42, x + w * 0.55, B.y - 12); ctx.quadraticCurveTo(x + w * 0.8, B.y - 48, x + w, B.y - 18); ctx.lineTo(x + w, B.y); ctx.closePath(); ctx.fill();

      // Muted sage meadow ground (no neon green!)
      const meadow = ctx.createLinearGradient(0, B.y, 0, y + h);
      meadow.addColorStop(0, '#86c5a3'); meadow.addColorStop(1, '#5ca17e');
      ctx.fillStyle = meadow; ctx.fillRect(x, B.y, w, y + h - B.y);

      // Contact shadow beneath cabin
      this.groundShadow(ctx, (B.x + C.x) / 2, B.y + 4, (C.x - B.x) * 0.54, 7, 0.16);

      // Warm timber-clad triangular A-frame body
      const woodG = ctx.createLinearGradient(A.x, A.y, A.x, B.y);
      woodG.addColorStop(0, '#fdf2d6'); woodG.addColorStop(1, '#f3d8a3');
      ctx.save();
      ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.lineTo(C.x, C.y); ctx.closePath();
      ctx.fillStyle = woodG; ctx.fill();
      ctx.clip();
      // Subtle horizontal timber log plank lines
      ctx.strokeStyle = 'rgba(146, 85, 27, 0.13)'; ctx.lineWidth = 1;
      for (let py = A.y + 14; py < B.y; py += 13) {
        ctx.beginPath(); ctx.moveTo(B.x, py); ctx.lineTo(C.x, py); ctx.stroke();
      }
      ctx.restore();

      // Warm lit attic circular window + arched timber door with brass knob
      const midX = (B.x + C.x) / 2;
      const atticY = A.y + (B.y - A.y) * 0.28;
      ctx.fillStyle = '#bae6fd'; ctx.strokeStyle = '#78350f'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(midX, atticY, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(midX - 10, atticY); ctx.lineTo(midX + 10, atticY); ctx.moveTo(midX, atticY - 10); ctx.lineTo(midX, atticY + 10); ctx.stroke();

      const dw = 28, dh = 36;
      fillStrokeBox(ctx, midX - dw / 2, B.y - dh, dw, dh, 6, '#9a5b2c', '#5c3314', 1.6);
      ctx.fillStyle = '#fde68a'; ctx.beginPath(); ctx.arc(midX + 7, B.y - dh / 2 + 2, 2.2, 0, Math.PI * 2); ctx.fill();

      // Crisp dark cedar roof eaves beams
      ctx.strokeStyle = '#6c3c18'; ctx.lineWidth = 4.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(B.x - 6, B.y + 2); ctx.lineTo(A.x, A.y - 2); ctx.lineTo(C.x + 6, C.y + 2); ctx.stroke();
      ctx.strokeStyle = '#784421'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(B.x, B.y); ctx.lineTo(C.x, C.y); ctx.stroke();

      ctx.restore();
      rrect(ctx, x, y, w, h, 14);
      ctx.strokeStyle = 'rgba(148,163,184,0.45)'; ctx.lineWidth = 1.15; ctx.stroke();
    },

    // Editorial Pizza Sector (g1_ch6_plane_figures)
    drawPizzaSector(ctx, cx, cy, r, a0, a1) {
      ctx.save();
      this.groundShadow(ctx, cx, cy + r * 0.25, r * 0.8, r * 0.22, 0.10);
      // Golden crust outer sector
      ctx.fillStyle = '#d98a3b'; ctx.strokeStyle = '#8c4b14'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, r, a0, a1); ctx.closePath(); ctx.fill(); ctx.stroke();
      // Cheese inner sector
      ctx.fillStyle = '#fde68a';
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, r * 0.86, a0, a1); ctx.closePath(); ctx.fill();
      // Pepperoni accents along midline
      const mid = (a0 + a1) / 2;
      [[0.44, 0], [0.68, -0.18], [0.68, 0.18]].forEach(([fr, da]) => {
        const ang = mid + da;
        if (ang > a0 + 0.08 && ang < a1 - 0.08) {
          ctx.fillStyle = '#dc2626';
          ctx.beginPath(); ctx.arc(cx + Math.cos(ang) * r * fr, cy + Math.sin(ang) * r * fr, Math.max(3, r * 0.085), 0, Math.PI * 2); ctx.fill();
        }
      });
      ctx.restore();
    },

    // =========================================================================
    // P2 Stage 3 Asset Pack Part 2 (18 Additional Editorial Vector Assets)
    // =========================================================================

    // 22. Silla Gyeongju Face-Patterned Roof-End Tile ('신라의 미소' 수막새, g2_geometry)
    drawSillaRoofTile(ctx, cx, cy, R, opts) {
      const o = opts || {};
      ctx.save();
      this.groundShadow(ctx, cx - R * 0.04, cy + R * 0.96, R * 0.78, 8, 0.15);

      // Broken museum terracotta silhouette (intact upper/left arc, fractured lower-right)
      ctx.beginPath();
      ctx.arc(cx, cy, R, Math.PI * 0.42, Math.PI * 1.98, false);
      ctx.quadraticCurveTo(cx + R * 0.44, cy + R * 0.24, cx + R * 0.26, cy + R * 0.62);
      ctx.quadraticCurveTo(cx + R * 0.12, cy + R * 0.88, cx + Math.cos(Math.PI * 0.42) * R, cy + Math.sin(Math.PI * 0.42) * R);
      ctx.closePath();

      const clay = ctx.createRadialGradient(cx - R * 0.28, cy - R * 0.28, R * 0.1, cx, cy, R * 1.05);
      clay.addColorStop(0, '#e9d3b8');
      clay.addColorStop(0.55, '#cfa87e');
      clay.addColorStop(1, '#9c6e46');
      ctx.fillStyle = clay;
      ctx.fill();
      ctx.strokeStyle = '#6f4828';
      ctx.lineWidth = 2.0;
      ctx.stroke();

      ctx.save();
      ctx.clip();
      // Carved raised bead rim ring
      ctx.strokeStyle = 'rgba(255, 245, 232, 0.55)';
      ctx.lineWidth = Math.max(2.5, R * 0.055);
      ctx.beginPath(); ctx.arc(cx, cy, R * 0.85, Math.PI * 0.46, Math.PI * 1.95); ctx.stroke();
      ctx.strokeStyle = 'rgba(105, 65, 34, 0.42)';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(cx, cy, R * 0.77, Math.PI * 0.48, Math.PI * 1.92); ctx.stroke();

      // Gentle archaic Silla smile relief (brows, calm eyes, nose bridge, subtle smile)
      ctx.strokeStyle = 'rgba(92, 54, 24, 0.52)';
      ctx.lineWidth = Math.max(1.8, R * 0.028);
      ctx.lineCap = 'round';
      // Left & right eyebrows + almond eyes
      ctx.beginPath();
      ctx.arc(cx - R * 0.24, cy - R * 0.12, R * 0.16, Math.PI * 1.18, Math.PI * 1.85);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx + R * 0.24, cy - R * 0.12, R * 0.16, Math.PI * 1.15, Math.PI * 1.82);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - R * 0.34, cy - R * 0.02); ctx.quadraticCurveTo(cx - R * 0.23, cy - R * 0.09, cx - R * 0.12, cy - R * 0.02);
      ctx.moveTo(cx + R * 0.12, cy - R * 0.02); ctx.quadraticCurveTo(cx + R * 0.23, cy - R * 0.09, cx + R * 0.34, cy - R * 0.02);
      ctx.stroke();
      // Sculpted nose & warm smile
      ctx.beginPath();
      ctx.moveTo(cx - R * 0.04, cy - R * 0.08); ctx.quadraticCurveTo(cx - R * 0.06, cy + R * 0.16, cx + R * 0.02, cy + R * 0.18);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - R * 0.22, cy + R * 0.30); ctx.quadraticCurveTo(cx - R * 0.02, cy + R * 0.44, cx + R * 0.18, cy + R * 0.30);
      ctx.stroke();

      // Subtle mineral speckle texture
      ctx.fillStyle = 'rgba(92, 54, 24, 0.12)';
      [[-0.45, -0.35], [0.38, -0.42], [-0.52, 0.22], [-0.18, 0.54], [0.12, -0.58]].forEach(([fx, fy]) => {
        ctx.beginPath(); ctx.arc(cx + fx * R, cy + fy * R, Math.max(1.4, R * 0.022), 0, Math.PI * 2); ctx.fill();
      });
      ctx.restore();
      ctx.restore();
    },

    // 23. Architectural Steel Warren Bridge Truss (g2_geometry / g2_ch6)
    drawBridgeTruss(ctx, rect, opts) {
      const { x, y, w, h } = rect;
      const bays = (opts && opts.bays) || 4;
      const topY = y + h * 0.24, botY = y + h * 0.78;
      const span = w - 36, x0 = x + 18, step = span / bays;
      ctx.save();
      this.groundShadow(ctx, x + w / 2, botY + 12, span * 0.48, 6, 0.12);
      ctx.strokeStyle = '#334155'; ctx.lineWidth = 3.8; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      // Top & bottom chords
      ctx.beginPath();
      ctx.moveTo(x0 + step * 0.5, topY); ctx.lineTo(x0 + span - step * 0.5, topY);
      ctx.moveTo(x0, botY); ctx.lineTo(x0 + span, botY);
      ctx.stroke();
      // Diagonal Warren web struts
      ctx.strokeStyle = '#475569'; ctx.lineWidth = 2.6;
      ctx.beginPath();
      for (let i = 0; i < bays; i++) {
        const bx = x0 + i * step;
        ctx.moveTo(bx, botY); ctx.lineTo(bx + step * 0.5, topY); ctx.lineTo(bx + step, botY);
      }
      ctx.stroke();
      // Riveted gusset pins
      for (let i = 0; i <= bays; i++) {
        const bx = x0 + i * step;
        ctx.fillStyle = '#e2e8f0'; ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.arc(bx, botY, 4.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        if (i < bays) {
          ctx.beginPath(); ctx.arc(bx + step * 0.5, topY, 4.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
      }
      ctx.restore();
    },

    // 24. Studio Brushed-Bezel Analog Wall Clock (g1_ch5 / g2_ch1 / g2_ch6 / g2_ch7)
    drawAnalogClock(ctx, cx, cy, r, hour, min, opts) {
      const o = opts || {};
      const hAng = ((hour % 12) + min / 60) * (Math.PI / 6) - Math.PI / 2;
      const mAng = (min / 60) * Math.PI * 2 - Math.PI / 2;
      ctx.save();
      this.groundShadow(ctx, cx, cy + r + 5, r * 0.72, 5.5, 0.13);
      // Outer bezel
      const bz = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
      bz.addColorStop(0, '#475569'); bz.addColorStop(1, '#1e293b');
      ctx.fillStyle = bz;
      ctx.beginPath(); ctx.arc(cx, cy, r + 4.5, 0, Math.PI * 2); ctx.fill();
      // Dial face
      ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

      // Optional shaded sector between hour & minute hand
      if (o.showAngle) {
        let diff = mAng - hAng;
        while (diff < 0) diff += Math.PI * 2;
        const ccw = diff > Math.PI;
        ctx.fillStyle = 'rgba(37, 99, 235, 0.14)';
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, r * 0.44, hAng, mAng, ccw); ctx.closePath(); ctx.fill();
      }
      // 12 hour ticks
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6 - Math.PI / 2;
        const maj = i % 3 === 0;
        ctx.strokeStyle = maj ? '#1e293b' : '#94a3b8';
        ctx.lineWidth = maj ? 2.1 : 1.1;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r * (maj ? 0.78 : 0.85), cy + Math.sin(a) * r * (maj ? 0.78 : 0.85));
        ctx.lineTo(cx + Math.cos(a) * r * 0.93, cy + Math.sin(a) * r * 0.93);
        ctx.stroke();
      }
      // Hour & Minute hands
      ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 3.2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(hAng) * r * 0.52, cy + Math.sin(hAng) * r * 0.52); ctx.stroke();
      ctx.strokeStyle = P.primary; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(mAng) * r * 0.76, cy + Math.sin(mAng) * r * 0.76); ctx.stroke();
      ctx.fillStyle = P.rose;
      ctx.beginPath(); ctx.arc(cx, cy, 3.6, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    },

    // 25. Layered East Sea Dokdo Twin Peaks & Submarine Cliff Backdrop (g1_unit2_integers)
    drawDokdoIsland(ctx, rect, opts) {
      const { x, y, w, h } = rect;
      const seaY = (opts && opts.seaY != null) ? opts.seaY : (y + h * 0.52);
      const waveOff = (opts && opts.waveOff) || 0;
      ctx.save();
      rrect(ctx, x, y, w, h, 14);
      ctx.clip();

      // Morning sky
      const sky = ctx.createLinearGradient(0, y, 0, seaY);
      sky.addColorStop(0, '#dbeafe'); sky.addColorStop(1, '#f0f9ff');
      ctx.fillStyle = sky; ctx.fillRect(x, y, w, seaY - y + 2);

      // Soft clouds & distant seagulls
      ctx.fillStyle = 'rgba(255,255,255,0.82)';
      [[x + w * 0.18, y + 28, 0.9], [x + w * 0.76, y + 24, 0.78]].forEach(([cx, cy, s]) => {
        ctx.beginPath(); ctx.arc(cx, cy, 11 * s, 0, Math.PI * 2); ctx.arc(cx + 14 * s, cy - 3 * s, 14 * s, 0, Math.PI * 2); ctx.arc(cx + 28 * s, cy, 10 * s, 0, Math.PI * 2); ctx.fill();
      });
      ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1.3; ctx.lineCap = 'round';
      [[x + w * 0.36, y + 34], [x + w * 0.42, y + 27]].forEach(([gx, gy]) => {
        ctx.beginPath(); ctx.moveTo(gx - 6, gy + 2); ctx.quadraticCurveTo(gx - 3, gy - 2, gx, gy + 1); ctx.quadraticCurveTo(gx + 3, gy - 2, gx + 6, gy + 2); ctx.stroke();
      });

      // Pelagic East Sea underwater gradient
      const sea = ctx.createLinearGradient(0, seaY, 0, y + h);
      sea.addColorStop(0, '#22a7e0'); sea.addColorStop(0.5, '#0369a1'); sea.addColorStop(1, '#0b2545');
      ctx.fillStyle = sea; ctx.fillRect(x, seaY, w, y + h - seaY);

      // Basalt Seodo (West Peak) & Dongdo (East Peak) + underwater seamount root
      const islCx = x + w * 0.46;
      const seamountG = ctx.createLinearGradient(0, seaY, 0, y + h);
      seamountG.addColorStop(0, '#334155'); seamountG.addColorStop(1, '#1e293b');
      ctx.fillStyle = seamountG;
      ctx.beginPath();
      ctx.moveTo(islCx - 98, seaY); ctx.lineTo(islCx - 135, y + h); ctx.lineTo(islCx + 145, y + h); ctx.lineTo(islCx + 96, seaY);
      ctx.closePath(); ctx.fill();

      // Seodo peak (left, taller)
      const rockL = ctx.createLinearGradient(islCx - 85, seaY - 68, islCx - 10, seaY);
      rockL.addColorStop(0, '#64748b'); rockL.addColorStop(0.45, '#475569'); rockL.addColorStop(1, '#334155');
      ctx.fillStyle = rockL;
      ctx.beginPath();
      ctx.moveTo(islCx - 92, seaY); ctx.lineTo(islCx - 66, seaY - 56); ctx.lineTo(islCx - 42, seaY - 68); ctx.lineTo(islCx - 12, seaY - 30); ctx.lineTo(islCx - 4, seaY);
      ctx.closePath(); ctx.fill();
      // Sage vegetation cap on Seodo
      ctx.fillStyle = '#48936a';
      ctx.beginPath(); ctx.moveTo(islCx - 62, seaY - 52); ctx.lineTo(islCx - 42, seaY - 68); ctx.lineTo(islCx - 24, seaY - 46); ctx.quadraticCurveTo(islCx - 44, seaY - 42, islCx - 62, seaY - 52); ctx.closePath(); ctx.fill();

      // Dongdo peak (right)
      const rockR = ctx.createLinearGradient(islCx + 10, seaY - 48, islCx + 92, seaY);
      rockR.addColorStop(0, '#78716c'); rockR.addColorStop(1, '#44403c');
      ctx.fillStyle = rockR;
      ctx.beginPath();
      ctx.moveTo(islCx + 8, seaY); ctx.lineTo(islCx + 26, seaY - 42); ctx.lineTo(islCx + 56, seaY - 48); ctx.lineTo(islCx + 86, seaY - 22); ctx.lineTo(islCx + 94, seaY);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#52a376';
      ctx.beginPath(); ctx.moveTo(islCx + 28, seaY - 40); ctx.lineTo(islCx + 56, seaY - 48); ctx.lineTo(islCx + 72, seaY - 34); ctx.closePath(); ctx.fill();

      // Shimmering sea surface wave line
      ctx.strokeStyle = 'rgba(255,255,255,0.82)'; ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let wx = x; wx <= x + w; wx += 8) {
        const wy = seaY + Math.sin((wx - x) * 0.045 + waveOff) * 2.4;
        if (wx === x) ctx.moveTo(wx, wy); else ctx.lineTo(wx, wy);
      }
      ctx.stroke();

      ctx.restore();
      rrect(ctx, x, y, w, h, 14);
      ctx.strokeStyle = 'rgba(148,163,184,0.45)'; ctx.lineWidth = 1.15; ctx.stroke();
      return { seaY };
    },

    // 26. Editorial Streamlined Prime Train & Rail Sleepers (g1_unit1_prime / g1_ch8)
    drawPrimeTrain(ctx, x, y, w, h, opts) {
      const o = opts || {};
      const cars = Math.max(1, Math.min(4, o.cars || 2));
      const labels = o.labels || [];
      ctx.save();
      // Rail track + wooden sleepers
      const railY = y + h - 6;
      ctx.fillStyle = '#94a3b8'; ctx.fillRect(x, railY, w, 2.5);
      ctx.fillStyle = '#cbd5e1';
      for (let sx = x + 6; sx < x + w - 6; sx += 14) ctx.fillRect(sx, railY + 2.5, 6, 3.2);

      const gap = 5;
      const carW = Math.min(72, (w - 16 - gap * (cars - 1)) / cars);
      const carH = Math.max(24, h - 18);
      const startX = x + (w - (carW * cars + gap * (cars - 1))) / 2;
      const bodyY = railY - carH - 4;

      for (let i = 0; i < cars; i++) {
        const cx = startX + i * (carW + gap);
        const isLoco = i === cars - 1;
        const bg = ctx.createLinearGradient(cx, bodyY, cx, bodyY + carH);
        bg.addColorStop(0, isLoco ? '#3b82f6' : '#f8fafc');
        bg.addColorStop(1, isLoco ? '#1d4ed8' : '#e2e8f0');
        fillStrokeBox(ctx, cx, bodyY, carW, carH, isLoco ? 9 : 6, bg, isLoco ? '#1e3a8a' : '#64748b', 1.4);
        // Stripe & window
        ctx.fillStyle = isLoco ? '#93c5fd' : '#bae6fd';
        rrect(ctx, cx + 6, bodyY + 5, carW - 12, Math.max(7, carH * 0.34), 3); ctx.fill();
        if (labels[i] != null) {
          MathText.draw(ctx, cx + carW / 2, bodyY + carH * 0.72, String(labels[i]), {
            size: 10.2, weight: '800', color: isLoco ? '#ffffff' : P.ink, align: 'center'
          });
        }
        // Wheels
        ctx.fillStyle = '#1e293b';
        ctx.beginPath(); ctx.arc(cx + carW * 0.25, railY - 2, 4, 0, Math.PI * 2); ctx.arc(cx + carW * 0.75, railY - 2, 4, 0, Math.PI * 2); ctx.fill();
        if (i < cars - 1) {
          ctx.strokeStyle = '#475569'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(cx + carW, bodyY + carH * 0.65); ctx.lineTo(cx + carW + gap, bodyY + carH * 0.65); ctx.stroke();
        }
      }
      ctx.restore();
    },

    // 27. Translucent Microscope Bacteria Cell (g1_unit1_prime / g2_ch2_polynomial)
    drawBacteriaCell(ctx, cx, cy, r, opts) {
      const o = opts || {};
      const col = o.color || '#10b981';
      ctx.save();
      const g = ctx.createRadialGradient(cx - r * 0.28, cy - r * 0.28, r * 0.08, cx, cy, r);
      g.addColorStop(0, '#ecfdf5');
      g.addColorStop(0.55, o.soft || 'rgba(16, 185, 129, 0.38)');
      g.addColorStop(1, col);
      ctx.fillStyle = g;
      ctx.strokeStyle = o.stroke || '#047857';
      ctx.lineWidth = Math.max(1.1, r * 0.14);
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      // Nucleus & glossy membrane glint
      ctx.fillStyle = o.nucleus || 'rgba(4, 120, 87, 0.55)';
      ctx.beginPath(); ctx.arc(cx + r * 0.14, cy + r * 0.10, Math.max(1.6, r * 0.32), 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.72)';
      ctx.beginPath(); ctx.arc(cx - r * 0.32, cy - r * 0.30, Math.max(1.2, r * 0.22), 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    },

    // 28. Beveled Ivory Domino Tile (g1_unit2_integers)
    drawDominoTile(ctx, cx, cy, w, h, topVal, botVal, opts) {
      const o = opts || {};
      const x = cx - w / 2, y = cy - h / 2;
      ctx.save();
      ctx.shadowColor = 'rgba(15, 23, 42, 0.14)'; ctx.shadowBlur = 7; ctx.shadowOffsetY = 2;
      const bg = ctx.createLinearGradient(x, y, x + w, y + h);
      bg.addColorStop(0, '#ffffff'); bg.addColorStop(1, '#f1f5f9');
      fillStrokeBox(ctx, x, y, w, h, 8, bg, o.border || '#334155', 1.5);
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      // Brass center divider
      ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(x + 5, cy); ctx.lineTo(x + w - 5, cy); ctx.stroke();
      MathText.draw(ctx, cx, y + h * 0.26, String(topVal), { size: o.size || 11, weight: '800', color: o.topColor || P.primaryDark, align: 'center' });
      MathText.draw(ctx, cx, y + h * 0.74, String(botVal), { size: o.size || 11, weight: '800', color: o.botColor || P.roseDark, align: 'center' });
      ctx.restore();
    },

    // 29. Crisp Linen-Stock Playing / Number Card (G1/G2 card selection scenes)
    drawPlayingCard(ctx, cx, cy, w, h, label, opts) {
      const o = opts || {};
      const lift = o.selected ? -4 : 0;
      const x = cx - w / 2, y = cy - h / 2 + lift;
      ctx.save();
      ctx.shadowColor = o.selected ? 'rgba(37, 99, 235, 0.22)' : 'rgba(15, 23, 42, 0.12)';
      ctx.shadowBlur = o.selected ? 11 : 6;
      ctx.shadowOffsetY = o.selected ? 4 : 2;
      fillStrokeBox(ctx, x, y, w, h, 9, o.bg || '#ffffff', o.selected ? P.primary : (o.border || '#cbd5e1'), o.selected ? 2.1 : 1.3);
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      // Subtle inner linen frame
      rrect(ctx, x + 3.5, y + 3.5, w - 7, h - 7, 6);
      ctx.strokeStyle = o.selected ? 'rgba(37,99,235,0.22)' : 'rgba(148,163,184,0.22)';
      ctx.lineWidth = 1; ctx.stroke();
      if (o.corner) {
        MathText.draw(ctx, x + 9, y + 12, String(o.corner), { size: 8.6, weight: '700', color: o.color || P.muted, align: 'left' });
      }
      MathText.draw(ctx, cx, y + h / 2 + 1, String(label), {
        size: o.size || 13, weight: '800', color: o.color || (o.selected ? P.primaryDark : P.ink), align: 'center', maxW: w - 12
      });
      ctx.restore();
    },

    // 30. Natural Wood-Grain Traditional Yut Stick (g2_ch1 / g2_ch8 0-4)
    drawYutStick(ctx, cx, cy, w, h, isFlat, opts) {
      const o = opts || {};
      const x = cx - w / 2, y = cy - h / 2;
      ctx.save();
      this.groundShadow(ctx, cx, cy + h / 2 + 4, w * 0.48, 3.5, 0.14);
      const wg = ctx.createLinearGradient(x, y, x + w, y);
      if (isFlat) {
        wg.addColorStop(0, '#fef3c7'); wg.addColorStop(0.5, '#fde68a'); wg.addColorStop(1, '#f3d285');
      } else {
        wg.addColorStop(0, '#a46434'); wg.addColorStop(0.45, '#c98850'); wg.addColorStop(1, '#7c451c');
      }
      fillStrokeBox(ctx, x, y, w, h, Math.min(w * 0.46, 10), wg, '#78350f', 1.5);
      if (isFlat) {
        // Subtle carved x marks on flat face
        ctx.strokeStyle = 'rgba(146, 64, 14, 0.48)'; ctx.lineWidth = 1.4; ctx.lineCap = 'round';
        [-0.26, 0, 0.26].forEach((fy) => {
          const my = cy + fy * h, d = Math.min(4.2, w * 0.22);
          ctx.beginPath(); ctx.moveTo(cx - d, my - d); ctx.lineTo(cx + d, my + d); ctx.moveTo(cx + d, my - d); ctx.lineTo(cx - d, my + d); ctx.stroke();
        });
      } else {
        // Curved wood highlight spine
        ctx.strokeStyle = 'rgba(255, 251, 235, 0.36)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(cx - w * 0.16, y + 6); ctx.lineTo(cx - w * 0.16, y + h - 6); ctx.stroke();
      }
      ctx.restore();
    },

    // 31. Molded Cocoa Chocolate Bar (g2_ch8_probability)
    drawChocolateBar(ctx, cx, cy, w, h, rows, cols, opts) {
      const r = rows || 2, c = cols || 4;
      const x = cx - w / 2, y = cy - h / 2;
      ctx.save();
      this.groundShadow(ctx, cx, y + h + 5, w * 0.48, 4.5, 0.15);
      fillStrokeBox(ctx, x, y, w, h, 6, '#5c3317', '#3b1e0a', 1.6);
      const cw = (w - 8) / c, ch = (h - 8) / r;
      for (let ri = 0; ri < r; ri++) {
        for (let ci = 0; ci < c; ci++) {
          const sx = x + 4 + ci * cw + 1.5, sy = y + 4 + ri * ch + 1.5;
          fillStrokeBox(ctx, sx, sy, cw - 3, ch - 3, 3, '#7b4622', '#4a250d', 1.1);
          ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(sx + 2, sy + 2); ctx.lineTo(sx + cw - 5, sy + 2); ctx.stroke();
        }
      }
      ctx.restore();
    },

    // 32. Glossy Editorial Crimson Apple (g1_ch8_statistics)
    drawAppleFruit(ctx, cx, cy, r, opts) {
      ctx.save();
      this.groundShadow(ctx, cx, cy + r * 0.96, r * 0.72, 3.5, 0.14);
      const ag = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
      ag.addColorStop(0, '#fb7185'); ag.addColorStop(0.55, '#e11d48'); ag.addColorStop(1, '#9f1239');
      ctx.fillStyle = ag; ctx.strokeStyle = '#881337'; ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 0.68);
      ctx.bezierCurveTo(cx + r * 0.85, cy - r * 1.02, cx + r * 1.12, cy + r * 0.45, cx, cy + r * 0.92);
      ctx.bezierCurveTo(cx - r * 1.12, cy + r * 0.45, cx - r * 0.85, cy - r * 1.02, cx, cy - r * 0.68);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      // Stem & leaf
      ctx.strokeStyle = '#78350f'; ctx.lineWidth = 2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(cx, cy - r * 0.66); ctx.quadraticCurveTo(cx + 2, cy - r * 1.08, cx + 4, cy - r * 1.14); ctx.stroke();
      ctx.fillStyle = '#2f855a';
      ctx.beginPath(); ctx.ellipse(cx + r * 0.34, cy - r * 0.92, r * 0.32, r * 0.14, -0.4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath(); ctx.ellipse(cx - r * 0.34, cy - r * 0.24, r * 0.16, r * 0.28, -0.3, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    },

    // 33. Silvered Beveled Optical Mirror Plate (g1_ch5_geometry_base)
    drawMirrorPlate(ctx, x1, y1, x2, y2, opts) {
      const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      const side = (opts && opts.hatchSide) || 1;
      ctx.save();
      // Diagonal hatch backing
      ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 1.1;
      for (let t = 6; t < len - 4; t += 10) {
        const px = x1 + (dx * t) / len, py = y1 + (dy * t) / len;
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + nx * 8 * side - (dx / len) * 5, py + ny * 8 * side - (dy / len) * 5); ctx.stroke();
      }
      // Luminous glass face
      ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 4.2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      ctx.strokeStyle = '#e0f2fe'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(x1 - nx * 1.1 * side, y1 - ny * 1.1 * side); ctx.lineTo(x2 - nx * 1.1 * side, y2 - ny * 1.1 * side); ctx.stroke();
      ctx.restore();
    },

    // 34. Wax Pillar Candle with Multi-Layered Flame (g2_ch4 / g2_ch7)
    drawCandleFlame(ctx, cx, yBot, w, h, burnRatio, opts) {
      const rem = clamp(1 - (burnRatio || 0), 0.12, 1);
      const curH = Math.max(18, h * rem);
      const topY = yBot - curH;
      ctx.save();
      this.groundShadow(ctx, cx, yBot + 4, w * 0.72, 4.5, 0.14);
      const wg = ctx.createLinearGradient(cx - w / 2, 0, cx + w / 2, 0);
      wg.addColorStop(0, '#fffbeb'); wg.addColorStop(0.65, '#fef3c7'); wg.addColorStop(1, '#e5d4a6');
      fillStrokeBox(ctx, cx - w / 2, topY, w, curH, 4, wg, '#b45309', 1.3);
      // Wick
      ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(cx, topY); ctx.lineTo(cx, topY - 6); ctx.stroke();
      // Glowing teardrop flame
      const halo = ctx.createRadialGradient(cx, topY - 14, 2, cx, topY - 14, 22);
      halo.addColorStop(0, 'rgba(251, 191, 36, 0.42)'); halo.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(cx, topY - 14, 22, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f97316';
      ctx.beginPath(); ctx.moveTo(cx, topY - 24); ctx.quadraticCurveTo(cx + 8, topY - 12, cx, topY - 6); ctx.quadraticCurveTo(cx - 8, topY - 12, cx, topY - 24); ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath(); ctx.moveTo(cx, topY - 19); ctx.quadraticCurveTo(cx + 4, topY - 11, cx, topY - 7); ctx.quadraticCurveTo(cx - 4, topY - 11, cx, topY - 19); ctx.fill();
      ctx.restore();
    },

    // 35. Layered Botanical Tree & Cast Solar Shadow (g2_ch7_similarity)
    drawTreeShadow(ctx, baseX, baseY, h, shadowLen, opts) {
      ctx.save();
      if (shadowLen && shadowLen > 4) {
        ctx.fillStyle = 'rgba(30, 41, 59, 0.14)';
        ctx.beginPath();
        ctx.moveTo(baseX, baseY + 2);
        ctx.lineTo(baseX + shadowLen, baseY + 2);
        ctx.lineTo(baseX + shadowLen * 0.88, baseY - 6);
        ctx.lineTo(baseX + 4, baseY - 4);
        ctx.closePath(); ctx.fill();
      }
      // Textured trunk
      const tw = Math.max(8, h * 0.11);
      fillStrokeBox(ctx, baseX - tw / 2, baseY - h * 0.56, tw, h * 0.56, 3, '#8b5a2b', '#5c3a18', 1.3);
      // Multi-puff sage canopy
      const r = h * 0.30;
      const cy = baseY - h * 0.68;
      ctx.fillStyle = '#2f855a';
      ctx.beginPath(); ctx.arc(baseX - r * 0.55, cy + r * 0.18, r * 0.72, 0, Math.PI * 2); ctx.arc(baseX + r * 0.55, cy + r * 0.18, r * 0.72, 0, Math.PI * 2); ctx.fill();
      const cg = ctx.createRadialGradient(baseX - r * 0.3, cy - r * 0.3, r * 0.1, baseX, cy, r * 1.1);
      cg.addColorStop(0, '#68c390'); cg.addColorStop(1, '#276e4c');
      ctx.fillStyle = cg; ctx.strokeStyle = '#1e563b'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(baseX, cy, r * 0.92, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.restore();
    },

    // 36. Calibrated Glass Water Tank with Meniscus Wave (g1_coordinate / g1_ch7)
    drawWaterTank(ctx, x, y, w, h, pct, opts) {
      const p = clamp(pct, 0, 1);
      const slosh = (opts && opts.slosh) || 0;
      ctx.save();
      this.groundShadow(ctx, x + w / 2, y + h + 5, w * 0.52, 5, 0.12);
      fillStrokeBox(ctx, x, y, w, h, 8, '#f8fafc', '#475569', 1.7);
      if (p > 0.005) {
        const wh = (h - 6) * p, wy = y + h - 3 - wh;
        ctx.save();
        rrect(ctx, x + 2, y + 2, w - 4, h - 4, 6); ctx.clip();
        const wg = ctx.createLinearGradient(0, wy, 0, y + h);
        wg.addColorStop(0, '#7dd3fc'); wg.addColorStop(1, '#0284c7');
        ctx.fillStyle = wg;
        ctx.beginPath();
        ctx.moveTo(x, y + h); ctx.lineTo(x, wy - slosh);
        ctx.bezierCurveTo(x + w * 0.33, wy + slosh, x + w * 0.66, wy - slosh, x + w, wy + slosh);
        ctx.lineTo(x + w, y + h); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      // Side calibration ticks
      ctx.strokeStyle = 'rgba(51, 65, 85, 0.45)'; ctx.lineWidth = 1.1;
      for (let i = 1; i <= 4; i++) {
        const ty = y + h - (i / 5) * h;
        ctx.beginPath(); ctx.moveTo(x + w - 9, ty); ctx.lineTo(x + w - 2, ty); ctx.stroke();
      }
      ctx.restore();
    },

    // 37. Terracotta Frustum Flower Pot & Botanical Sprout (g1_ch7_solid_figures)
    drawFlowerPot(ctx, cx, yBot, w, h, opts) {
      ctx.save();
      this.groundShadow(ctx, cx, yBot + 4, w * 0.46, 4.5, 0.14);
      const pg = ctx.createLinearGradient(cx - w / 2, 0, cx + w / 2, 0);
      pg.addColorStop(0, '#e07a5f'); pg.addColorStop(0.55, '#c2593f'); pg.addColorStop(1, '#923d28');
      ctx.fillStyle = pg; ctx.strokeStyle = '#6c2b1a'; ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.44, yBot - h * 0.78); ctx.lineTo(cx + w * 0.44, yBot - h * 0.78);
      ctx.lineTo(cx + w * 0.32, yBot); ctx.lineTo(cx - w * 0.32, yBot); ctx.closePath();
      ctx.fill(); ctx.stroke();
      fillStrokeBox(ctx, cx - w * 0.50, yBot - h, w, h * 0.24, 4, pg, '#6c2b1a', 1.5);
      // Sprout stem & two leaves
      ctx.strokeStyle = '#2f855a'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(cx, yBot - h); ctx.lineTo(cx, yBot - h - 18); ctx.stroke();
      ctx.fillStyle = '#48a878';
      ctx.beginPath(); ctx.ellipse(cx - 9, yBot - h - 15, 9, 4.5, -0.45, 0, Math.PI * 2); ctx.ellipse(cx + 9, yBot - h - 17, 9, 4.5, 0.45, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    },

    // 38. Studio Shaded Polyhedral Soccer Ball (g1_ch7 / g2_ch1)
    drawSoccerBall(ctx, cx, cy, r, opts) {
      ctx.save();
      this.groundShadow(ctx, cx, cy + r + 4, r * 0.72, 4.5, 0.14);
      const sg = ctx.createRadialGradient(cx - r * 0.32, cy - r * 0.32, r * 0.08, cx, cy, r);
      sg.addColorStop(0, '#ffffff'); sg.addColorStop(0.7, '#f1f5f9'); sg.addColorStop(1, '#cbd5e1');
      ctx.fillStyle = sg; ctx.strokeStyle = '#334155'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      // Center pentagon + seam spokes
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
        const px = cx + Math.cos(a) * r * 0.36, py = cy + Math.sin(a) * r * 0.36;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#475569'; ctx.lineWidth = 1.2;
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
        ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r * 0.36, cy + Math.sin(a) * r * 0.36); ctx.lineTo(cx + Math.cos(a) * r * 0.92, cy + Math.sin(a) * r * 0.92); ctx.stroke();
      }
      ctx.restore();
    },

    // 39. Editorial Wooden Sailboat on Sea Ripples (geometry/similarity/coord prop)
    drawSailboat(ctx, cx, cy, sc, opts) {
      const s = sc || 1;
      ctx.save();
      ctx.translate(cx, cy); ctx.scale(s, s);
      // Mast
      ctx.strokeStyle = '#5c3a18'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(0, 4); ctx.lineTo(0, -34); ctx.stroke();
      // Main sail (warm cream) & jib sail (soft cobalt)
      ctx.fillStyle = '#fffbeb'; ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(2, -32); ctx.quadraticCurveTo(22, -16, 20, 0); ctx.lineTo(2, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#dbeafe'; ctx.strokeStyle = '#3b82f6'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(-2, -28); ctx.quadraticCurveTo(-18, -14, -18, 0); ctx.lineTo(-2, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
      // Timber hull
      const hg = ctx.createLinearGradient(0, 2, 0, 14);
      hg.addColorStop(0, '#c2593f'); hg.addColorStop(1, '#8c361a');
      ctx.fillStyle = hg; ctx.strokeStyle = '#5c2310'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(-22, 3); ctx.lineTo(24, 3); ctx.lineTo(16, 13); ctx.lineTo(-15, 13); ctx.closePath(); ctx.fill(); ctx.stroke();
      // Water ripple
      ctx.strokeStyle = 'rgba(2, 132, 199, 0.55)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(-26, 15); ctx.quadraticCurveTo(0, 12, 26, 15); ctx.stroke();
      ctx.restore();
    }
  };

  // =========================================================================
  // 6. Desmos-Grade Coordinate Plane Helper (RB_GFX.Plane)
  // =========================================================================
  const Plane = {
    drawGridAndAxes(ctx, pl, opts) {
      const o = opts || {};
      const { gx, gy, gw, gh, xMin, xMax, yMin, yMax, toX, toY } = pl;
      const ox = clamp(toX(0), gx, gx + gw);
      const oy = clamp(toY(0), gy, gy + gh);
      const stepX = o.stepX || 1;
      const stepY = o.stepY || 1;
      const majorEveryX = o.majorEveryX || (xMax - xMin > 10 ? 2 : 1);
      const majorEveryY = o.majorEveryY || (yMax - yMin > 10 ? 2 : 1);

      ctx.save();
      if (o.quadTint && xMin < 0 && xMax > 0 && yMin < 0 && yMax > 0) {
        ctx.fillStyle = 'rgba(254, 215, 170, 0.16)'; ctx.fillRect(ox, gy, gx + gw - ox, oy - gy);
        ctx.fillStyle = 'rgba(221, 214, 254, 0.16)'; ctx.fillRect(gx, gy, ox - gx, oy - gy);
        ctx.fillStyle = 'rgba(167, 243, 208, 0.16)'; ctx.fillRect(gx, oy, ox - gx, gy + gh - oy);
        ctx.fillStyle = 'rgba(191, 219, 254, 0.16)'; ctx.fillRect(ox, oy, gx + gw - ox, gy + gh - oy);
      }

      if (!o.noGrid) {
        const xStart = Math.ceil(xMin / stepX) * stepX;
        for (let xv = xStart; xv <= xMax + 1e-6; xv += stepX) {
          const sx = toX(xv);
          const isMaj = Math.abs(Math.round(xv / (stepX * majorEveryX)) * (stepX * majorEveryX) - xv) < 1e-4;
          ctx.strokeStyle = isMaj ? '#dbe3ec' : '#edf2f7';
          ctx.lineWidth = isMaj ? 1.05 : 0.75;
          ctx.beginPath(); ctx.moveTo(sx, gy); ctx.lineTo(sx, gy + gh); ctx.stroke();
        }
        const yStart = Math.ceil(yMin / stepY) * stepY;
        for (let yv = yStart; yv <= yMax + 1e-6; yv += stepY) {
          const sy = toY(yv);
          const isMaj = Math.abs(Math.round(yv / (stepY * majorEveryY)) * (stepY * majorEveryY) - yv) < 1e-4;
          ctx.strokeStyle = isMaj ? '#dbe3ec' : '#edf2f7';
          ctx.lineWidth = isMaj ? 1.05 : 0.75;
          ctx.beginPath(); ctx.moveTo(gx, sy); ctx.lineTo(gx + gw, sy); ctx.stroke();
        }
      }

      // Crisp slate axes + tapered arrowheads
      ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 1.75;
      ctx.beginPath(); ctx.moveTo(gx - 4, oy); ctx.lineTo(gx + gw + 8, oy); ctx.stroke();
      ctx.fillStyle = '#1e293b';
      ctx.beginPath(); ctx.moveTo(gx + gw + 11, oy); ctx.lineTo(gx + gw + 3, oy - 3.8); ctx.lineTo(gx + gw + 4.8, oy); ctx.lineTo(gx + gw + 3, oy + 3.8); ctx.closePath(); ctx.fill();

      ctx.beginPath(); ctx.moveTo(ox, gy + gh + 4); ctx.lineTo(ox, gy - 8); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ox, gy - 11); ctx.lineTo(ox - 3.8, gy - 3); ctx.lineTo(ox, gy - 4.8); ctx.lineTo(ox + 3.8, gy - 3); ctx.closePath(); ctx.fill();

      // True italic serif axis labels
      MathText.draw(ctx, gx + gw + 6, oy - 13, o.xLabel || 'x', { size: 12, weight: '700', color: P.ink, align: 'right', halo: true });
      MathText.draw(ctx, ox - 10, gy - 8, o.yLabel || 'y', { size: 12, weight: '700', color: P.ink, align: 'right', halo: true });
      if (o.showOrigin !== false && xMin <= 0 && xMax >= 0 && yMin <= 0 && yMax >= 0) {
        MathText.draw(ctx, ox - 10, oy + 13, 'O', { size: 11.6, weight: '700', color: P.ink, align: 'right', halo: true });
      }
      ctx.restore();
    }
  };

  // =========================================================================
  // 7. Editorial Euclidean Geometry Primitives (RB_GFX.Geom)
  // =========================================================================
  const Geom = {
    drawPolygon(ctx, pts, opts) {
      if (!pts || pts.length < 3) return;
      const o = opts || {};
      ctx.save();
      ctx.beginPath();
      pts.forEach((p, i) => { if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); });
      ctx.closePath();
      if (o.fill !== false) {
        let minY = Infinity, maxY = -Infinity;
        pts.forEach((p) => { if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y; });
        const fg = ctx.createLinearGradient(0, minY, 0, maxY);
        fg.addColorStop(0, o.fillTop || 'rgba(37, 99, 235, 0.10)');
        fg.addColorStop(1, o.fillBot || 'rgba(37, 99, 235, 0.03)');
        ctx.fillStyle = typeof o.fill === 'string' ? o.fill : fg;
        ctx.fill();
      }
      ctx.strokeStyle = o.stroke || '#1e293b';
      ctx.lineWidth = o.lw || 2.1;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();
    },

    drawRightAngle(ctx, V, P1, P2, size, color) {
      const s = size || 10;
      const d1 = Math.hypot(P1.x - V.x, P1.y - V.y), d2 = Math.hypot(P2.x - V.x, P2.y - V.y);
      if (d1 < 1 || d2 < 1) return;
      const u1x = ((P1.x - V.x) / d1) * s, u1y = ((P1.y - V.y) / d1) * s;
      const u2x = ((P2.x - V.x) / d2) * s, u2y = ((P2.y - V.y) / d2) * s;
      const col = color || '#334155';
      ctx.save();
      ctx.fillStyle = 'rgba(37, 99, 235, 0.11)';
      ctx.beginPath();
      ctx.moveTo(V.x, V.y);
      ctx.lineTo(V.x + u1x, V.y + u1y);
      ctx.lineTo(V.x + u1x + u2x, V.y + u1y + u2y);
      ctx.lineTo(V.x + u2x, V.y + u2y);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(V.x + u1x, V.y + u1y);
      ctx.lineTo(V.x + u1x + u2x, V.y + u1y + u2y);
      ctx.lineTo(V.x + u2x, V.y + u2y);
      ctx.stroke();
      ctx.restore();
    }
  };

  // =========================================================================
  // 8. Global Worksheet Unit-Wrap Guard & Canvas A11y Observer
  //    Keeps trailing KaTeX units (°C, cm², %, etc.) glued to inputs on tablets
  //    and ensures every #two-container canvas exposes role="img" + aria-label.
  // =========================================================================
  (function initWorksheetAndA11yGuard() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const SHORT_UNIT_RE = /^[\s\u00a0]*(?:°C|°F|°|℃|%|cm²|cm³|cm|m²|m³|m|km²|km|mm|kg|g|mg|kcal|mL|L|초|분|시간|명|개|회|원|쪽|배|가지|판|칸|점|줄|쌍|각|도|기압)$/;

    function glueTrailingKatexUnits(root) {
      if (!root) return;
      const inputs = root.querySelectorAll('input.proof-input-text');
      inputs.forEach((inp) => {
        if (!inp.parentNode || inp.closest('td, th')) return;
        let anchor = inp.closest('.inline-field') || inp;
        let next = anchor.nextSibling;
        let wsNode = null;
        if (next && next.nodeType === 3 && /^\s+$/.test(next.nodeValue || '')) {
          wsNode = next;
          next = next.nextSibling;
        }
        if (!next) return;
        let isShortUnitEl = false;
        if (next.nodeType === 1 && next.classList && next.classList.contains('katex')) {
          const txt = String(next.textContent || '').replace(/\s+/g, '').trim();
          if (txt && txt.length <= 6 && (SHORT_UNIT_RE.test(txt) || /^°[CF]?$/.test(txt))) {
            isShortUnitEl = true;
          }
        }
        if (!isShortUnitEl) return;

        if (anchor.classList && anchor.classList.contains('inline-field')) {
          if (wsNode) anchor.appendChild(wsNode);
          anchor.appendChild(next);
        } else {
          const span = document.createElement('span');
          span.className = 'inline-field';
          inp.parentNode.insertBefore(span, inp);
          span.appendChild(inp);
          if (wsNode) span.appendChild(wsNode);
          span.appendChild(next);
        }
      });
    }

    function bindObservers() {
      const twoC = document.getElementById('two-container');
      if (twoC) {
        const applyCanvasAria = () => {
          const cv = twoC.querySelector('canvas');
          if (cv) syncCanvasAriaLabel(cv);
        };
        applyCanvasAria();
        if (typeof MutationObserver !== 'undefined') {
          new MutationObserver(applyCanvasAria).observe(twoC, { childList: true, subtree: true });
        }
      }
      const area = document.getElementById('form-work-area');
      if (area) {
        let timer = 0;
        const scheduleGlue = () => {
          if (timer) clearTimeout(timer);
          timer = setTimeout(() => { timer = 0; glueTrailingKatexUnits(area); }, 40);
        };
        scheduleGlue();
        if (typeof MutationObserver !== 'undefined') {
          new MutationObserver(scheduleGlue).observe(area, { childList: true, subtree: true });
        }
      }
    }

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', bindObservers, { once: true });
    } else {
      bindObservers();
    }
  })();

  window.RB_GFX = {
    __version: '2.3.0',
    FONT_SANS,
    FONT_MATH,
    P,
    rrect,
    fillStrokeBox,
    clamp,
    mixRgb,
    rgba,
    prefersReducedMotion,
    trackEngine,
    isHovered,
    isPressed,
    MathText,
    UI,
    S3D,
    Art,
    Plane,
    Geom,
    Motion: window.rbMotion
  };
})(window);
