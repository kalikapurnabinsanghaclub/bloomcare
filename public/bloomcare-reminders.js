(function (global) {
  'use strict';

  const WATER_REM_KEY = 'bc_water_rem';
  const WATER_LAST_KEY = 'bc_water_rem_last';
  const WATER_HIST_KEY = 'bc_water_hist';
  const MED_REM_KEY = 'bc_med_rem';
  const MED_FIRED_KEY = 'bc_med_rem_fired';
  const MED_TAKEN_KEY = 'bc_med_taken';
  const MEDS_STORE_KEY = 'bc_meds';

  const DEFAULT_WATER_REM = {
    enabled: false,
    intervalMin: 60,
    startTime: '07:00',
    endTime: '22:00',
    message: 'Time to drink a glass of water! \uD83D\uDCA7'
  };

  const DEFAULT_MED_REM = {
    enabled: false,
    messageTemplate: 'Time to take {med}! \uD83D\uDC8A'
  };

  const WATER_PRESETS = [30, 60, 90, 120];
  const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  let waterTimerId = null;
  let medTimerId = null;
  let latestMedsRef = null;
  let waterLastFiredMem = 0;
  let medFiredMem = {};

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function localDateStr(d) {
    const dt = d instanceof Date ? d : new Date();
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const day = String(dt.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function addDays(d, delta) {
    const dt = d instanceof Date ? new Date(d.getTime()) : new Date();
    dt.setDate(dt.getDate() + delta);
    return dt;
  }

  function readStore(key, fallback) {
    try {
      const raw = global.localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed !== null && parsed !== undefined ? parsed : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function writeStore(key, val) {
    try {
      global.localStorage.setItem(key, JSON.stringify(val));
      return true;
    } catch (e) {
      return false;
    }
  }

  function clampInt(val, min, max, fallback) {
    const n = parseInt(val, 10);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function parseHHMM(str) {
    if (typeof str !== 'string') return null;
    const m = /^(\d{1,2}):(\d{2})$/.exec(str.trim());
    if (!m) return null;
    const hh = parseInt(m[1], 10);
    const mm = parseInt(m[2], 10);
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
    return hh * 60 + mm;
  }

  function nowHHMM(dt) {
    const d = dt instanceof Date ? dt : new Date();
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  function isWithinActiveHours(startTime, endTime, dt) {
    const start = parseHHMM(startTime);
    const end = parseHHMM(endTime);
    if (start === null || end === null) return true;
    const d = dt instanceof Date ? dt : new Date();
    const cur = d.getHours() * 60 + d.getMinutes();
    if (start <= end) {
      return cur >= start && cur <= end;
    }
    return cur >= start || cur <= end;
  }

  function formatDisplayDate(dateStr) {
    if (typeof dateStr !== 'string') return '';
    const parts = dateStr.split('-');
    if (parts.length !== 3) return dateStr;
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10) - 1;
    const day = parseInt(parts[2], 10);
    if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(day)) return dateStr;
    return day + ' ' + (MONTH_NAMES[m] || '') + ' ' + y;
  }

  function getWaterReminderConfig() {
    const saved = readStore(WATER_REM_KEY, {});
    const cfg = saved && typeof saved === 'object' ? saved : {};
    return {
      enabled: Boolean(cfg.enabled),
      intervalMin: clampInt(cfg.intervalMin, 1, 720, DEFAULT_WATER_REM.intervalMin),
      startTime: parseHHMM(cfg.startTime) !== null ? cfg.startTime : DEFAULT_WATER_REM.startTime,
      endTime: parseHHMM(cfg.endTime) !== null ? cfg.endTime : DEFAULT_WATER_REM.endTime,
      message: typeof cfg.message === 'string' && cfg.message.trim()
        ? cfg.message.trim()
        : DEFAULT_WATER_REM.message
    };
  }

  function getMedReminderConfig() {
    const saved = readStore(MED_REM_KEY, {});
    const cfg = saved && typeof saved === 'object' ? saved : {};
    return {
      enabled: Boolean(cfg.enabled),
      messageTemplate: typeof cfg.messageTemplate === 'string' && cfg.messageTemplate.trim()
        ? cfg.messageTemplate.trim()
        : DEFAULT_MED_REM.messageTemplate
    };
  }

  function getMedsList(meds) {
    if (Array.isArray(meds)) {
      latestMedsRef = meds;
      return meds;
    }
    if (Array.isArray(latestMedsRef)) return latestMedsRef;
    const stored = readStore(MEDS_STORE_KEY, []);
    return Array.isArray(stored) ? stored : [];
  }

  function getNotifPermission() {
    if (typeof global.Notification === 'undefined') return 'unsupported';
    return global.Notification.permission || 'default';
  }

  function permBadgeHtml() {
    const p = getNotifPermission();
    if (p === 'granted') {
      return '<span style="display:inline-block;padding:2px 9px;border-radius:50px;font-size:10.5px;font-weight:700;background:#E6FAF5;color:#1F6B5E;border:1px solid #6ECDB5;">Alerts Ready</span>';
    }
    if (p === 'denied') {
      return '<span style="display:inline-block;padding:2px 9px;border-radius:50px;font-size:10.5px;font-weight:700;background:#FFE8EC;color:#9B2C4D;border:1px solid #E8608A;">Browser Blocked</span>';
    }
    if (p === 'unsupported') {
      return '<span style="display:inline-block;padding:2px 9px;border-radius:50px;font-size:10.5px;font-weight:700;background:#F3EEF5;color:#6E5673;border:1px solid rgba(154,123,158,.35);">In-App Only</span>';
    }
    return '<span style="display:inline-block;padding:2px 9px;border-radius:50px;font-size:10.5px;font-weight:700;background:#FFF4E0;color:#7A4E00;border:1px solid #F0C26E;">Tap Save/Test to Allow</span>';
  }

  function ensureNotificationPermission() {
    if (typeof global.Notification === 'undefined') return Promise.resolve('unsupported');
    if (global.Notification.permission === 'granted') return Promise.resolve('granted');
    if (global.Notification.permission === 'denied') return Promise.resolve('denied');
    try {
      const res = global.Notification.requestPermission();
      return res && typeof res.then === 'function' ? res : Promise.resolve(res);
    } catch (e) {
      return Promise.resolve('default');
    }
  }

  function showBrowserNotification(title, body, tag) {
    if (typeof global.Notification === 'undefined' || global.Notification.permission !== 'granted') {
      return;
    }
    const opts = {
      body: body,
      tag: tag || 'bloomcare-reminder',
      icon: '/icon-192.png'
    };
    try {
      if (global.navigator && global.navigator.serviceWorker && global.navigator.serviceWorker.ready) {
        global.navigator.serviceWorker.ready
          .then(function (reg) {
            if (reg && typeof reg.showNotification === 'function') {
              return reg.showNotification(title, opts);
            }
            new global.Notification(title, opts);
          })
          .catch(function () {
            try { new global.Notification(title, opts); } catch (e) {}
          });
        return;
      }
    } catch (e) {}
    try {
      new global.Notification(title, opts);
    } catch (e) {}
  }

  function fireReminderNotification(title, body, tag) {
    if (typeof global.notify === 'function') {
      global.notify(body);
    }
    showBrowserNotification(title, body, tag);
  }

  function getWaterLastFired() {
    const stored = Number(readStore(WATER_LAST_KEY, 0));
    const safeStored = Number.isFinite(stored) ? stored : 0;
    return Math.max(waterLastFiredMem, safeStored);
  }

  function setWaterLastFired(ts) {
    waterLastFiredMem = ts;
    writeStore(WATER_LAST_KEY, ts);
  }

  function checkWaterReminderTick() {
    const cfg = getWaterReminderConfig();
    if (!cfg.enabled) return;
    const now = new Date();
    if (!isWithinActiveHours(cfg.startTime, cfg.endTime, now)) return;

    const nowMs = now.getTime();
    const intervalMs = cfg.intervalMin * 60 * 1000;
    const lastFired = getWaterLastFired();

    if (!lastFired) {
      setWaterLastFired(nowMs);
      return;
    }
    if (nowMs - lastFired >= intervalMs) {
      setWaterLastFired(nowMs);
      fireReminderNotification('BloomCare Water Reminder', cfg.message, 'bc-water-rem');
    }
  }

  function startWaterScheduler() {
    if (waterTimerId !== null) {
      clearInterval(waterTimerId);
    }
    waterTimerId = setInterval(checkWaterReminderTick, 30000);
  }

  function getMedFiredMap(today) {
    const stored = readStore(MED_FIRED_KEY, {});
    const map = {};
    const prefix = today + '|';
    if (stored && typeof stored === 'object') {
      Object.keys(stored).forEach(function (k) {
        if (k.indexOf(prefix) === 0 && stored[k]) map[k] = true;
      });
    }
    Object.keys(medFiredMem).forEach(function (k) {
      if (k.indexOf(prefix) === 0 && medFiredMem[k]) map[k] = true;
    });
    medFiredMem = map;
    return map;
  }

  function markMedFired(today, key) {
    const map = getMedFiredMap(today);
    map[key] = true;
    medFiredMem = map;
    writeStore(MED_FIRED_KEY, map);
  }

  function formatMedMessage(template, medName) {
    const tpl = typeof template === 'string' && template.trim()
      ? template.trim()
      : DEFAULT_MED_REM.messageTemplate;
    return tpl.replace(/\{med\}/gi, medName || 'your medicine');
  }

  function checkMedReminderTick() {
    const cfg = getMedReminderConfig();
    if (!cfg.enabled) return;
    const meds = getMedsList();
    if (!meds.length) return;

    const now = new Date();
    const today = localDateStr(now);
    const curHHMM = nowHHMM(now);
    const fired = getMedFiredMap(today);

    meds.forEach(function (m, idx) {
      if (!m || !Array.isArray(m.times) || !m.times.length) return;
      const medId = String(m.id ?? m.name ?? idx);
      const medName = String(m.name || 'Medicine');
      m.times.forEach(function (t) {
        if (!t || typeof t.time !== 'string') return;
        const parsed = parseHHMM(t.time);
        if (parsed === null) return;
        const normalized = String(Math.floor(parsed / 60)).padStart(2, '0') + ':' + String(parsed % 60).padStart(2, '0');
        if (normalized !== curHHMM) return;

        const fireKey = today + '|' + medId + '|' + normalized;
        if (fired[fireKey]) return;

        fired[fireKey] = true;
        markMedFired(today, fireKey);
        const msg = formatMedMessage(cfg.messageTemplate, medName);
        fireReminderNotification('BloomCare Medicine Reminder', msg, 'bc-med-rem-' + medId);
      });
    });
  }

  function startMedScheduler() {
    if (medTimerId !== null) {
      clearInterval(medTimerId);
    }
    medTimerId = setInterval(checkMedReminderTick, 30000);
  }

  /* ── 1. Water Reminder Settings ── */
  function renderWaterReminderSettings(containerId) {
    startWaterScheduler();
    const el = document.getElementById(containerId);
    if (!el) return;

    const cfg = getWaterReminderConfig();

    const presetButtons = WATER_PRESETS.map(function (min) {
      const active = cfg.intervalMin === min;
      return (
        '<button type="button" data-bc-wpreset="' + min + '" ' +
          'style="padding:6px 11px;border-radius:50px;font-size:11.5px;font-weight:700;cursor:pointer;border:1.5px solid ' +
          (active ? '#3DADA8' : 'rgba(154,123,158,.3)') + ';background:' +
          (active ? '#E6FAF5' : 'rgba(255,255,255,.85)') + ';color:' +
          (active ? '#1F6B5E' : '#3D2040') + ';">' +
          min + 'm' +
        '</button>'
      );
    }).join('');

    el.innerHTML =
      '<div class="card">' +
        '<div class="ct" style="justify-content:space-between;flex-wrap:wrap;gap:6px;">' +
          '<span>\uD83D\uDD14 Custom Water Reminders</span>' +
          permBadgeHtml() +
        '</div>' +
        '<p class="hint">Set gentle hydration alerts during your active hours.</p>' +
        '<label style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;margin-bottom:10px;border-radius:12px;border:1.5px solid ' +
          (cfg.enabled ? '#6ECDB5' : 'rgba(200,150,190,.28)') + ';background:' +
          (cfg.enabled ? '#E6FAF5' : 'rgba(255,255,255,.78)') + ';cursor:pointer;text-transform:none;letter-spacing:0;">' +
          '<span style="font-size:13px;font-weight:700;color:#3D2040;">Enable Drinking Water Reminders</span>' +
          '<input type="checkbox" data-bc-wrem="enabled" ' + (cfg.enabled ? 'checked' : '') +
            ' style="width:18px;height:18px;margin:0;accent-color:#3DADA8;cursor:pointer;" />' +
        '</label>' +
        '<div style="margin-bottom:10px;">' +
          '<label style="display:block;margin-bottom:6px;">Reminder Interval (minutes)</label>' +
          '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;">' + presetButtons + '</div>' +
          '<input type="number" min="1" max="720" step="1" data-bc-wrem="intervalMin" value="' + escapeHtml(cfg.intervalMin) + '" ' +
            'placeholder="Custom minutes" style="width:100%;" />' +
        '</div>' +
        '<div class="row" style="margin-bottom:10px;">' +
          '<div>' +
            '<label>Start Time</label>' +
            '<input type="time" data-bc-wrem="startTime" value="' + escapeHtml(cfg.startTime) + '" />' +
          '</div>' +
          '<div>' +
            '<label>End Time</label>' +
            '<input type="time" data-bc-wrem="endTime" value="' + escapeHtml(cfg.endTime) + '" />' +
          '</div>' +
        '</div>' +
        '<div style="margin-bottom:12px;">' +
          '<label>Custom Notification Message</label>' +
          '<input type="text" maxlength="160" data-bc-wrem="message" value="' + escapeHtml(cfg.message) + '" ' +
            'placeholder="' + escapeHtml(DEFAULT_WATER_REM.message) + '" />' +
        '</div>' +
        '<div style="display:flex;flex-wrap:wrap;gap:8px;">' +
          '<button type="button" data-bc-waction="save" ' +
            'style="flex:1;min-width:130px;padding:10px 14px;border:none;border-radius:12px;background:linear-gradient(135deg,#3DADA8,#2A8F8B);color:#fff;font-weight:700;font-size:13px;cursor:pointer;">' +
            'Save Reminder' +
          '</button>' +
          '<button type="button" data-bc-waction="test" ' +
            'style="flex:1;min-width:130px;padding:10px 14px;border:1.5px solid #3DADA8;border-radius:12px;background:#fff;color:#1F6B5E;font-weight:700;font-size:13px;cursor:pointer;">' +
            'Test Notification' +
          '</button>' +
        '</div>' +
      '</div>';

    const intervalInput = el.querySelector('[data-bc-wrem="intervalMin"]');
    el.querySelectorAll('[data-bc-wpreset]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const val = clampInt(btn.getAttribute('data-bc-wpreset'), 1, 720, 60);
        if (intervalInput) intervalInput.value = String(val);
        el.querySelectorAll('[data-bc-wpreset]').forEach(function (b) {
          const isMatch = b === btn;
          b.style.borderColor = isMatch ? '#3DADA8' : 'rgba(154,123,158,.3)';
          b.style.background = isMatch ? '#E6FAF5' : 'rgba(255,255,255,.85)';
          b.style.color = isMatch ? '#1F6B5E' : '#3D2040';
        });
      });
    });

    const saveBtn = el.querySelector('[data-bc-waction="save"]');
    if (saveBtn) {
      saveBtn.addEventListener('click', function () {
        const enabledEl = el.querySelector('[data-bc-wrem="enabled"]');
        const startEl = el.querySelector('[data-bc-wrem="startTime"]');
        const endEl = el.querySelector('[data-bc-wrem="endTime"]');
        const msgEl = el.querySelector('[data-bc-wrem="message"]');

        const next = {
          enabled: Boolean(enabledEl && enabledEl.checked),
          intervalMin: clampInt(intervalInput ? intervalInput.value : 60, 1, 720, 60),
          startTime: startEl && parseHHMM(startEl.value) !== null ? startEl.value : DEFAULT_WATER_REM.startTime,
          endTime: endEl && parseHHMM(endEl.value) !== null ? endEl.value : DEFAULT_WATER_REM.endTime,
          message: msgEl && msgEl.value.trim() ? msgEl.value.trim() : DEFAULT_WATER_REM.message
        };

        writeStore(WATER_REM_KEY, next);
        setWaterLastFired(Date.now());
        startWaterScheduler();

        if (next.enabled) {
          ensureNotificationPermission().then(function () {
            if (typeof global.notify === 'function') {
              global.notify('\uD83D\uDCA7 Water reminder saved (every ' + next.intervalMin + 'm)');
            }
            renderWaterReminderSettings(containerId);
          });
        } else {
          if (typeof global.notify === 'function') {
            global.notify('Water reminders turned off');
          }
          renderWaterReminderSettings(containerId);
        }
      });
    }

    const testBtn = el.querySelector('[data-bc-waction="test"]');
    if (testBtn) {
      testBtn.addEventListener('click', function () {
        const msgEl = el.querySelector('[data-bc-wrem="message"]');
        const msg = msgEl && msgEl.value.trim() ? msgEl.value.trim() : DEFAULT_WATER_REM.message;
        ensureNotificationPermission().then(function () {
          fireReminderNotification('BloomCare Water Reminder', msg, 'bc-water-rem-test');
          renderWaterReminderSettings(containerId);
        });
      });
    }
  }

  /* ── 2. Medicine Reminder Settings ── */
  function renderMedReminderSettings(containerId, meds) {
    const list = getMedsList(meds);
    startMedScheduler();
    const el = document.getElementById(containerId);
    if (!el) return;

    const cfg = getMedReminderConfig();
    const sampleName = list.length && list[0] && list[0].name ? String(list[0].name) : 'Prenatal Vitamin';
    const previewMsg = formatMedMessage(cfg.messageTemplate, sampleName);

    el.innerHTML =
      '<div class="card">' +
        '<div class="ct" style="justify-content:space-between;flex-wrap:wrap;gap:6px;">' +
          '<span>\uD83D\uDD14 Medicine Reminder Alerts</span>' +
          permBadgeHtml() +
        '</div>' +
        '<p class="hint">Sends a gentle alert once per scheduled medicine time (HH:MM).</p>' +
        '<label style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;margin-bottom:10px;border-radius:12px;border:1.5px solid ' +
          (cfg.enabled ? '#E8608A' : 'rgba(200,150,190,.28)') + ';background:' +
          (cfg.enabled ? '#FFF0F4' : 'rgba(255,255,255,.78)') + ';cursor:pointer;text-transform:none;letter-spacing:0;">' +
          '<span style="font-size:13px;font-weight:700;color:#3D2040;">Enable Medicine Notifications</span>' +
          '<input type="checkbox" data-bc-mrem="enabled" ' + (cfg.enabled ? 'checked' : '') +
            ' style="width:18px;height:18px;margin:0;accent-color:#E8608A;cursor:pointer;" />' +
        '</label>' +
        '<div style="margin-bottom:8px;">' +
          '<label>Notification Message Template <span style="font-weight:400;text-transform:none;">(use <code>{med}</code>)</span></label>' +
          '<input type="text" maxlength="160" data-bc-mrem="messageTemplate" value="' + escapeHtml(cfg.messageTemplate) + '" ' +
            'placeholder="' + escapeHtml(DEFAULT_MED_REM.messageTemplate) + '" />' +
        '</div>' +
        '<div data-bc-mrem-preview style="font-size:11.5px;color:#7B3B6E;background:rgba(253,232,239,.6);border:1px dashed rgba(232,96,138,.45);border-radius:10px;padding:7px 10px;margin-bottom:12px;">' +
          'Preview: <strong>' + escapeHtml(previewMsg) + '</strong>' +
        '</div>' +
        '<div style="display:flex;flex-wrap:wrap;gap:8px;">' +
          '<button type="button" data-bc-maction="save" ' +
            'style="flex:1;min-width:130px;padding:10px 14px;border:none;border-radius:12px;background:linear-gradient(135deg,#E8608A,#C84872);color:#fff;font-weight:700;font-size:13px;cursor:pointer;">' +
            'Save Settings' +
          '</button>' +
          '<button type="button" data-bc-maction="test" ' +
            'style="flex:1;min-width:130px;padding:10px 14px;border:1.5px solid #E8608A;border-radius:12px;background:#fff;color:#9B2C4D;font-weight:700;font-size:13px;cursor:pointer;">' +
            'Test Notification' +
          '</button>' +
        '</div>' +
      '</div>';

    const tplInput = el.querySelector('[data-bc-mrem="messageTemplate"]');
    const previewEl = el.querySelector('[data-bc-mrem-preview]');
    if (tplInput && previewEl) {
      tplInput.addEventListener('input', function () {
        previewEl.innerHTML = 'Preview: <strong>' + escapeHtml(formatMedMessage(tplInput.value, sampleName)) + '</strong>';
      });
    }

    const saveBtn = el.querySelector('[data-bc-maction="save"]');
    if (saveBtn) {
      saveBtn.addEventListener('click', function () {
        const enabledEl = el.querySelector('[data-bc-mrem="enabled"]');
        const next = {
          enabled: Boolean(enabledEl && enabledEl.checked),
          messageTemplate: tplInput && tplInput.value.trim()
            ? tplInput.value.trim()
            : DEFAULT_MED_REM.messageTemplate
        };
        writeStore(MED_REM_KEY, next);
        startMedScheduler();
        if (next.enabled) {
          ensureNotificationPermission().then(function () {
            if (typeof global.notify === 'function') {
              global.notify('\uD83D\uDC8A Medicine reminder settings saved');
            }
            renderMedReminderSettings(containerId, list);
          });
        } else {
          if (typeof global.notify === 'function') {
            global.notify('Medicine reminders turned off');
          }
          renderMedReminderSettings(containerId, list);
        }
      });
    }

    const testBtn = el.querySelector('[data-bc-maction="test"]');
    if (testBtn) {
      testBtn.addEventListener('click', function () {
        const tpl = tplInput && tplInput.value.trim() ? tplInput.value.trim() : DEFAULT_MED_REM.messageTemplate;
        const msg = formatMedMessage(tpl, sampleName);
        ensureNotificationPermission().then(function () {
          fireReminderNotification('BloomCare Medicine Reminder', msg, 'bc-med-rem-test');
          renderMedReminderSettings(containerId, list);
        });
      });
    }
  }

  /* ── 3. Water 2-Day Record (Today & Yesterday ONLY) ── */
  function renderWaterTwoDayLog(containerId, todayMl, todayGoal) {
    const today = localDateStr();
    const yesterday = localDateStr(addDays(new Date(), -1));

    const raw = readStore(WATER_HIST_KEY, {});
    const pruned = {};
    if (raw && typeof raw === 'object') {
      [yesterday, today].forEach(function (d) {
        if (raw[d] && typeof raw[d] === 'object') {
          const ml = Math.max(0, Number(raw[d].ml) || 0);
          const goal = Math.max(100, Number(raw[d].goal) || 2500);
          pruned[d] = { ml: ml, goal: goal };
        }
      });
    }

    const hasTodayArgs = todayMl !== undefined && todayMl !== null && Number.isFinite(Number(todayMl));
    if (hasTodayArgs) {
      const existingGoal = pruned[today] ? pruned[today].goal : 2500;
      const g = Number.isFinite(Number(todayGoal)) && Number(todayGoal) > 0 ? Number(todayGoal) : existingGoal;
      pruned[today] = { ml: Math.max(0, Number(todayMl)), goal: Math.max(100, g) };
    }

    writeStore(WATER_HIST_KEY, pruned);

    const el = document.getElementById(containerId);
    if (!el) return;

    function buildDayRow(label, dateStr, entry) {
      const hasData = Boolean(entry);
      const ml = hasData ? Math.round(entry.ml) : 0;
      const goal = hasData ? Math.round(entry.goal) : (Number(todayGoal) > 0 ? Math.round(Number(todayGoal)) : 2500);
      const pct = goal > 0 ? Math.round((ml / goal) * 100) : 0;
      const barPct = Math.min(100, Math.max(0, pct));

      let badgeBg = '#F3EEF5';
      let badgeColor = '#6E5673';
      let badgeBorder = 'rgba(154,123,158,.3)';
      let badgeText = 'No log';
      let barColor = '#BFAEC4';

      if (hasData) {
        if (pct >= 100) {
          badgeBg = '#E6FAF5';
          badgeColor = '#1F6B5E';
          badgeBorder = '#6ECDB5';
          badgeText = 'Goal Met \uD83C\uDF89';
          barColor = '#3DADA8';
        } else if (pct >= 60) {
          badgeBg = '#EEF4FF';
          badgeColor = '#1A4A70';
          badgeBorder = '#64B5D9';
          badgeText = 'On Track';
          barColor = '#5B9BD5';
        } else {
          badgeBg = '#FFF4E0';
          badgeColor = '#7A4E00';
          badgeBorder = '#F0C26E';
          badgeText = 'Keep Sipping';
          barColor = '#E8A838';
        }
      }

      return (
        '<div style="background:rgba(255,255,255,.82);border:1px solid var(--border,rgba(200,150,190,.28));border-radius:12px;padding:10px 12px;margin-bottom:8px;">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">' +
            '<div>' +
              '<strong style="font-size:13px;color:var(--plum,#3D2040);">' + escapeHtml(label) + '</strong>' +
              '<span style="font-size:11px;color:var(--muted,#9A7B9E);margin-left:6px;">' + escapeHtml(formatDisplayDate(dateStr)) + '</span>' +
            '</div>' +
            '<span style="display:inline-block;padding:2px 9px;border-radius:50px;font-size:10.5px;font-weight:700;background:' + badgeBg + ';color:' + badgeColor + ';border:1px solid ' + badgeBorder + ';">' +
              escapeHtml(badgeText) +
            '</span>' +
          '</div>' +
          '<div style="height:8px;border-radius:50px;background:rgba(154,123,158,.15);overflow:hidden;margin-bottom:6px;">' +
            '<div style="height:100%;width:' + barPct + '%;border-radius:50px;background:' + barColor + ';transition:width .3s ease;"></div>' +
          '</div>' +
          '<div style="display:flex;justify-content:space-between;font-size:11.5px;color:var(--muted,#9A7B9E);">' +
            '<span><strong style="color:#3D2040;">' + ml + ' ml</strong> / ' + goal + ' ml</span>' +
            '<span><strong>' + pct + '%</strong></span>' +
          '</div>' +
        '</div>'
      );
    }

    el.innerHTML =
      '<div class="card">' +
        '<div class="ct" style="justify-content:space-between;">' +
          '<span>\uD83D\uDCA7 2-Day Water Record</span>' +
          '<span style="font-size:10.5px;font-weight:700;color:#1F6B5E;background:#E6FAF5;padding:2px 9px;border-radius:50px;">Last 2 days only</span>' +
        '</div>' +
        buildDayRow('Today', today, pruned[today]) +
        buildDayRow('Yesterday', yesterday, pruned[yesterday]) +
      '</div>';
  }

  /* ── 4. Medicine 6-Month History (180-day retention) ── */
  function renderMedSixMonthHistory(containerId, meds) {
    const todayDate = new Date();
    const cutoffStr = localDateStr(addDays(todayDate, -180));

    const rawTaken = readStore(MED_TAKEN_KEY, {});
    const prunedTaken = {};
    let didPrune = false;

    if (rawTaken && typeof rawTaken === 'object') {
      Object.keys(rawTaken).forEach(function (dateStr) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr) && dateStr >= cutoffStr) {
          if (rawTaken[dateStr] && typeof rawTaken[dateStr] === 'object') {
            prunedTaken[dateStr] = rawTaken[dateStr];
          }
        } else {
          didPrune = true;
        }
      });
    }
    if (didPrune) {
      writeStore(MED_TAKEN_KEY, prunedTaken);
    }

    const el = document.getElementById(containerId);
    if (!el) return;

    const list = getMedsList(meds);
    const medNameMap = {};
    list.forEach(function (m, idx) {
      if (!m) return;
      const key = String(m.id ?? m.name ?? idx);
      medNameMap[key] = String(m.name || key);
    });

    // Build last 6 calendar months buckets
    const monthBuckets = [];
    const monthIndex = {};
    for (let i = 5; i >= 0; i--) {
      const d = new Date(todayDate.getFullYear(), todayDate.getMonth() - i, 1);
      const ym = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
      const bucket = {
        ym: ym,
        label: MONTH_NAMES[d.getMonth()],
        count: 0
      };
      monthIndex[ym] = bucket;
      monthBuckets.push(bucket);
    }

    let totalDoses = 0;
    const recentEntries = [];

    Object.keys(prunedTaken)
      .sort(function (a, b) { return a < b ? 1 : -1; })
      .forEach(function (dateStr) {
        const dayMap = prunedTaken[dateStr];
        if (!dayMap || typeof dayMap !== 'object') return;
        const takenNames = [];
        Object.keys(dayMap).forEach(function (k) {
          if (dayMap[k]) {
            totalDoses += 1;
            const ym = dateStr.slice(0, 7);
            if (monthIndex[ym]) monthIndex[ym].count += 1;
            takenNames.push(medNameMap[k] || k);
          }
        });
        if (takenNames.length) {
          recentEntries.push({ date: dateStr, names: takenNames });
        }
      });

    const maxMonthCount = monthBuckets.reduce(function (mx, b) {
      return Math.max(mx, b.count);
    }, 1);

    const barsHtml = monthBuckets.map(function (b) {
      const hPct = b.count > 0 ? Math.max(12, Math.round((b.count / maxMonthCount) * 100)) : 4;
      return (
        '<div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:4px;min-width:0;">' +
          '<span style="font-size:10.5px;font-weight:700;color:#7B3B6E;">' + b.count + '</span>' +
          '<div style="width:100%;max-width:34px;height:64px;display:flex;align-items:flex-end;justify-content:center;background:rgba(200,150,190,.12);border-radius:8px;overflow:hidden;">' +
            '<div style="width:100%;height:' + hPct + '%;background:' + (b.count > 0 ? 'linear-gradient(180deg,#E8608A,#9B59B6)' : 'rgba(154,123,158,.25)') + ';border-radius:6px 6px 0 0;"></div>' +
          '</div>' +
          '<span style="font-size:10.5px;color:var(--muted,#9A7B9E);">' + escapeHtml(b.label) + '</span>' +
        '</div>'
      );
    }).join('');

    const recentHtml = recentEntries.length
      ? recentEntries.slice(0, 14).map(function (entry) {
          const pills = entry.names.map(function (name) {
            return '<span style="display:inline-block;background:#E6FAF5;color:#1F6B5E;border:1px solid #6ECDB5;padding:2px 8px;border-radius:50px;font-size:10.5px;font-weight:600;">\u2705 ' + escapeHtml(name) + '</span>';
          }).join(' ');
          return (
            '<div style="background:rgba(255,255,255,.8);border:1px solid var(--border,rgba(200,150,190,.25));border-radius:11px;padding:8px 10px;margin-bottom:6px;">' +
              '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">' +
                '<strong style="font-size:12px;color:#3D2040;">' + escapeHtml(formatDisplayDate(entry.date)) + '</strong>' +
                '<span style="font-size:10.5px;color:#7B3B6E;font-weight:700;">' + entry.names.length + (entry.names.length === 1 ? ' dose' : ' doses') + '</span>' +
              '</div>' +
              '<div style="display:flex;flex-wrap:wrap;gap:4px;">' + pills + '</div>' +
            '</div>'
          );
        }).join('')
      : '<p class="hint" style="margin:6px 0 0;">No doses logged in the last 6 months yet. Check off your daily medicines above to build your record.</p>';

    el.innerHTML =
      '<div class="card">' +
        '<div class="ct" style="justify-content:space-between;flex-wrap:wrap;gap:6px;">' +
          '<span>\uD83D\uDC8A 6-Month Medicine Record</span>' +
          '<span style="font-size:10.5px;font-weight:700;color:#7B3B6E;background:#FDE8EF;padding:2px 9px;border-radius:50px;">' +
            totalDoses + (totalDoses === 1 ? ' dose' : ' doses') + ' taken' +
          '</span>' +
        '</div>' +
        '<p class="hint">Auto-keeps your last 6 months (180 days) of taken doses across <strong>' + recentEntries.length + '</strong> logged days.</p>' +
        '<div style="display:flex;gap:8px;align-items:flex-end;padding:10px 8px;margin-bottom:12px;border-radius:12px;background:rgba(255,255,255,.78);border:1px solid var(--border,rgba(200,150,190,.25));">' +
          barsHtml +
        '</div>' +
        '<div style="font-size:11.5px;font-weight:700;color:#3D2040;margin-bottom:6px;">Recent History</div>' +
        recentHtml +
      '</div>';
  }

  global.BloomCareReminders = {
    escapeHtml: escapeHtml,
    localDateStr: localDateStr,
    renderWaterReminderSettings: renderWaterReminderSettings,
    renderMedReminderSettings: renderMedReminderSettings,
    renderWaterTwoDayLog: renderWaterTwoDayLog,
    renderMedSixMonthHistory: renderMedSixMonthHistory
  };
})(window);
