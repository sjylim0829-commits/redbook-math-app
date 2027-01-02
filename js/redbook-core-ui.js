/**
 * Redbook Math App — Shared Editorial Core UI & Readability Runtime (v2.3.0)
 * Centralizes shared Canvas typography helpers, Worksheet Readability v2.1,
 * and Viewport-Adaptive Smart Tab-Bar Scroll Fade across all 16 G1/G2 units.
 */
(function (window, document) {
  'use strict';

  if (window.__RB_CORE_UI_VERSION__ === '2.3.0') return;
  window.__RB_CORE_UI_VERSION__ = '2.3.0';

  // === Readability v2.1 Canvas Typography Helpers ===
  function rbCanvasDims(ctx) {
    const cv = ctx && ctx.canvas;
    if (!cv) return { cw: 500, ch: 500, isFull: true, isShort: false };
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = cv.clientWidth || (cv.width / dpr) || 500;
    const ch = cv.clientHeight || (cv.height / dpr) || 500;
    return {
      cw,
      ch,
      isFull: cw >= 300 && ch >= 195,
      isShort: cw >= 300 && ch >= 195 && ch < 310
    };
  }

  function rbFontPx(ctx, rawSize) {
    const sz = Number(rawSize);
    if (!Number.isFinite(sz) || sz <= 0) return 13;
    const d = rbCanvasDims(ctx);
    if (!d.isFull) return sz; // preserve 5x5 teacher preview cards
    if (d.isShort) return Math.round(Math.max(12, sz * 1.08) * 10) / 10; // short-viewport safety
    const minPx = 13;
    const boosted = sz >= 16
      ? Math.min(sz * 1.12, sz + 2.5)
      : Math.max(minPx, sz * 1.24);
    return Math.round(boosted * 10) / 10;
  }

  function rbBoostFontStr(ctx, fontStr) {
    const s = String(fontStr || '');
    return s.replace(/(\d+(?:\.\d+)?)px\b/, (_, n) => `${rbFontPx(ctx, parseFloat(n))}px`);
  }

  function rbSplitBalancedLines(ctx, text, maxW) {
    const raw = String(text == null ? '' : text);
    const paras = raw.split('\n');
    if (!maxW || maxW < 85) return paras;
    const out = [];
    for (let p = 0; p < paras.length; p++) {
      const ln = paras[p];
      if (!ln || ctx.measureText(ln).width <= maxW || !ln.includes(' ')) {
        out.push(ln);
        continue;
      }
      const spaces = [];
      for (let i = 0; i < ln.length; i++) if (ln[i] === ' ') spaces.push(i);
      const mid = ln.length / 2;
      let bestIdx = spaces[0];
      let bestDist = Infinity;
      for (let i = 0; i < spaces.length; i++) {
        const dist = Math.abs(spaces[i] - mid);
        if (dist < bestDist) { bestDist = dist; bestIdx = spaces[i]; }
      }
      const a = ln.slice(0, bestIdx).trim();
      const b = ln.slice(bestIdx + 1).trim();
      if (a && b && ctx.measureText(a).width <= maxW * 1.04 && ctx.measureText(b).width <= maxW * 1.04) {
        out.push(a, b);
        continue;
      }
      const words = ln.split(' ');
      let cur = '';
      for (let i = 0; i < words.length; i++) {
        const cand = cur ? cur + ' ' + words[i] : words[i];
        if (cur && ctx.measureText(cand).width > maxW) {
          out.push(cur);
          cur = words[i];
        } else {
          cur = cand;
        }
      }
      if (cur) out.push(cur);
    }
    return out;
  }

  function rbFillTextSafe(ctx, str, x, y, maxW) {
    const s = String(str == null ? '' : str);
    if (!maxW || maxW <= 10) {
      ctx.fillText(s, x, y);
      return;
    }
    const tw = ctx.measureText(s).width;
    if (tw <= maxW) {
      ctx.fillText(s, x, y);
    } else {
      const safeW = Math.max(maxW, tw * 0.89);
      ctx.fillText(s, x, y, safeW);
    }
  }

  function rbDrawFooterBox(ctx, fillStrokeBoxFn, area, y, h, bg, border, text, color, isPreview, fontFamily) {
    if (h < 16) return;
    const fw = area.w;
    const ff = fontFamily || "'Pretendard Variable', Pretendard, 'Malgun Gothic', sans-serif";
    const fz = isPreview ? Math.min(10.5, Math.max(8.5, h * 0.42)) : rbFontPx(ctx, 10.5);
    ctx.save();
    ctx.font = `700 ${fz}px ${ff}`;
    const maxTw = Math.max(100, fw - 18);
    const lines = isPreview ? [String(text == null ? '' : text)] : rbSplitBalancedLines(ctx, text, maxTw);
    const lh = fz * 1.24;
    const neededH = lines.length > 1 ? Math.max(h, Math.ceil(lines.length * lh + 10)) : Math.max(h, isPreview ? h : 30);
    const boxY = y - Math.max(0, neededH - h);
    fillStrokeBoxFn(ctx, area.x, boxY, fw, neededH, 8, bg || '#eff6ff', border || '#bfdbfe', 1.2);
    ctx.font = `700 ${fz}px ${ff}`;
    ctx.fillStyle = color || '#1d4ed8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const startY = boxY + neededH / 2 - ((lines.length - 1) * lh) / 2;
    for (let i = 0; i < lines.length; i++) {
      rbFillTextSafe(ctx, lines[i], area.x + fw / 2, startY + i * lh, maxTw);
    }
    ctx.restore();
  }

  // === Readability v2.1 Worksheet Formatter ===
  function rbFormatStepHeading(heading) {
    let h = String(heading == null ? '' : heading);
    h = h.replace(/\s*\(교과서\s*채점\s*기준\s*\d+%\)/g, '');
    h = h.replace(/\s*\(배점\s*\d+%\)/g, '');
    h = h.replace(/\s*\[배점\s*\d+%\]/g, '');
    return h.trim();
  }

  function rbFormatStepBody(bodyHtml) {
    let html = String(bodyHtml == null ? '' : bodyHtml);
    if (/<table\b/i.test(html)) return html;
    if (/<input\b|<select\b|choice-chip-group/i.test(html)) {
      html = html.replace(/(?:\s|&nbsp;)*&nbsp;\|&nbsp;(?:\s|&nbsp;)*/g, '<span class="subitem-break"></span>');
      html = html.replace(/\s+\|\s+(?=(?:\(\d+\)|[①-⑩]|[가-하]\.|\$\(|<input|<span|[가-힣A-Za-z]))/g, '<span class="subitem-break"></span>');
    }
    return html;
  }

  function rbPostProcessWorksheetReadability(area) {
    if (!area) return;

    const inputs = Array.from(area.querySelectorAll('.worksheet-step-body input.proof-input-text'));
    inputs.forEach((inp) => {
      if (!inp.parentNode) return;
      if (inp.closest('td, th, .inline-field')) return;
      const wStyle = (inp.style && inp.style.width) || '';
      if (wStyle === '100%' || wStyle === '95%' || wStyle === '90%') return;

      const wrap = document.createElement('span');
      wrap.className = 'inline-field';
      const parent = inp.parentNode;

      const prev = inp.previousSibling;
      let movedPrev = null;
      if (prev && prev.nodeType === 1 && prev.classList && prev.classList.contains('katex')) {
        const kt = (prev.textContent || '').trim();
        if (kt.length <= 24 && /[=:]$/.test(kt)) movedPrev = prev;
      } else if (prev && prev.nodeType === 3) {
        const txt = prev.nodeValue || '';
        const m = txt.match(/((?:[^\s<>]{1,10}\s*)?[=:]\s*)$/);
        if (m && m[1] && m[1].trim().length <= 14) {
          const before = txt.slice(0, txt.length - m[1].length);
          if (before.length > 0) {
            prev.nodeValue = before;
            movedPrev = document.createTextNode(m[1].replace(/^\s+/, ''));
          } else {
            movedPrev = prev;
          }
        }
      }

      let next = inp.nextSibling;
      let movedNextWs = null;
      let movedNext = null;
      if (next && next.nodeType === 3) {
        const ntxt = next.nodeValue || '';
        const um = ntxt.match(/^(\s*(?:\(cm²\)|\(cm³\)|\(cm\)|\(m²\)|\(m\)|\(분\)|\(초\)|\(명\)|\(개\)|\(원\)|cm²|cm³|cm|m²|m³|m|km²|km|mm|kg|mg|g|kcal|mL|L|시간|분|초|명|개|회|원|쪽|배|가지|판|칸|점|줄|쌍|각|권|자루|송이|병|봉지|마리|층|일|년|월|주|가구|기압|°C|°F|°|℃|%))(?=$|\s|[.,)\];])/);
        if (um && um[1]) {
          next.nodeValue = ntxt.slice(um[1].length);
          movedNext = document.createTextNode(um[1].replace(/^\s+/, ''));
        } else if (/^\s+$/.test(ntxt) && next.nextSibling && next.nextSibling.nodeType === 1 && next.nextSibling.classList && next.nextSibling.classList.contains('katex')) {
          const kt = (next.nextSibling.textContent || '').replace(/\s+/g, '').trim();
          if (kt.length <= 6 && /^(°C|°F|°|∘|cm²|cm³|cm|m²|m|%|π)$/.test(kt)) {
            movedNextWs = next;
            movedNext = next.nextSibling;
          }
        }
      } else if (next && next.nodeType === 1 && next.classList && next.classList.contains('katex')) {
        const kt = (next.textContent || '').replace(/\s+/g, '').trim();
        if (kt.length <= 6 && /^(°C|°F|°|∘|cm²|cm³|cm|m²|m|%|π)$/.test(kt)) {
          movedNext = next;
        }
      }

      if (movedPrev || movedNext) {
        parent.insertBefore(wrap, inp);
        if (movedPrev) wrap.appendChild(movedPrev);
        wrap.appendChild(inp);
        if (movedNextWs) wrap.appendChild(movedNextWs);
        if (movedNext) wrap.appendChild(movedNext);
      }
    });

    area.querySelectorAll('.worksheet-step-body').forEach((body) => {
      const groups = Array.from(body.querySelectorAll('.choice-chip-group:not(.inline-chips)'));
      if (groups.length >= 3) {
        groups.forEach((grp) => {
          const chips = Array.from(grp.querySelectorAll('.choice-chip'));
          if (chips.length >= 4 && chips.every((c) => (c.textContent || '').trim().length <= 26)) {
            grp.classList.add('is-two-col');
          }
        });
      }
    });
  }

  // === P2-3: Viewport-Adaptive Smart Horizontal Tab-Bar Scroll Fade ===
  function initSmartTabBarScroll() {
    if (!document) return;
    const tabBar = document.getElementById('main-tab-bar');
    if (!tabBar || tabBar._rbScrollBound) return;
    tabBar._rbScrollBound = true;

    const updateFade = () => {
      const maxScroll = tabBar.scrollWidth - tabBar.clientWidth;
      if (maxScroll <= 3) {
        tabBar.classList.remove('can-scroll-left', 'can-scroll-right');
        return;
      }
      tabBar.classList.toggle('can-scroll-left', tabBar.scrollLeft > 4);
      tabBar.classList.toggle('can-scroll-right', tabBar.scrollLeft < maxScroll - 4);
    };

    const revealActive = (mutations) => {
      if (Array.isArray(mutations) && mutations.every((m) => m.target === tabBar)) return;
      const active = tabBar.querySelector('.tab-btn.active');
      if (active && typeof active.scrollIntoView === 'function' && tabBar.scrollWidth > tabBar.clientWidth + 4) {
        try {
          active.scrollIntoView({ behavior: 'auto', inline: 'nearest', block: 'nearest' });
        } catch (_e) {
          active.scrollIntoView();
        }
      }
      updateFade();
    };

    tabBar.addEventListener('scroll', updateFade, { passive: true });
    window.addEventListener('resize', updateFade, { passive: true });

    if (typeof ResizeObserver !== 'undefined') {
      try { new ResizeObserver(updateFade).observe(tabBar); } catch (_e) {}
    }
    if (typeof MutationObserver !== 'undefined') {
      try {
        new MutationObserver(revealActive).observe(tabBar, {
          attributes: true,
          attributeFilter: ['class'],
          subtree: true
        });
      } catch (_e) {}
    }

    // Re-check once webfonts settle and view activates
    setTimeout(updateFade, 120);
    setTimeout(updateFade, 500);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initSmartTabBarScroll, { once: true });
  } else {
    initSmartTabBarScroll();
  }

  window.rbCanvasDims = rbCanvasDims;
  window.rbFontPx = rbFontPx;
  window.rbBoostFontStr = rbBoostFontStr;
  window.rbSplitBalancedLines = rbSplitBalancedLines;
  window.rbFillTextSafe = rbFillTextSafe;
  window.rbDrawFooterBox = rbDrawFooterBox;
  window.rbFormatStepHeading = rbFormatStepHeading;
  window.rbFormatStepBody = rbFormatStepBody;
  window.rbPostProcessWorksheetReadability = rbPostProcessWorksheetReadability;
  window.rbInitSmartTabBarScroll = initSmartTabBarScroll;
})(window, document);
