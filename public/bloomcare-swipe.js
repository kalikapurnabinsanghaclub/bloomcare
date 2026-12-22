/* BloomCare Swipe Tab Navigation & Motion Enhancement */
(function () {
  'use strict';

  var TAB_ORDER = ['profile', 'medical', 'period', 'safe', 'water', 'medicine', 'nutrition'];
  var IGNORE_SELECTOR = [
    'nav',
    '.dp-day-tabs',
    '.dp-chips',
    '.fsw',
    'input',
    'select',
    'textarea',
    'button',
    '.glass',
    'canvas',
    '.cyc',
    'a',
    '.bc-swipe-nav'
  ].join(',');

  var SWIPE_MIN_X = 55;
  var SWIPE_RATIO = 1.4;
  var LOCK_THRESHOLD = 12;
  var EASING = 'cubic-bezier(.22, 1, .36, 1)';
  var ANIM_MS = 280;

  var reducedMotionQuery = typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : { matches: false };

  function isReducedMotion() {
    return !!(reducedMotionQuery && reducedMotionQuery.matches);
  }

  function injectStyles() {
    if (document.getElementById('bc-swipe-styles')) return;
    var style = document.createElement('style');
    style.id = 'bc-swipe-styles';
    style.textContent = [
      '/* Overrides default vertical fade when directional swipe motion runs */',
      '.sec.bc-swipe-anim-left {',
      '  animation: bcSwipeInLeft ' + ANIM_MS + 'ms ' + EASING + ' both;',
      '  will-change: transform, opacity;',
      '}',
      '.sec.bc-swipe-anim-right {',
      '  animation: bcSwipeInRight ' + ANIM_MS + 'ms ' + EASING + ' both;',
      '  will-change: transform, opacity;',
      '}',
      '@keyframes bcSwipeInLeft {',
      '  from { opacity: 0.35; transform: translateX(28px); }',
      '  to   { opacity: 1;    transform: translateX(0); }',
      '}',
      '@keyframes bcSwipeInRight {',
      '  from { opacity: 0.35; transform: translateX(-28px); }',
      '  to   { opacity: 1;    transform: translateX(0); }',
      '}',
      '.bc-swipe-nav {',
      '  display: flex;',
      '  align-items: center;',
      '  justify-content: center;',
      '  gap: 8px;',
      '  padding: 2px 13px 6px;',
      '  user-select: none;',
      '  -webkit-user-select: none;',
      '}',
      '.bc-swipe-hint {',
      '  font-size: 9.5px;',
      '  font-weight: 600;',
      '  letter-spacing: 0.3px;',
      '  color: rgba(123, 59, 110, 0.48);',
      '  white-space: nowrap;',
      '}',
      '.bc-swipe-dots {',
      '  display: flex;',
      '  align-items: center;',
      '  gap: 5px;',
      '}',
      '.bc-swipe-dot {',
      '  appearance: none;',
      '  -webkit-appearance: none;',
      '  border: none;',
      '  padding: 0;',
      '  width: 6px;',
      '  height: 6px;',
      '  border-radius: 50%;',
      '  background: rgba(194, 99, 143, 0.28);',
      '  cursor: pointer;',
      '  transition: transform 240ms ' + EASING + ', background 240ms ' + EASING + ', opacity 240ms ' + EASING + ';',
      '}',
      '.bc-swipe-dot:focus-visible {',
      '  outline: 2px solid var(--rose, #E8608A);',
      '  outline-offset: 2px;',
      '}',
      '.bc-swipe-dot.active {',
      '  background: linear-gradient(135deg, var(--rose, #E8608A), var(--plum, #7B3B6E));',
      '  transform: scale(1.42);',
      '  opacity: 1;',
      '}',
      '.bc-swipe-pill {',
      '  position: fixed;',
      '  top: 50%;',
      '  z-index: 900;',
      '  pointer-events: none;',
      '  display: flex;',
      '  align-items: center;',
      '  gap: 5px;',
      '  padding: 8px 13px;',
      '  border-radius: 999px;',
      '  font-size: 11.5px;',
      '  font-weight: 700;',
      '  color: #fff;',
      '  background: linear-gradient(135deg, rgba(123, 59, 110, 0.92), rgba(232, 96, 138, 0.92));',
      '  box-shadow: 0 8px 24px rgba(123, 59, 110, 0.28);',
      '  backdrop-filter: blur(8px);',
      '  -webkit-backdrop-filter: blur(8px);',
      '  opacity: 0;',
      '  transition: opacity 180ms ' + EASING + ', transform 180ms ' + EASING + ';',
      '  white-space: nowrap;',
      '}',
      '.bc-swipe-pill.right {',
      '  right: 12px;',
      '  transform: translate(18px, -50%) scale(0.92);',
      '}',
      '.bc-swipe-pill.left {',
      '  left: 12px;',
      '  transform: translate(-18px, -50%) scale(0.92);',
      '}',
      '.bc-swipe-pill.show {',
      '  opacity: 1;',
      '  transform: translate(0, -50%) scale(1);',
      '}',
      '.bc-swipe-pill.ready {',
      '  box-shadow: 0 10px 28px rgba(232, 96, 138, 0.42);',
      '}',
      '@media (prefers-reduced-motion: reduce) {',
      '  .sec.bc-swipe-anim-left,',
      '  .sec.bc-swipe-anim-right {',
      '    animation: none !important;',
      '  }',
      '  .bc-swipe-dot,',
      '  .bc-swipe-pill {',
      '    transition: none !important;',
      '  }',
      '}'
    ].join('\n');
    document.head.appendChild(style);
  }

  function getCurrentTabId() {
    for (var i = 0; i < TAB_ORDER.length; i++) {
      var el = document.getElementById(TAB_ORDER[i]);
      if (el && el.classList.contains('active')) return TAB_ORDER[i];
    }
    return TAB_ORDER[0];
  }

  function getTabIndex(id) {
    return TAB_ORDER.indexOf(id);
  }

  function getTabElement(id) {
    var tabs = document.querySelectorAll('.tab');
    for (var i = 0; i < tabs.length; i++) {
      var onclick = tabs[i].getAttribute('onclick') || '';
      if (onclick.indexOf("'" + id + "'") !== -1) return tabs[i];
    }
    return null;
  }

  function getTabLabel(id) {
    var el = getTabElement(id);
    if (el && el.textContent) return el.textContent.trim();
    return id.charAt(0).toUpperCase() + id.slice(1);
  }

  function scrollActiveTabIntoView(id) {
    var tab = getTabElement(id);
    if (!tab || typeof tab.scrollIntoView !== 'function') return;
    try {
      tab.scrollIntoView({
        behavior: isReducedMotion() ? 'auto' : 'smooth',
        inline: 'center',
        block: 'nearest'
      });
    } catch (_err) {
      tab.scrollIntoView(false);
    }
  }

  function updateDots(activeId) {
    var dots = document.querySelectorAll('.bc-swipe-dot');
    for (var i = 0; i < dots.length; i++) {
      var dotId = dots[i].getAttribute('data-tab');
      var isActive = dotId === activeId;
      dots[i].classList.toggle('active', isActive);
      if (isActive) {
        dots[i].setAttribute('aria-current', 'page');
      } else {
        dots[i].removeAttribute('aria-current');
      }
    }
  }

  function applyDirectionAnimation(id, dir) {
    var sec = document.getElementById(id);
    if (!sec) return;
    sec.classList.remove('bc-swipe-anim-left', 'bc-swipe-anim-right');
    if (isReducedMotion() || !dir) return;
    // Force reflow so rapid consecutive switches re-trigger the keyframes cleanly
    void sec.offsetWidth;
    var cls = dir === 'left' ? 'bc-swipe-anim-left' : 'bc-swipe-anim-right';
    sec.classList.add(cls);
    clearTimeout(sec._bcSwipeTimer);
    sec._bcSwipeTimer = setTimeout(function () {
      sec.classList.remove('bc-swipe-anim-left', 'bc-swipe-anim-right');
    }, ANIM_MS + 40);
  }

  function buildProgressBar() {
    if (document.querySelector('.bc-swipe-nav')) return;
    var nav = document.querySelector('#app > nav');
    if (!nav || !nav.parentNode) return;

    var bar = document.createElement('div');
    bar.className = 'bc-swipe-nav';
    bar.setAttribute('aria-label', 'Tab progress');

    var leftHint = document.createElement('span');
    leftHint.className = 'bc-swipe-hint';
    leftHint.setAttribute('aria-hidden', 'true');
    leftHint.textContent = '← Swipe';

    var dotsWrap = document.createElement('div');
    dotsWrap.className = 'bc-swipe-dots';

    TAB_ORDER.forEach(function (id) {
      var dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'bc-swipe-dot';
      dot.setAttribute('data-tab', id);
      dot.setAttribute('aria-label', 'Go to ' + id);
      dot.addEventListener('click', function () {
        if (typeof window.ST === 'function') window.ST(id);
      });
      dotsWrap.appendChild(dot);
    });

    var rightHint = document.createElement('span');
    rightHint.className = 'bc-swipe-hint';
    rightHint.setAttribute('aria-hidden', 'true');
    rightHint.textContent = 'Swipe →';

    bar.appendChild(leftHint);
    bar.appendChild(dotsWrap);
    bar.appendChild(rightHint);
    nav.parentNode.insertBefore(bar, nav.nextSibling);
    updateDots(getCurrentTabId());
  }

  var pillEl = null;
  function ensurePill() {
    if (pillEl) return pillEl;
    pillEl = document.createElement('div');
    pillEl.className = 'bc-swipe-pill right';
    pillEl.setAttribute('aria-hidden', 'true');
    document.body.appendChild(pillEl);
    return pillEl;
  }

  function showPill(side, text, ready) {
    var el = ensurePill();
    el.className = 'bc-swipe-pill ' + side + ' show' + (ready ? ' ready' : '');
    el.textContent = text;
  }

  function hidePill() {
    if (!pillEl) return;
    pillEl.classList.remove('show', 'ready');
  }

  function wrapST() {
    if (typeof window.ST !== 'function' || window.ST._bcSwipeWrapped) return;
    var origST = window.ST;

    var enhancedST = function (id, opts) {
      var prevId = getCurrentTabId();
      var prevIdx = getTabIndex(prevId);
      var nextIdx = getTabIndex(id);
      var dir = opts && opts.dir;
      if (!dir && prevIdx !== -1 && nextIdx !== -1 && prevIdx !== nextIdx) {
        dir = nextIdx > prevIdx ? 'left' : 'right';
      }

      var result = origST.apply(this, arguments);

      if (prevId !== id || (opts && opts.forceAnim)) {
        applyDirectionAnimation(id, dir);
      }
      updateDots(id);
      scrollActiveTabIntoView(id);
      return result;
    };

    enhancedST._bcSwipeWrapped = true;
    window.ST = enhancedST;
  }

  function attachSwipeListeners() {
    var app = document.getElementById('app');
    if (!app || app._bcSwipeBound) return;
    app._bcSwipeBound = true;

    var tracking = false;
    var locked = null; // 'h' | 'v' | null
    var startX = 0;
    var startY = 0;
    var startIdx = 0;

    app.addEventListener('touchstart', function (e) {
      if (!e.touches || e.touches.length !== 1) {
        tracking = false;
        return;
      }
      var target = e.target;
      if (target && typeof target.closest === 'function' && target.closest(IGNORE_SELECTOR)) {
        tracking = false;
        return;
      }
      tracking = true;
      locked = null;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      startIdx = getTabIndex(getCurrentTabId());
    }, { passive: true });

    app.addEventListener('touchmove', function (e) {
      if (!tracking || !e.touches || e.touches.length !== 1) return;
      var dx = e.touches[0].clientX - startX;
      var dy = e.touches[0].clientY - startY;
      var adx = Math.abs(dx);
      var ady = Math.abs(dy);

      if (locked === null && (adx > LOCK_THRESHOLD || ady > LOCK_THRESHOLD)) {
        locked = adx > ady * SWIPE_RATIO ? 'h' : 'v';
        if (locked === 'v') {
          tracking = false;
          hidePill();
          return;
        }
      }

      if (locked === 'h') {
        var isReady = adx >= SWIPE_MIN_X && adx > ady * SWIPE_RATIO;
        if (dx < 0) {
          var nextId = TAB_ORDER[startIdx + 1];
          if (nextId) {
            showPill('right', getTabLabel(nextId) + ' →', isReady);
          } else {
            hidePill();
          }
        } else if (dx > 0) {
          var prevId = TAB_ORDER[startIdx - 1];
          if (prevId) {
            showPill('left', '← ' + getTabLabel(prevId), isReady);
          } else {
            hidePill();
          }
        }
      }
    }, { passive: true });

    app.addEventListener('touchend', function (e) {
      hidePill();
      if (!tracking) return;
      tracking = false;

      var touch = e.changedTouches && e.changedTouches[0];
      if (!touch) return;

      var dx = touch.clientX - startX;
      var dy = touch.clientY - startY;
      if (Math.abs(dx) < SWIPE_MIN_X || Math.abs(dx) <= Math.abs(dy) * SWIPE_RATIO) {
        return;
      }

      var curIdx = getTabIndex(getCurrentTabId());
      if (curIdx === -1) return;

      if (dx < 0 && curIdx < TAB_ORDER.length - 1) {
        var nextId = TAB_ORDER[curIdx + 1];
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          try { navigator.vibrate(10); } catch (_err) { /* ignore */ }
        }
        window.ST(nextId, { dir: 'left', forceAnim: true });
      } else if (dx > 0 && curIdx > 0) {
        var prevId = TAB_ORDER[curIdx - 1];
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          try { navigator.vibrate(10); } catch (_err) { /* ignore */ }
        }
        window.ST(prevId, { dir: 'right', forceAnim: true });
      }
    }, { passive: true });

    app.addEventListener('touchcancel', function () {
      tracking = false;
      locked = null;
      hidePill();
    }, { passive: true });
  }

  function init() {
    injectStyles();
    wrapST();
    buildProgressBar();
    attachSwipeListeners();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.BloomCareSwipe = {
    tabs: TAB_ORDER.slice(),
    goNext: function () {
      var idx = getTabIndex(getCurrentTabId());
      if (idx >= 0 && idx < TAB_ORDER.length - 1) {
        window.ST(TAB_ORDER[idx + 1], { dir: 'left', forceAnim: true });
      }
    },
    goPrev: function () {
      var idx = getTabIndex(getCurrentTabId());
      if (idx > 0) {
        window.ST(TAB_ORDER[idx - 1], { dir: 'right', forceAnim: true });
      }
    }
  };
})();
