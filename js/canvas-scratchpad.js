/**
 * Redbook Math App - Universal Ephemeral Tablet Canvas Scratchpad
 * Provides a 60fps HiDPI temporary math handwriting overlay on every learning canvas.
 * - Zero persistence (no localStorage, no sessionStorage, no Supabase writes)
 * - Pointer Events (Apple Pencil / S-Pen / Touch / Mouse) with coalesced points & Bezier smoothing
 * - Smart palm rejection & iOS Safari scroll-lock while writing
 * - Non-blocking toggle: canvas manipulation works 100% normally when scratchpad is off,
 *   while drawn notes remain visible until cleared or substep changes.
 */
(function (window, document) {
  'use strict';

  if (window.RedbookScratchpad && window.RedbookScratchpad.__initialized) {
    return;
  }

  const INK_COLORS = [
    { id: 'ink', label: '검정 펜', hex: '#111827' },
    { id: 'blue', label: '파랑 펜', hex: '#2563eb' },
    { id: 'red', label: '빨강 펜', hex: '#e11d48' }
  ];

  const STROKE_SIZES = {
    thin: { label: '가늘게', width: 2.0 },
    medium: { label: '보통', width: 3.6 }
  };

  const ERASER_WIDTH = 22;
  const MAX_STROKES = 140;
  const PALM_COOLDOWN_MS = 450;
  const PALM_MAX_CONTACT_PX = 42;

  const ICONS = {
    pen: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>',
    eraser: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/></svg>',
    undo: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg>',
    trash: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>'
  };

  function injectStyles() {
    if (document.getElementById('rb-scratchpad-style')) return;
    const style = document.createElement('style');
    style.id = 'rb-scratchpad-style';
    style.textContent = `
      .rb-sp-canvas {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        z-index: 30;
        pointer-events: none;
        touch-action: auto;
        user-select: none;
        -webkit-user-select: none;
        -webkit-touch-callout: none;
        display: block;
        box-sizing: border-box;
        transition: box-shadow 0.16s ease;
      }
      .rb-sp-canvas.is-active {
        pointer-events: auto;
        touch-action: none;
        cursor: crosshair;
        box-shadow: inset 0 0 0 2px rgba(37, 99, 235, 0.42);
      }
      .rb-sp-canvas.is-active.is-eraser {
        cursor: cell;
      }

      .rb-sp-dock {
        position: absolute;
        right: 12px;
        bottom: 12px;
        z-index: 35;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 4px;
        max-width: calc(100% - 24px);
        flex-wrap: wrap;
        justify-content: flex-end;
        background: rgba(255, 255, 255, 0.96);
        border: 1px solid #cbd5e1;
        border-radius: 999px;
        box-shadow: 0 4px 14px rgba(15, 23, 42, 0.10);
        backdrop-filter: blur(6px);
        -webkit-backdrop-filter: blur(6px);
        font-family: 'Pretendard Variable', 'Pretendard', -apple-system, BlinkMacSystemFont, sans-serif;
        user-select: none;
        -webkit-user-select: none;
        touch-action: manipulation;
      }
      .rb-sp-dock.is-hidden {
        display: none !important;
      }
      .rb-sp-dock.is-in-toolbar {
        position: static;
        right: auto;
        bottom: auto;
        z-index: 2;
        padding: 0;
        max-width: none;
        flex-wrap: nowrap;
        justify-content: flex-start;
        background: transparent;
        border: none;
        border-radius: 0;
        box-shadow: none;
        backdrop-filter: none;
        -webkit-backdrop-filter: none;
        flex-shrink: 0;
      }
      .rb-sp-dock.is-in-toolbar .rb-sp-btn {
        height: 27px;
        min-width: 27px;
        padding: 0 7px;
        border-radius: 6px;
        font-size: 12.5px;
      }
      .rb-sp-dock.is-in-toolbar .rb-sp-toggle {
        padding: 0 9px;
        background: #ffffff;
        color: #334155;
        border-color: #d1d5db;
      }
      .rb-sp-dock.is-in-toolbar .rb-sp-toggle:hover:not(:disabled) {
        background: #eff6ff;
        color: #1d4ed8;
        border-color: #93c5fd;
      }
      .rb-sp-dock.is-in-toolbar .rb-sp-toggle.is-active {
        background: #2563eb;
        color: #ffffff;
        border-color: #2563eb;
      }
      .rb-sp-dock.is-in-toolbar .rb-sp-swatch,
      .rb-sp-dock.is-in-toolbar .rb-sp-size-btn,
      .rb-sp-dock.is-in-toolbar .rb-sp-icon-btn {
        width: 26px;
        min-width: 26px;
        height: 26px;
        padding: 0;
        border-radius: 6px;
      }
      .rb-sp-dock.is-in-toolbar .rb-sp-swatch-dot {
        width: 13px;
        height: 13px;
      }
      .rb-sp-dock.is-in-toolbar .rb-sp-sep {
        height: 16px;
        margin: 0 1px;
      }
      .plane-toolbar.rb-sp-toolbar-active .coord-readout-pill {
        display: none !important;
      }

      .rb-sp-btn {
        appearance: none;
        -webkit-appearance: none;
        border: 1px solid transparent;
        background: transparent;
        color: #334155;
        height: 34px;
        min-width: 34px;
        padding: 0 8px;
        border-radius: 999px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        font-size: 12.5px;
        font-weight: 700;
        letter-spacing: -0.01em;
        cursor: pointer;
        transition: background-color 0.14s ease, color 0.14s ease, border-color 0.14s ease, opacity 0.14s ease;
        line-height: 1;
        white-space: nowrap;
      }
      .rb-sp-btn:hover:not(:disabled) {
        background: #f1f5f9;
        color: #0f172a;
      }
      .rb-sp-btn:focus-visible {
        outline: 2px solid #2563eb;
        outline-offset: 1px;
      }
      .rb-sp-btn:disabled {
        opacity: 0.35;
        cursor: not-allowed;
      }

      .rb-sp-toggle {
        padding: 0 12px;
        color: #1e293b;
        background: #f8fafc;
        border-color: #e2e8f0;
      }
      .rb-sp-toggle:hover:not(:disabled) {
        background: #eff6ff;
        color: #1d4ed8;
        border-color: #bfdbfe;
      }
      .rb-sp-toggle.is-active {
        background: #2563eb;
        color: #ffffff;
        border-color: #2563eb;
      }
      .rb-sp-toggle.is-active:hover:not(:disabled) {
        background: #1d4ed8;
        color: #ffffff;
        border-color: #1d4ed8;
      }

      .rb-sp-ink-dot-badge {
        width: 6px;
        height: 6px;
        border-radius: 999px;
        background: #2563eb;
        display: inline-block;
        flex-shrink: 0;
      }

      .rb-sp-tools {
        display: inline-flex;
        align-items: center;
        gap: 3px;
      }
      .rb-sp-tools.is-collapsed {
        display: none;
      }

      .rb-sp-sep {
        width: 1px;
        height: 18px;
        background: #e2e8f0;
        margin: 0 2px;
        flex-shrink: 0;
      }

      .rb-sp-swatch {
        width: 30px;
        min-width: 30px;
        height: 30px;
        padding: 0;
        border-radius: 999px;
        border: 1.5px solid transparent;
      }
      .rb-sp-swatch-dot {
        width: 15px;
        height: 15px;
        border-radius: 999px;
        display: block;
        box-shadow: inset 0 0 0 1px rgba(15, 23, 42, 0.14);
      }
      .rb-sp-swatch.is-selected {
        border-color: #2563eb;
        background: #eff6ff;
      }

      .rb-sp-size-btn {
        width: 30px;
        min-width: 30px;
        height: 30px;
        padding: 0;
      }
      .rb-sp-size-btn.is-selected {
        background: #eff6ff;
        border-color: #93c5fd;
        color: #1d4ed8;
      }
      .rb-sp-size-dot {
        display: block;
        border-radius: 999px;
        background: currentColor;
      }

      .rb-sp-icon-btn {
        width: 32px;
        min-width: 32px;
        height: 32px;
        padding: 0;
      }
      .rb-sp-icon-btn.is-selected {
        background: #eff6ff;
        border-color: #93c5fd;
        color: #1d4ed8;
      }
      .rb-sp-clear-btn:hover:not(:disabled) {
        background: #fef2f2;
        color: #dc2626;
      }

      .rb-sp-quick-clear {
        display: none;
      }
      .rb-sp-quick-clear.is-visible {
        display: inline-flex;
      }

      @media (max-width: 768px) {
        .rb-sp-dock:not(.is-in-toolbar) {
          right: 8px;
          bottom: 8px;
          max-width: calc(100% - 16px);
          border-radius: 16px;
        }
        .rb-sp-dock:not(.is-in-toolbar) .rb-sp-btn {
          height: 36px;
          min-width: 36px;
        }
      }
    `;
    document.head.appendChild(style);
  }

  function findHostContainer() {
    return (
      document.querySelector('#view-activity .two-plane-wrapper') ||
      document.querySelector('.two-plane-wrapper') ||
      document.querySelector('#view-activity .canvas-panel') ||
      document.querySelector('.canvas-panel')
    );
  }

  function hasVisibleNativeFreehand() {
    const nativeCanvas = document.getElementById('freehand-drawing-canvas');
    if (!nativeCanvas) return false;
    const style = window.getComputedStyle(nativeCanvas);
    return style.display !== 'none' && style.visibility !== 'hidden';
  }

  function getContextSignature() {
    const parts = [];
    try {
      if (window.state && typeof window.state.subStep !== 'undefined' && window.state.subStep !== null) {
        parts.push('s:' + String(window.state.subStep));
      }
    } catch (e) {}
    const dd = document.getElementById('substep-dropdown-select');
    if (dd && dd.value) {
      parts.push('d:' + String(dd.value));
    }
    const badge = document.getElementById('substep-counter-badge');
    if (badge && badge.textContent) {
      parts.push('b:' + badge.textContent.trim());
    }
    const mission = document.getElementById('mission-text') || document.getElementById('mission-desc');
    if (mission && mission.textContent) {
      parts.push('m:' + mission.textContent.trim().slice(0, 48));
    }
    return parts.join('|');
  }

  function createController(host) {
    const computedPos = window.getComputedStyle(host).position;
    if (!computedPos || computedPos === 'static') {
      host.style.position = 'relative';
    }

    const canvas = document.createElement('canvas');
    canvas.className = 'rb-sp-canvas';
    canvas.setAttribute('aria-label', '임시 계산 필기 영역');
    host.appendChild(canvas);

    const ctx = canvas.getContext('2d');

    const dock = document.createElement('div');
    dock.className = 'rb-sp-dock';
    dock.setAttribute('role', 'toolbar');
    dock.setAttribute('aria-label', '임시 필기 도구');

    dock.innerHTML = `
      <button type="button" class="rb-sp-btn rb-sp-toggle" data-sp-action="toggle" title="임시 계산 필기 켜기/끄기">
        ${ICONS.pen}<span class="rb-sp-toggle-label">필기</span>
      </button>
      <button type="button" class="rb-sp-btn rb-sp-icon-btn rb-sp-clear-btn rb-sp-quick-clear" data-sp-action="clear" title="임시 필기 모두 지우기" aria-label="임시 필기 모두 지우기">
        ${ICONS.trash}
      </button>
      <div class="rb-sp-tools is-collapsed" data-sp-tools>
        <span class="rb-sp-sep" aria-hidden="true"></span>
        ${INK_COLORS.map((c) => `
          <button type="button" class="rb-sp-btn rb-sp-swatch" data-sp-color="${c.hex}" title="${c.label}" aria-label="${c.label}">
            <span class="rb-sp-swatch-dot" style="background:${c.hex};"></span>
          </button>
        `).join('')}
        <span class="rb-sp-sep" aria-hidden="true"></span>
        <button type="button" class="rb-sp-btn rb-sp-size-btn" data-sp-size="thin" title="가는 펜" aria-label="가는 펜">
          <span class="rb-sp-size-dot" style="width:5px;height:5px;"></span>
        </button>
        <button type="button" class="rb-sp-btn rb-sp-size-btn" data-sp-size="medium" title="보통 펜" aria-label="보통 펜">
          <span class="rb-sp-size-dot" style="width:9px;height:9px;"></span>
        </button>
        <span class="rb-sp-sep" aria-hidden="true"></span>
        <button type="button" class="rb-sp-btn rb-sp-icon-btn" data-sp-tool="eraser" title="지우개" aria-label="지우개">
          ${ICONS.eraser}
        </button>
        <button type="button" class="rb-sp-btn rb-sp-icon-btn" data-sp-action="undo" title="방금 획 되돌리기" aria-label="되돌리기">
          ${ICONS.undo}
        </button>
        <button type="button" class="rb-sp-btn rb-sp-icon-btn rb-sp-clear-btn" data-sp-action="clear" title="임시 필기 모두 지우기" aria-label="모두 지우기">
          ${ICONS.trash}
        </button>
      </div>
    `;
    const planeSec = host.closest('.plane-section');
    const toolbar = (planeSec && planeSec.querySelector('.plane-toolbar')) ||
      document.querySelector('#view-activity .plane-toolbar, .plane-toolbar');
    if (toolbar) {
      dock.classList.add('is-in-toolbar');
      const dynSlot = toolbar.querySelector('#dynamic-lab-toolbar');
      const resetEl = toolbar.querySelector('#tool-reset');
      const readoutEl = toolbar.querySelector('#coord-display, .coord-readout-pill');
      if (dynSlot && dynSlot.nextSibling) {
        toolbar.insertBefore(dock, dynSlot.nextSibling);
      } else if (resetEl && resetEl.nextSibling) {
        toolbar.insertBefore(dock, resetEl.nextSibling);
      } else if (readoutEl) {
        toolbar.insertBefore(dock, readoutEl);
      } else {
        toolbar.appendChild(dock);
      }
    } else {
      host.appendChild(dock);
    }

    // State (strictly in-memory; never persisted)
    const sp = {
      active: false,
      tool: 'pen',
      color: INK_COLORS[0].hex,
      sizeKey: 'thin',
      strokes: [],
      currentStroke: null,
      activePointerId: null,
      lastPenUpTime: 0,
      cssWidth: 0,
      cssHeight: 0,
      dpr: 1,
      lastContextSig: ''
    };

    const toggleBtn = dock.querySelector('[data-sp-action="toggle"]');
    const toggleLabel = dock.querySelector('.rb-sp-toggle-label');
    const quickClearBtn = dock.querySelector('.rb-sp-quick-clear');
    const toolsWrap = dock.querySelector('[data-sp-tools]');
    const swatchBtns = Array.from(dock.querySelectorAll('[data-sp-color]'));
    const sizeBtns = Array.from(dock.querySelectorAll('[data-sp-size]'));
    const eraserBtn = dock.querySelector('[data-sp-tool="eraser"]');
    const undoBtn = dock.querySelector('[data-sp-action="undo"]');
    const clearBtns = Array.from(dock.querySelectorAll('[data-sp-action="clear"]'));

    function getCurrentBaseWidth() {
      return (STROKE_SIZES[sp.sizeKey] || STROKE_SIZES.thin).width;
    }

    function computePointWidth(e, baseW, tool) {
      if (tool === 'eraser') return ERASER_WIDTH;
      if (e && e.pointerType === 'pen' && typeof e.pressure === 'number' && e.pressure > 0) {
        const clamped = Math.max(0.15, Math.min(1, e.pressure));
        return +(baseW * (0.65 + 0.7 * clamped)).toFixed(2);
      }
      return baseW;
    }

    function syncCanvasResolution(preserveDrawing) {
      const rect = host.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      if (w === sp.cssWidth && h === sp.cssHeight && dpr === sp.dpr) {
        return;
      }

      sp.cssWidth = w;
      sp.cssHeight = h;
      sp.dpr = dpr;

      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (preserveDrawing && sp.strokes.length > 0) {
        redrawAll();
      }
    }

    function applyStrokeStyle(stroke, widthOverride) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (stroke.tool === 'eraser') {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.strokeStyle = 'rgba(0,0,0,1)';
        ctx.fillStyle = 'rgba(0,0,0,1)';
        ctx.lineWidth = widthOverride || ERASER_WIDTH;
      } else {
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = stroke.color;
        ctx.fillStyle = stroke.color;
        ctx.lineWidth = widthOverride || stroke.baseWidth;
      }
    }

    function drawSingleStroke(stroke) {
      const pts = stroke.points;
      if (!pts || pts.length === 0) return;

      const scaleX = stroke.canvasW > 0 ? sp.cssWidth / stroke.canvasW : 1;
      const scaleY = stroke.canvasH > 0 ? sp.cssHeight / stroke.canvasH : 1;
      const scaleAvg = (scaleX + scaleY) * 0.5;

      if (pts.length === 1) {
        const p0 = pts[0];
        const r = Math.max(0.8, (p0.w || stroke.baseWidth) * scaleAvg * 0.5);
        applyStrokeStyle(stroke, (p0.w || stroke.baseWidth) * scaleAvg);
        ctx.beginPath();
        ctx.arc(p0.x * scaleX, p0.y * scaleY, r, 0, Math.PI * 2);
        ctx.fill();
        return;
      }

      for (let i = 1; i < pts.length; i++) {
        const prev = pts[i - 1];
        const curr = pts[i];
        const p0x = prev.x * scaleX;
        const p0y = prev.y * scaleY;
        const p1x = curr.x * scaleX;
        const p1y = curr.y * scaleY;

        applyStrokeStyle(stroke, (curr.w || stroke.baseWidth) * scaleAvg);
        ctx.beginPath();
        if (i === 1) {
          ctx.moveTo(p0x, p0y);
          ctx.lineTo((p0x + p1x) * 0.5, (p0y + p1y) * 0.5);
        } else {
          const prev2 = pts[i - 2];
          const midPrevX = (prev2.x * scaleX + p0x) * 0.5;
          const midPrevY = (prev2.y * scaleY + p0y) * 0.5;
          const midCurrX = (p0x + p1x) * 0.5;
          const midCurrY = (p0y + p1y) * 0.5;
          ctx.moveTo(midPrevX, midPrevY);
          ctx.quadraticCurveTo(p0x, p0y, midCurrX, midCurrY);
        }
        ctx.stroke();
      }

      // Draw final tail segment to last point
      const last = pts[pts.length - 1];
      const beforeLast = pts[pts.length - 2];
      applyStrokeStyle(stroke, (last.w || stroke.baseWidth) * scaleAvg);
      ctx.beginPath();
      ctx.moveTo((beforeLast.x + last.x) * 0.5 * scaleX, (beforeLast.y + last.y) * 0.5 * scaleY);
      ctx.lineTo(last.x * scaleX, last.y * scaleY);
      ctx.stroke();
    }

    function redrawAll() {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, sp.cssWidth, sp.cssHeight);
      for (let i = 0; i < sp.strokes.length; i++) {
        drawSingleStroke(sp.strokes[i]);
      }
      ctx.restore();
    }

    function drawIncrementalSegment(stroke) {
      const pts = stroke.points;
      const len = pts.length;
      if (len === 1) {
        const p0 = pts[0];
        applyStrokeStyle(stroke, p0.w);
        ctx.beginPath();
        ctx.arc(p0.x, p0.y, Math.max(0.8, p0.w * 0.5), 0, Math.PI * 2);
        ctx.fill();
        return;
      }
      if (len === 2) {
        const p0 = pts[0];
        const p1 = pts[1];
        applyStrokeStyle(stroke, p1.w);
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo((p0.x + p1.x) * 0.5, (p0.y + p1.y) * 0.5);
        ctx.stroke();
        return;
      }
      const p0 = pts[len - 3];
      const p1 = pts[len - 2];
      const p2 = pts[len - 1];
      const mid1x = (p0.x + p1.x) * 0.5;
      const mid1y = (p0.y + p1.y) * 0.5;
      const mid2x = (p1.x + p2.x) * 0.5;
      const mid2y = (p1.y + p2.y) * 0.5;

      applyStrokeStyle(stroke, p2.w);
      ctx.beginPath();
      ctx.moveTo(mid1x, mid1y);
      ctx.quadraticCurveTo(p1.x, p1.y, mid2x, mid2y);
      ctx.stroke();
    }

    function updateUI() {
      const hasInk = sp.strokes.length > 0;

      canvas.classList.toggle('is-active', sp.active);
      canvas.classList.toggle('is-eraser', sp.active && sp.tool === 'eraser');

      toggleBtn.classList.toggle('is-active', sp.active);
      toggleBtn.setAttribute('aria-pressed', sp.active ? 'true' : 'false');
      if (sp.active) {
        toggleLabel.textContent = '필기 중';
        toggleBtn.title = '눌러서 캔버스 조작 모드로 돌아가기 (Esc)';
      } else {
        toggleLabel.innerHTML = hasInk
          ? '필기 <span class="rb-sp-ink-dot-badge" aria-hidden="true"></span>'
          : '필기';
        toggleBtn.title = '임시 계산 필기 켜기';
      }

      toolsWrap.classList.toggle('is-collapsed', !sp.active);
      quickClearBtn.classList.toggle('is-visible', !sp.active && hasInk);
      if (toolbar) {
        toolbar.classList.toggle('rb-sp-toolbar-active', sp.active && !dock.classList.contains('is-hidden'));
      }

      swatchBtns.forEach((btn) => {
        const isSel = sp.tool === 'pen' && btn.getAttribute('data-sp-color') === sp.color;
        btn.classList.toggle('is-selected', isSel);
      });

      sizeBtns.forEach((btn) => {
        const isSel = sp.tool === 'pen' && btn.getAttribute('data-sp-size') === sp.sizeKey;
        btn.classList.toggle('is-selected', isSel);
      });

      if (eraserBtn) {
        eraserBtn.classList.toggle('is-selected', sp.tool === 'eraser');
      }

      if (undoBtn) {
        undoBtn.disabled = !hasInk;
      }

      clearBtns.forEach((btn) => {
        btn.disabled = !hasInk;
      });
    }

    function syncNativeFreehandCoexistence() {
      const nativeBusy = hasVisibleNativeFreehand();
      if (nativeBusy) {
        if (sp.active) {
          sp.active = false;
          sp.currentStroke = null;
          sp.activePointerId = null;
        }
        dock.classList.add('is-hidden');
        canvas.style.display = 'none';
      } else {
        dock.classList.remove('is-hidden');
        canvas.style.display = 'block';
      }
      updateUI();
    }

    function setActive(nextActive) {
      if (hasVisibleNativeFreehand() && nextActive) {
        return;
      }
      sp.active = !!nextActive;
      if (sp.active) {
        if (sp.strokes.length === 0) {
          sp.tool = 'pen';
        }
        syncCanvasResolution(true);
      } else {
        sp.currentStroke = null;
        sp.activePointerId = null;
      }
      updateUI();
    }

    function setTool(tool) {
      sp.tool = tool === 'eraser' ? 'eraser' : 'pen';
      updateUI();
    }

    function setColor(hex) {
      sp.color = hex;
      sp.tool = 'pen';
      updateUI();
    }

    function setSize(sizeKey) {
      if (STROKE_SIZES[sizeKey]) {
        sp.sizeKey = sizeKey;
        sp.tool = 'pen';
        updateUI();
      }
    }

    function undo() {
      if (sp.strokes.length === 0) return;
      sp.strokes.pop();
      redrawAll();
      updateUI();
    }

    function clear(silent) {
      sp.strokes = [];
      sp.currentStroke = null;
      sp.activePointerId = null;
      sp.tool = 'pen';
      if (sp.cssWidth > 0 && sp.cssHeight > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        ctx.clearRect(0, 0, sp.cssWidth, sp.cssHeight);
        ctx.restore();
      }
      if (!silent) {
        updateUI();
      }
    }

    function isLikelyPalm(e) {
      if (e.pointerType !== 'touch') return false;
      if (Date.now() - sp.lastPenUpTime < PALM_COOLDOWN_MS) return true;
      if ((e.width && e.width > PALM_MAX_CONTACT_PX) || (e.height && e.height > PALM_MAX_CONTACT_PX)) {
        return true;
      }
      return false;
    }

    function getLocalPoint(e) {
      const rect = canvas.getBoundingClientRect();
      return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top
      };
    }

    function handlePointerDown(e) {
      if (!sp.active) return;
      if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
      if (sp.activePointerId !== null) return;
      if (isLikelyPalm(e)) return;

      syncCanvasResolution(true);

      e.preventDefault();
      e.stopPropagation();

      sp.activePointerId = e.pointerId;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch (err) {}

      const pt = getLocalPoint(e);
      const baseWidth = sp.tool === 'eraser' ? ERASER_WIDTH : getCurrentBaseWidth();
      const stroke = {
        tool: sp.tool,
        color: sp.color,
        baseWidth: baseWidth,
        canvasW: sp.cssWidth,
        canvasH: sp.cssHeight,
        points: [{ x: pt.x, y: pt.y, w: computePointWidth(e, baseWidth, sp.tool) }]
      };

      sp.currentStroke = stroke;
      sp.strokes.push(stroke);
      if (sp.strokes.length > MAX_STROKES) {
        sp.strokes.shift();
      }

      drawIncrementalSegment(stroke);
      updateUI();
    }

    function handlePointerMove(e) {
      if (!sp.active || !sp.currentStroke || e.pointerId !== sp.activePointerId) return;
      e.preventDefault();
      e.stopPropagation();

      const events = (typeof e.getCoalescedEvents === 'function') ? e.getCoalescedEvents() : null;
      const list = (events && events.length > 0) ? events : [e];
      const stroke = sp.currentStroke;

      for (let i = 0; i < list.length; i++) {
        const ev = list[i];
        const pt = getLocalPoint(ev);
        const last = stroke.points[stroke.points.length - 1];
        const dx = pt.x - last.x;
        const dy = pt.y - last.y;
        if (dx * dx + dy * dy < 1.5) continue;

        stroke.points.push({
          x: pt.x,
          y: pt.y,
          w: computePointWidth(ev, stroke.baseWidth, stroke.tool)
        });
        drawIncrementalSegment(stroke);
      }
    }

    function finishStroke(e) {
      if (e.pointerId !== sp.activePointerId) return;
      if (e.pointerType === 'pen') {
        sp.lastPenUpTime = Date.now();
      }
      if (sp.currentStroke && sp.currentStroke.points.length >= 2) {
        const pts = sp.currentStroke.points;
        const beforeLast = pts[pts.length - 2];
        const last = pts[pts.length - 1];
        applyStrokeStyle(sp.currentStroke, last.w);
        ctx.beginPath();
        ctx.moveTo((beforeLast.x + last.x) * 0.5, (beforeLast.y + last.y) * 0.5);
        ctx.lineTo(last.x, last.y);
        ctx.stroke();
      }
      try {
        if (canvas.hasPointerCapture && canvas.hasPointerCapture(e.pointerId)) {
          canvas.releasePointerCapture(e.pointerId);
        }
      } catch (err) {}
      sp.currentStroke = null;
      sp.activePointerId = null;
    }

    canvas.addEventListener('pointerdown', handlePointerDown);
    canvas.addEventListener('pointermove', handlePointerMove);
    canvas.addEventListener('pointerup', finishStroke);
    canvas.addEventListener('pointercancel', finishStroke);

    // Prevent iOS Safari rubber-band scroll & text callout while handwriting
    canvas.addEventListener('touchstart', (e) => {
      if (sp.active) e.preventDefault();
    }, { passive: false });
    canvas.addEventListener('touchmove', (e) => {
      if (sp.active) e.preventDefault();
    }, { passive: false });

    // Dock controls (stop propagation so dock clicks never leak to canvas)
    dock.addEventListener('pointerdown', (e) => e.stopPropagation());
    dock.addEventListener('click', (e) => {
      e.stopPropagation();
      const btn = e.target.closest('button');
      if (!btn || btn.disabled) return;

      const action = btn.getAttribute('data-sp-action');
      const color = btn.getAttribute('data-sp-color');
      const size = btn.getAttribute('data-sp-size');
      const tool = btn.getAttribute('data-sp-tool');

      if (action === 'toggle') {
        setActive(!sp.active);
      } else if (action === 'undo') {
        undo();
      } else if (action === 'clear') {
        clear(false);
      } else if (color) {
        setColor(color);
      } else if (size) {
        setSize(size);
      } else if (tool) {
        setTool(tool);
      }
    });

    // Keyboard ergonomics (when not typing in math input boxes)
    document.addEventListener('keydown', (e) => {
      if (!sp.active) return;
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        undo();
      } else if (e.key === 'Escape') {
        setActive(false);
      }
    });

    // Reset button integration (clear temporary ink when student resets canvas)
    const resetBtn = document.getElementById('tool-reset');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        if (sp.strokes.length > 0) clear(false);
      });
    }

    // ResizeObserver for crisp HiDPI on tablet orientation change / split-screen resize
    if (typeof window.ResizeObserver === 'function') {
      const ro = new ResizeObserver(() => {
        if (host.offsetWidth > 0 && host.offsetHeight > 0) {
          syncCanvasResolution(true);
        }
      });
      ro.observe(host);
    } else {
      window.addEventListener('resize', () => syncCanvasResolution(true));
    }

    // Substep / view change detector -> auto-clear temporary notes & re-check native freehand coexistence
    sp.lastContextSig = getContextSignature();
    let checkScheduled = false;
    function scheduleContextCheck() {
      if (checkScheduled) return;
      checkScheduled = true;
      requestAnimationFrame(() => {
        checkScheduled = false;
        const viewAct = document.getElementById('view-activity');
        if (viewAct && window.getComputedStyle(viewAct).display === 'none') {
          if (sp.strokes.length > 0 || sp.active) {
            clear(true);
            sp.active = false;
            updateUI();
          }
          return;
        }
        const nextSig = getContextSignature();
        if (nextSig && sp.lastContextSig && nextSig !== sp.lastContextSig) {
          sp.lastContextSig = nextSig;
          clear(true);
          sp.active = false;
          updateUI();
        } else if (nextSig && !sp.lastContextSig) {
          sp.lastContextSig = nextSig;
        }
        syncNativeFreehandCoexistence();
      });
    }

    if (typeof window.MutationObserver === 'function') {
      const mo = new MutationObserver(scheduleContextCheck);

      // Lightweight attribute-only observation for view & native freehand toggles (never observe #two-container subtree!)
      [
        document.getElementById('view-activity'),
        document.getElementById('freehand-drawing-canvas')
      ].filter(Boolean).forEach((el) => {
        mo.observe(el, {
          attributes: true,
          attributeFilter: ['style', 'class'],
          subtree: false
        });
      });

      // Narrow substep indicator observation
      [
        document.getElementById('substep-dropdown-select'),
        document.getElementById('substep-counter-badge'),
        document.getElementById('mission-text'),
        document.getElementById('mission-desc')
      ].filter(Boolean).forEach((el) => {
        mo.observe(el, {
          attributes: true,
          attributeFilter: ['value'],
          childList: true,
          characterData: true,
          subtree: true
        });
      });
    }

    const dropdown = document.getElementById('substep-dropdown-select');
    if (dropdown) {
      dropdown.addEventListener('change', scheduleContextCheck);
    }

    // Wrap global loadSubStep if defined later so substep switches are caught instantaneously
    function hookLoadSubStep() {
      if (typeof window.loadSubStep === 'function' && !window.loadSubStep.__rbScratchpadWrapped) {
        const origLoad = window.loadSubStep;
        const wrapped = function () {
          const prevSig = getContextSignature();
          const prevArg = arguments.length > 0 ? String(arguments[0]) : '';
          const prevStep = (window.state && window.state.subStep) ? String(window.state.subStep) : '';
          const res = origLoad.apply(this, arguments);
          const nextSig = getContextSignature();
          const nextStep = (window.state && window.state.subStep) ? String(window.state.subStep) : prevArg;

          const changedByStep = prevStep && nextStep && prevStep !== nextStep;
          const changedBySig = prevSig && nextSig && prevSig !== nextSig;

          if (changedByStep || changedBySig) {
            sp.lastContextSig = nextSig;
            clear(true);
            sp.active = false;
          } else if (nextSig) {
            sp.lastContextSig = nextSig;
          }
          syncNativeFreehandCoexistence();
          if (host.offsetWidth > 0 && host.offsetHeight > 0) {
            syncCanvasResolution(true);
          }
          return res;
        };
        wrapped.__rbScratchpadWrapped = true;
        window.loadSubStep = wrapped;
      }
    }

    hookLoadSubStep();
    setTimeout(hookLoadSubStep, 0);
    window.addEventListener('load', () => {
      hookLoadSubStep();
      syncCanvasResolution(true);
      syncNativeFreehandCoexistence();
    });

    syncCanvasResolution(false);
    syncNativeFreehandCoexistence();

    return {
      __initialized: true,
      setActive,
      toggle: () => setActive(!sp.active),
      setTool,
      setColor,
      setSize,
      undo,
      clear: () => clear(false),
      redraw: redrawAll,
      getState: () => ({
        active: sp.active,
        tool: sp.tool,
        color: sp.color,
        sizeKey: sp.sizeKey,
        strokeCount: sp.strokes.length,
        width: sp.cssWidth,
        height: sp.cssHeight,
        hiddenByNative: dock.classList.contains('is-hidden')
      })
    };
  }

  function bootstrap() {
    if (window.RedbookScratchpad && window.RedbookScratchpad.__initialized) return;
    const host = findHostContainer();
    if (!host) return;
    injectStyles();
    window.RedbookScratchpad = createController(host);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})(window, document);
