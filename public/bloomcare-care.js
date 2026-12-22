(function (global) {
  'use strict';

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
    return `${y}-${m}-${day}`;
  }

  function readStore(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed !== null && parsed !== undefined ? parsed : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function writeStore(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
      return true;
    } catch (e) {
      return false;
    }
  }

  function fmtDuration(sec) {
    const s = Math.max(0, Math.floor(sec));
    const mm = String(Math.floor(s / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  }

  function badgeStyle(status) {
    if (status === 'Normal') {
      return 'background:#E6FAF5;color:#1F6B5E;border:1px solid #6ECDB5;';
    }
    if (status === 'Low') {
      return 'background:#EEF4FF;color:#1A4A70;border:1px solid #64B5D9;';
    }
    return 'background:#FFE8EC;color:#7B3B6E;border:1px solid #E8608A;';
  }

  function makeBadge(label, status) {
    return `<span style="display:inline-block;padding:2px 8px;border-radius:50px;font-size:10.5px;font-weight:700;${badgeStyle(status)}">${escapeHtml(label)}: ${escapeHtml(status)}</span>`;
  }

  /* ── 1. Daily Symptom & Mood Log ── */
  function renderSymptomTracker(containerId) {
    const el = document.getElementById(containerId);
    if (!el) return;

    const today = localDateStr();
    const store = readStore('bc_symptoms', {});
    const current = store[today] || {
      cramps: 'None',
      mood: 'Calm',
      sleep: '7',
      fatigue: 'None',
      spotting: 'No',
      note: ''
    };

    const dates = Object.keys(store)
      .sort((a, b) => (a < b ? 1 : -1))
      .slice(0, 7);

    const historyHtml = dates.length
      ? dates
          .map((d) => {
            const item = store[d] || {};
            const isToday = d === today;
            return `
              <div style="background:rgba(255,255,255,.78);border:1px solid var(--border);border-radius:12px;padding:9px 11px;margin-bottom:6px;font-size:12px;">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                  <strong style="color:var(--plum);">${escapeHtml(d)}${isToday ? ' (Today)' : ''}</strong>
                  <span style="font-size:11px;color:var(--muted);">😴 ${escapeHtml(item.sleep ?? '-')}h</span>
                </div>
                <div style="display:flex;flex-wrap:wrap;gap:5px;font-size:11px;">
                  <span style="background:#FDE8EF;color:#7B3B6E;padding:2px 7px;border-radius:50px;">Cramps: ${escapeHtml(item.cramps || 'None')}</span>
                  <span style="background:#EEF4FF;color:#1A4A70;padding:2px 7px;border-radius:50px;">Mood: ${escapeHtml(item.mood || 'Calm')}</span>
                  <span style="background:#FFF4E0;color:#7A4E00;padding:2px 7px;border-radius:50px;">Fatigue: ${escapeHtml(item.fatigue || 'None')}</span>
                  <span style="background:#F3E8FF;color:#5B21B6;padding:2px 7px;border-radius:50px;">Spotting: ${escapeHtml(item.spotting || 'No')}</span>
                </div>
                ${item.note ? `<div style="margin-top:5px;color:var(--muted);font-size:11.5px;">📝 ${escapeHtml(item.note)}</div>` : ''}
              </div>
            `;
          })
          .join('')
      : '<div class="hint" style="margin-bottom:0;">No symptom logs yet. Log today’s symptoms above to start your 7-day history.</div>';

    el.innerHTML = `
      <div class="card">
        <div class="ct">🩷 Daily Symptom &amp; Mood Log</div>
        <p class="hint">Track cramps, mood, sleep, fatigue, and spotting for <strong>${escapeHtml(today)}</strong>.</p>
        <div class="row">
          <div>
            <label>Cramps</label>
            <select data-bc-sym="cramps">
              ${['None', 'Mild', 'Severe']
                .map((v) => `<option value="${v}" ${current.cramps === v ? 'selected' : ''}>${v}</option>`)
                .join('')}
            </select>
          </div>
          <div>
            <label>Mood</label>
            <select data-bc-sym="mood">
              ${['Happy', 'Calm', 'Anxious', 'Low']
                .map((v) => `<option value="${v}" ${current.mood === v ? 'selected' : ''}>${v}</option>`)
                .join('')}
            </select>
          </div>
        </div>
        <div class="row">
          <div>
            <label>Sleep (hrs)</label>
            <input type="number" min="0" max="24" step="0.5" data-bc-sym="sleep" value="${escapeHtml(current.sleep ?? '7')}">
          </div>
          <div>
            <label>Fatigue</label>
            <select data-bc-sym="fatigue">
              ${['None', 'Mild', 'Moderate', 'Severe']
                .map((v) => `<option value="${v}" ${current.fatigue === v ? 'selected' : ''}>${v}</option>`)
                .join('')}
            </select>
          </div>
          <div>
            <label>Spotting</label>
            <select data-bc-sym="spotting">
              ${['No', 'Light', 'Moderate']
                .map((v) => `<option value="${v}" ${current.spotting === v ? 'selected' : ''}>${v}</option>`)
                .join('')}
            </select>
          </div>
        </div>
        <label>Notes (optional)</label>
        <input type="text" maxlength="140" placeholder="e.g., headache, bloating, lower back ache" data-bc-sym="note" value="${escapeHtml(current.note || '')}">
        <button type="button" class="btn" data-bc-sym-save>Save Today’s Log</button>
        <div data-bc-sym-msg style="margin-top:8px;font-size:12px;color:#1F6B5E;font-weight:600;"></div>
        <div style="margin-top:14px;">
          <label style="margin-bottom:6px;">Last 7 Days History</label>
          ${historyHtml}
        </div>
      </div>
    `;

    const saveBtn = el.querySelector('[data-bc-sym-save]');
    if (saveBtn) {
      saveBtn.addEventListener('click', () => {
        const nextStore = readStore('bc_symptoms', {});
        const sleepRaw = parseFloat(el.querySelector('[data-bc-sym="sleep"]')?.value || '0');
        const sleepVal = Number.isFinite(sleepRaw) ? Math.min(24, Math.max(0, sleepRaw)) : 0;
        nextStore[today] = {
          cramps: el.querySelector('[data-bc-sym="cramps"]')?.value || 'None',
          mood: el.querySelector('[data-bc-sym="mood"]')?.value || 'Calm',
          sleep: String(sleepVal),
          fatigue: el.querySelector('[data-bc-sym="fatigue"]')?.value || 'None',
          spotting: el.querySelector('[data-bc-sym="spotting"]')?.value || 'No',
          note: (el.querySelector('[data-bc-sym="note"]')?.value || '').trim()
        };
        writeStore('bc_symptoms', nextStore);
        renderSymptomTracker(containerId);
        const msgEl = document.getElementById(containerId)?.querySelector('[data-bc-sym-msg]');
        if (msgEl) msgEl.textContent = 'Saved for ' + today + '!';
      });
    }
  }

  /* ── 2. 2-Minute Animated 4-4-4 Box-Breathing Timer + Stretch Tips ── */
  const breathTimers = {};

  function renderBreathingTimer(containerId) {
    const el = document.getElementById(containerId);
    if (!el) return;

    if (breathTimers[containerId]) {
      clearInterval(breathTimers[containerId]);
      delete breathTimers[containerId];
    }

    const TOTAL_SEC = 120;
    let remaining = TOTAL_SEC;
    let running = false;

    const phases = [
      { name: 'Inhale Slowly', scale: '1.22', color: 'linear-gradient(135deg,#6ECDB5,#3DADA8)' },
      { name: 'Hold Gently', scale: '1.22', color: 'linear-gradient(135deg,#64B5D9,#3A8FBF)' },
      { name: 'Exhale & Relax', scale: '0.92', color: 'linear-gradient(135deg,#E8608A,#C2638F)' }
    ];

    el.innerHTML = `
      <div class="card">
        <div class="ct">🌬️ 2-Min 4-4-4 Box Breathing &amp; Cramp Relief</div>
        <p class="hint">4s Inhale · 4s Hold · 4s Exhale to calm pelvic tension and ease cramps.</p>
        <div style="display:flex;flex-direction:column;align-items:center;padding:10px 0 14px;">
          <div data-bc-breath-circle style="width:128px;height:128px;border-radius:50%;background:linear-gradient(135deg,#E8608A,#C2638F);display:flex;flex-direction:column;align-items:center;justify-content:center;color:#fff;box-shadow:0 10px 28px rgba(232,96,138,.28);transition:transform 3.8s ease-in-out,background 0.8s ease;transform:scale(0.95);text-align:center;padding:10px;">
            <div data-bc-breath-phase style="font-size:13px;font-weight:700;">Ready</div>
            <div data-bc-breath-sec style="font-size:24px;font-weight:700;margin-top:2px;">4s</div>
          </div>
          <div data-bc-breath-rem style="margin-top:14px;font-size:13px;font-weight:700;color:var(--plum);">Time Left: 02:00</div>
          <div style="display:flex;gap:8px;margin-top:10px;">
            <button type="button" class="btn sm mint" data-bc-breath-start>▶ Start</button>
            <button type="button" class="btn sm sec" data-bc-breath-reset>↺ Reset</button>
          </div>
        </div>
        <div style="border-top:1px solid var(--border);padding-top:10px;">
          <label style="margin-bottom:6px;">3 Gentle Period Pain Relief Stretches</label>
          <div class="rb safe" style="margin-top:6px;">
            <b>1. Child’s Pose (Balasana) — 60s</b>
            Kneel, sit back on your heels, and fold forward with arms extended. Relaxes lower back and pelvic floor.
          </div>
          <div class="rb info" style="margin-top:6px;">
            <b>2. Supine Bound Angle (Supta Baddha Konasana) — 90s</b>
            Lie on your back, bring soles of feet together, and let knees fall open. Gently eases uterine cramps.
          </div>
          <div class="rb warn" style="margin-top:6px;">
            <b>3. Cat-Cow Stretch (Marjaryasana-Bitilasana) — 8 breaths</b>
            On hands and knees, arch and round your spine slowly with each breath to release abdominal tension.
          </div>
        </div>
      </div>
    `;

    const circleEl = el.querySelector('[data-bc-breath-circle]');
    const phaseEl = el.querySelector('[data-bc-breath-phase]');
    const secEl = el.querySelector('[data-bc-breath-sec]');
    const remEl = el.querySelector('[data-bc-breath-rem]');
    const startBtn = el.querySelector('[data-bc-breath-start]');
    const resetBtn = el.querySelector('[data-bc-breath-reset]');

    function updateDisplay() {
      const elapsed = TOTAL_SEC - remaining;
      if (!running && remaining === TOTAL_SEC) {
        if (phaseEl) phaseEl.textContent = 'Ready';
        if (secEl) secEl.textContent = '4s';
        if (circleEl) {
          circleEl.style.transform = 'scale(0.95)';
          circleEl.style.background = 'linear-gradient(135deg,#E8608A,#C2638F)';
        }
      } else if (remaining <= 0) {
        if (phaseEl) phaseEl.textContent = 'Complete ✨';
        if (secEl) secEl.textContent = '0s';
        if (circleEl) {
          circleEl.style.transform = 'scale(1)';
          circleEl.style.background = 'linear-gradient(135deg,#6ECDB5,#3DADA8)';
        }
      } else {
        const cyclePos = elapsed % 12;
        const phaseIdx = Math.floor(cyclePos / 4);
        const phase = phases[phaseIdx];
        const phaseSecLeft = 4 - (cyclePos % 4);
        if (phaseEl) phaseEl.textContent = phase.name;
        if (secEl) secEl.textContent = `${phaseSecLeft}s`;
        if (circleEl) {
          circleEl.style.transform = `scale(${phase.scale})`;
          circleEl.style.background = phase.color;
        }
      }
      if (remEl) remEl.textContent = `Time Left: ${fmtDuration(remaining)}`;
    }

    if (startBtn) {
      startBtn.addEventListener('click', () => {
        if (running) {
          running = false;
          clearInterval(breathTimers[containerId]);
          delete breathTimers[containerId];
          startBtn.textContent = '▶ Resume';
          return;
        }
        if (remaining <= 0) remaining = TOTAL_SEC;
        running = true;
        startBtn.textContent = '⏸ Pause';
        updateDisplay();
        breathTimers[containerId] = setInterval(() => {
          remaining -= 1;
          if (remaining <= 0) {
            remaining = 0;
            running = false;
            clearInterval(breathTimers[containerId]);
            delete breathTimers[containerId];
            if (startBtn) startBtn.textContent = '▶ Start Again';
          }
          updateDisplay();
        }, 1000);
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        running = false;
        remaining = TOTAL_SEC;
        if (breathTimers[containerId]) {
          clearInterval(breathTimers[containerId]);
          delete breathTimers[containerId];
        }
        if (startBtn) startBtn.textContent = '▶ Start';
        updateDisplay();
      });
    }

    updateDisplay();
  }

  /* ── 3. Lab Report Tracker ── */
  function evalLabStatus(type, val, val2) {
    if (type === 'hb') {
      if (val < 12.0) return 'Low';
      if (val > 15.5) return 'High';
      return 'Normal';
    }
    if (type === 'tsh') {
      if (val < 0.4) return 'Low';
      if (val > 4.0) return 'High';
      return 'Normal';
    }
    if (type === 'sugar') {
      if (val < 70) return 'Low';
      if (val > 140) return 'High';
      return 'Normal';
    }
    if (type === 'bp') {
      if (val < 90 || val2 < 60) return 'Low';
      if (val > 120 || val2 > 80) return 'High';
      return 'Normal';
    }
    return 'Normal';
  }

  function renderLabTracker(containerId) {
    const el = document.getElementById(containerId);
    if (!el) return;

    const labs = readStore('bc_labs', []);
    const today = localDateStr();

    const listHtml = labs.length
      ? labs
          .slice(0, 10)
          .map((item, idx) => {
            const badges = [];
            if (Number.isFinite(item.hb)) {
              badges.push(makeBadge(`Hb ${item.hb} g/dL`, evalLabStatus('hb', item.hb)));
            }
            if (Number.isFinite(item.tsh)) {
              badges.push(makeBadge(`TSH ${item.tsh} mIU/L`, evalLabStatus('tsh', item.tsh)));
            }
            if (Number.isFinite(item.sugar)) {
              badges.push(makeBadge(`Sugar ${item.sugar} mg/dL`, evalLabStatus('sugar', item.sugar)));
            }
            if (Number.isFinite(item.sys) && Number.isFinite(item.dia)) {
              badges.push(makeBadge(`BP ${item.sys}/${item.dia}`, evalLabStatus('bp', item.sys, item.dia)));
            }
            return `
              <div style="background:rgba(255,255,255,.8);border:1px solid var(--border);border-radius:12px;padding:10px 12px;margin-bottom:7px;">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                  <strong style="font-size:12px;color:var(--plum);">📅 ${escapeHtml(item.date || today)}</strong>
                  <button type="button" class="btn xs sec" data-bc-lab-del="${idx}">Remove</button>
                </div>
                <div style="display:flex;flex-wrap:wrap;gap:5px;">
                  ${badges.join('')}
                </div>
              </div>
            `;
          })
          .join('')
      : '<div class="hint" style="margin-bottom:0;">No lab reports saved yet. Enter any available values above.</div>';

    el.innerHTML = `
      <div class="card">
        <div class="ct">🧪 Lab Report Tracker</div>
        <p class="hint">Safe reference ranges: Hb 12.0–15.5 g/dL · TSH 0.4–4.0 mIU/L · Sugar 70–140 mg/dL · BP 90–120 / 60–80 mmHg.</p>
        <div class="row">
          <div>
            <label>Date</label>
            <input type="date" data-bc-lab="date" value="${escapeHtml(today)}">
          </div>
          <div>
            <label>Hemoglobin (Hb g/dL)</label>
            <input type="number" step="0.1" min="2" max="25" placeholder="e.g. 12.5" data-bc-lab="hb">
          </div>
        </div>
        <div class="row">
          <div>
            <label>Thyroid (TSH mIU/L)</label>
            <input type="number" step="0.01" min="0" max="100" placeholder="e.g. 2.1" data-bc-lab="tsh">
          </div>
          <div>
            <label>Blood Sugar (mg/dL)</label>
            <input type="number" step="1" min="20" max="600" placeholder="e.g. 95" data-bc-lab="sugar">
          </div>
        </div>
        <div class="row">
          <div>
            <label>BP Systolic (mmHg)</label>
            <input type="number" step="1" min="50" max="260" placeholder="e.g. 118" data-bc-lab="sys">
          </div>
          <div>
            <label>BP Diastolic (mmHg)</label>
            <input type="number" step="1" min="30" max="160" placeholder="e.g. 76" data-bc-lab="dia">
          </div>
        </div>
        <button type="button" class="btn" data-bc-lab-save>Save Lab Report</button>
        <div data-bc-lab-msg style="margin-top:8px;font-size:12px;color:var(--rose);font-weight:600;"></div>
        <div style="margin-top:12px;">
          <label style="margin-bottom:6px;">Saved Lab Reports</label>
          ${listHtml}
        </div>
      </div>
    `;

    const saveBtn = el.querySelector('[data-bc-lab-save]');
    if (saveBtn) {
      saveBtn.addEventListener('click', () => {
        const date = el.querySelector('[data-bc-lab="date"]')?.value || today;
        const parseOpt = (sel) => {
          const raw = (el.querySelector(sel)?.value || '').trim();
          if (!raw) return null;
          const n = parseFloat(raw);
          return Number.isFinite(n) ? n : null;
        };
        const hb = parseOpt('[data-bc-lab="hb"]');
        const tsh = parseOpt('[data-bc-lab="tsh"]');
        const sugar = parseOpt('[data-bc-lab="sugar"]');
        const sys = parseOpt('[data-bc-lab="sys"]');
        const dia = parseOpt('[data-bc-lab="dia"]');

        if (hb === null && tsh === null && sugar === null && (sys === null || dia === null)) {
          const msgEl = el.querySelector('[data-bc-lab-msg]');
          if (msgEl) msgEl.textContent = 'Please enter at least one lab value (or both BP systolic & diastolic).';
          return;
        }

        const nextLabs = readStore('bc_labs', []);
        nextLabs.unshift({ date, hb, tsh, sugar, sys, dia });
        writeStore('bc_labs', nextLabs.slice(0, 30));
        renderLabTracker(containerId);
      });
    }

    el.querySelectorAll('[data-bc-lab-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.getAttribute('data-bc-lab-del') || '-1', 10);
        const nextLabs = readStore('bc_labs', []);
        if (idx >= 0 && idx < nextLabs.length) {
          nextLabs.splice(idx, 1);
          writeStore('bc_labs', nextLabs);
          renderLabTracker(containerId);
        }
      });
    });
  }

  /* ── 4. Maternity, Pregnancy & Postpartum Care ── */
  const PREG_SIZES = [
    '', 'Poppy seed', 'Sesame seed', 'Lentil', 'Blueberry', 'Kidney bean',
    'Grape', 'Kumquat', 'Fig', 'Lime', 'Pea pod',
    'Lemon', 'Peach', 'Apple', 'Avocado', 'Turnip',
    'Bell pepper', 'Mango', 'Banana', 'Carrot', 'Papaya',
    'Grapefruit', 'Corn on the cob', 'Rutabaga', 'Cauliflower', 'Eggplant',
    'Butternut squash', 'Cabbage', 'Coconut', 'Jicama', 'Pineapple',
    'Cantaloupe', 'Honeydew melon', 'Butternut gourd', 'Spaghetti squash', 'Leek',
    'Romaine lettuce', 'Swiss chard', 'Watermelon (mini)', 'Pumpkin (small)', 'Watermelon',
    'Jackfruit', 'Large watermelon'
  ];

  function getTrimesterTip(week) {
    if (week <= 13) {
      return {
        tri: '1st Trimester (Weeks 1–13)',
        tip: 'Prioritize folic acid (400–600 mcg), stay hydrated with small frequent sips if nauseous, and schedule your NT scan (11–13w).'
      };
    }
    if (week <= 27) {
      return {
        tri: '2nd Trimester (Weeks 14–27)',
        tip: 'Boost iron & calcium intake, sleep on your left side, and plan your Anomaly Scan (18–20w) and Glucose test (24–28w).'
      };
    }
    return {
      tri: '3rd Trimester (Weeks 28–42)',
      tip: 'Monitor baby movements daily (10 kicks within 2 hrs), keep Tdap/TT vaccination updated, and prepare your hospital bag.'
    };
  }

  const maternityTimers = {};

  function clearMaternityTimers(containerId) {
    const t = maternityTimers[containerId];
    if (!t) return;
    if (t.kick) clearInterval(t.kick);
    if (t.contraction) clearInterval(t.contraction);
    if (t.feed) clearInterval(t.feed);
    delete maternityTimers[containerId];
  }

  function renderMaternityCare(containerId, prof) {
    const el = document.getElementById(containerId);
    if (!el) return;

    clearMaternityTimers(containerId);

    const isPregnant = prof?.pregnant === 'yes';
    const isPostpartum = prof?.pregnant === 'postpartum';
    if (!isPregnant && !isPostpartum) {
      el.innerHTML = '';
      return;
    }

    maternityTimers[containerId] = {};

    let defaultWeek = 12;
    if (prof?.lmp) {
      const lmpDate = new Date(prof.lmp);
      if (!Number.isNaN(lmpDate.getTime())) {
        const diffDays = Math.floor((Date.now() - lmpDate.getTime()) / 86400000);
        const calcW = Math.floor(diffDays / 7) + 1;
        if (calcW >= 1 && calcW <= 42) defaultWeek = calcW;
      }
    }
    const savedWeek = readStore('bc_preg_week', defaultWeek);
    let selectedWeek = Math.min(42, Math.max(1, parseInt(savedWeek, 10) || defaultWeek));

    const checks = readStore('bc_maternity_checks', {
      nt: false,
      anomaly: false,
      tdap: false,
      glucose: false
    });

    const kickHistory = readStore('bc_kicks', []);
    const contractions = readStore('bc_contractions', []);
    const feeds = readStore('bc_feeds', []);

    const pregnancyHtml = isPregnant
      ? `
        <div class="card">
          <div class="ct">🤰 Pregnancy Week-by-Week Guide</div>
          <div class="row" style="align-items:center;">
            <div>
              <label>Current Week (1–42)</label>
              <select data-bc-preg-week>
                ${Array.from({ length: 42 }, (_, i) => i + 1)
                  .map((w) => `<option value="${w}" ${w === selectedWeek ? 'selected' : ''}>Week ${w}</option>`)
                  .join('')}
              </select>
            </div>
            <div style="background:#FDE8EF;border-radius:12px;padding:10px;text-align:center;">
              <div style="font-size:10.5px;color:var(--muted);font-weight:700;">BABY SIZE</div>
              <div data-bc-preg-size style="font-size:14px;font-weight:700;color:var(--plum);margin-top:2px;">${escapeHtml(PREG_SIZES[selectedWeek])}</div>
            </div>
          </div>
          <div class="rb info" data-bc-preg-tip>
            <b>${escapeHtml(getTrimesterTip(selectedWeek).tri)}</b>
            ${escapeHtml(getTrimesterTip(selectedWeek).tip)}
          </div>
        </div>

        <div class="card">
          <div class="ct">🩺 Checkup &amp; Scan Schedule</div>
          <p class="hint">Mark completed prenatal scans and vaccinations:</p>
          ${[
            { key: 'nt', title: 'NT Scan (Nuchal Translucency)', timing: 'Weeks 11–13' },
            { key: 'anomaly', title: 'Anomaly / Level-2 Scan', timing: 'Weeks 18–20' },
            { key: 'tdap', title: 'Tdap / TT Vaccine', timing: 'Weeks 27–36 (or per OB)' },
            { key: 'glucose', title: 'Glucose Tolerance Test (GTT)', timing: 'Weeks 24–28' }
          ]
            .map(
              (item) => `
                <label style="display:flex;align-items:center;gap:9px;text-transform:none;font-size:12.5px;color:var(--text);font-weight:500;background:rgba(255,255,255,.75);border:1px solid var(--border);border-radius:11px;padding:9px 11px;margin-bottom:7px;cursor:pointer;">
                  <input type="checkbox" data-bc-check="${item.key}" ${checks[item.key] ? 'checked' : ''} style="width:auto;margin:0;">
                  <span><strong>${escapeHtml(item.title)}</strong> <span style="color:var(--muted);font-size:11.5px;">(${escapeHtml(item.timing)})</span></span>
                </label>
              `
            )
            .join('')}
        </div>

        <div class="card">
          <div class="ct">👣 Baby Kick Counter &amp; ⏱️ Contraction Timer</div>
          <div style="background:#FFF8FB;border:1px solid var(--border);border-radius:14px;padding:12px;margin-bottom:12px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
              <strong style="color:var(--plum);font-size:13.5px;">Baby Kick Counter (Goal: 10)</strong>
              <span data-bc-kick-timer style="font-size:12px;font-weight:700;color:var(--mauve);">00:00</span>
            </div>
            <div style="display:flex;align-items:center;gap:10px;">
              <button type="button" class="btn mint" data-bc-kick-tap style="flex:1;">👣 Tap Kick (<span data-bc-kick-count>0</span>/10)</button>
              <button type="button" class="btn sm sec" data-bc-kick-reset>Reset</button>
            </div>
            <div data-bc-kick-status class="hint" style="margin-top:7px;margin-bottom:0;">
              ${kickHistory.length ? `Last 10-kick session: ${escapeHtml(kickHistory[0].duration)} on ${escapeHtml(kickHistory[0].date)}` : 'Tap on each distinct baby movement.'}
            </div>
          </div>

          <div style="background:#F8FAFF;border:1px solid var(--border);border-radius:14px;padding:12px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
              <strong style="color:var(--plum);font-size:13.5px;">Contraction Timer</strong>
              <span data-bc-con-timer style="font-size:12px;font-weight:700;color:var(--sky);">00:00</span>
            </div>
            <div style="display:flex;gap:8px;">
              <button type="button" class="btn sky" data-bc-con-toggle style="flex:1;">▶ Start Contraction</button>
              <button type="button" class="btn sm sec" data-bc-con-clear>Clear</button>
            </div>
            <div data-bc-con-list style="margin-top:8px;font-size:11.5px;color:var(--muted);">
              ${
                contractions.length
                  ? contractions
                      .slice(0, 4)
                      .map(
                        (c) =>
                          `<div style="padding:4px 0;border-bottom:1px dashed var(--border);">⏱️ Duration: <strong>${escapeHtml(c.duration)}</strong> · Interval: ${escapeHtml(c.interval)} (${escapeHtml(c.time)})</div>`
                      )
                      .join('')
                  : 'No contractions logged yet.'
              }
            </div>
          </div>
        </div>
      `
      : '';

    const feedHtml = isPostpartum
      ? `
      <div class="card">
        <div class="ct">🤱 Postpartum &amp; Breastfeeding Care</div>
        <div style="background:#FFF8FB;border:1px solid var(--border);border-radius:14px;padding:12px;margin-bottom:12px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <strong style="color:var(--plum);font-size:13.5px;">Left / Right Feed Timer</strong>
            <span data-bc-feed-timer style="font-size:13px;font-weight:700;color:var(--rose);">00:00</span>
          </div>
          <div class="row" style="margin-bottom:8px;">
            <button type="button" class="btn sm" data-bc-feed-side="Left">◀ Left Side</button>
            <button type="button" class="btn sm sky" data-bc-feed-side="Right">Right Side ▶</button>
          </div>
          <div style="display:flex;gap:8px;">
            <button type="button" class="btn sm mint" data-bc-feed-save style="flex:1;">Save Feed</button>
            <button type="button" class="btn sm sec" data-bc-feed-reset>Reset</button>
          </div>
          <div data-bc-feed-log style="margin-top:8px;font-size:11.5px;color:var(--muted);">
            ${
              feeds.length
                ? feeds
                    .slice(0, 4)
                    .map(
                      (f) =>
                        `<div style="padding:4px 0;border-bottom:1px dashed var(--border);">🍼 <strong>${escapeHtml(f.side)}</strong> side · ${escapeHtml(f.duration)} (${escapeHtml(f.time)})</div>`
                    )
                    .join('')
                : 'Select Left or Right side to start timing a feed.'
            }
          </div>
        </div>
        <div class="rb safe" style="margin-top:0;">
          <b>Postpartum Iron &amp; Calcium Recovery</b>
          • <strong>Iron:</strong> Spinach, dates, lentils, jaggery, and vitamin-C rich amla/lemon to rebuild blood stores.<br>
          • <strong>Calcium:</strong> Milk, curd, ragi, sesame seeds, and paneer (1,000–1,300 mg/day while nursing).<br>
          • <strong>Hydration &amp; Rest:</strong> Drink a glass of water with every feed and schedule your 6-week postpartum checkup.
        </div>
      </div>
    `
      : '';

    el.innerHTML = isPregnant ? pregnancyHtml : feedHtml;

    if (isPregnant) {
      const weekSel = el.querySelector('[data-bc-preg-week]');
      if (weekSel) {
        weekSel.addEventListener('change', () => {
          selectedWeek = Math.min(42, Math.max(1, parseInt(weekSel.value, 10) || 1));
          writeStore('bc_preg_week', selectedWeek);
          const sizeEl = el.querySelector('[data-bc-preg-size]');
          const tipEl = el.querySelector('[data-bc-preg-tip]');
          const tipInfo = getTrimesterTip(selectedWeek);
          if (sizeEl) sizeEl.textContent = PREG_SIZES[selectedWeek] || '';
          if (tipEl) {
            tipEl.innerHTML = `<b>${escapeHtml(tipInfo.tri)}</b>${escapeHtml(tipInfo.tip)}`;
          }
        });
      }

      el.querySelectorAll('[data-bc-check]').forEach((cb) => {
        cb.addEventListener('change', () => {
          const key = cb.getAttribute('data-bc-check');
          const next = readStore('bc_maternity_checks', {});
          next[key] = cb.checked;
          writeStore('bc_maternity_checks', next);
        });
      });

      /* Kick Counter */
      let kicks = 0;
      let kickStartMs = null;
      const kickCountEl = el.querySelector('[data-bc-kick-count]');
      const kickTimerEl = el.querySelector('[data-bc-kick-timer]');
      const kickStatusEl = el.querySelector('[data-bc-kick-status]');
      const kickTapBtn = el.querySelector('[data-bc-kick-tap]');
      const kickResetBtn = el.querySelector('[data-bc-kick-reset]');

      const stopKickTimer = () => {
        if (maternityTimers[containerId]?.kick) {
          clearInterval(maternityTimers[containerId].kick);
          delete maternityTimers[containerId].kick;
        }
      };

      if (kickTapBtn) {
        kickTapBtn.addEventListener('click', () => {
          if (kicks >= 10) return;
          if (kicks === 0) {
            kickStartMs = Date.now();
            stopKickTimer();
            maternityTimers[containerId].kick = setInterval(() => {
              if (kickTimerEl && kickStartMs) {
                kickTimerEl.textContent = fmtDuration((Date.now() - kickStartMs) / 1000);
              }
            }, 1000);
          }
          kicks += 1;
          if (kickCountEl) kickCountEl.textContent = String(kicks);
          if (kicks === 10 && kickStartMs) {
            stopKickTimer();
            const dur = fmtDuration((Date.now() - kickStartMs) / 1000);
            if (kickTimerEl) kickTimerEl.textContent = dur;
            const nextKicks = readStore('bc_kicks', []);
            nextKicks.unshift({ date: localDateStr(), duration: dur });
            writeStore('bc_kicks', nextKicks.slice(0, 10));
            if (kickStatusEl) kickStatusEl.textContent = `10 kicks reached in ${dur}! Great job.`;
          }
        });
      }

      if (kickResetBtn) {
        kickResetBtn.addEventListener('click', () => {
          stopKickTimer();
          kicks = 0;
          kickStartMs = null;
          if (kickCountEl) kickCountEl.textContent = '0';
          if (kickTimerEl) kickTimerEl.textContent = '00:00';
          if (kickStatusEl) kickStatusEl.textContent = 'Tap on each distinct baby movement.';
        });
      }

      /* Contraction Timer */
      let conStartMs = null;
      const conTimerEl = el.querySelector('[data-bc-con-timer]');
      const conToggleBtn = el.querySelector('[data-bc-con-toggle]');
      const conClearBtn = el.querySelector('[data-bc-con-clear]');

      const stopConTimer = () => {
        if (maternityTimers[containerId]?.contraction) {
          clearInterval(maternityTimers[containerId].contraction);
          delete maternityTimers[containerId].contraction;
        }
      };

      if (conToggleBtn) {
        conToggleBtn.addEventListener('click', () => {
          if (!conStartMs) {
            conStartMs = Date.now();
            conToggleBtn.textContent = '⏹ Stop Contraction';
            stopConTimer();
            maternityTimers[containerId].contraction = setInterval(() => {
              if (conTimerEl && conStartMs) {
                conTimerEl.textContent = fmtDuration((Date.now() - conStartMs) / 1000);
              }
            }, 1000);
          } else {
            stopConTimer();
            const endMs = Date.now();
            const dur = fmtDuration((endMs - conStartMs) / 1000);
            const prevList = readStore('bc_contractions', []);
            let intervalStr = 'First logged';
            if (prevList.length && prevList[0].startMs) {
              intervalStr = fmtDuration((conStartMs - prevList[0].startMs) / 1000);
            }
            const timeLabel = new Date(conStartMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            prevList.unshift({ startMs: conStartMs, duration: dur, interval: intervalStr, time: timeLabel });
            writeStore('bc_contractions', prevList.slice(0, 15));
            conStartMs = null;
            renderMaternityCare(containerId, prof);
          }
        });
      }

      if (conClearBtn) {
        conClearBtn.addEventListener('click', () => {
          stopConTimer();
          writeStore('bc_contractions', []);
          renderMaternityCare(containerId, prof);
        });
      }
    }

    if (isPostpartum) {
      /* Postpartum Left/Right Feed Timer */
      let activeSide = null;
      let feedStartMs = null;
      const feedTimerEl = el.querySelector('[data-bc-feed-timer]');
      const feedSaveBtn = el.querySelector('[data-bc-feed-save]');
      const feedResetBtn = el.querySelector('[data-bc-feed-reset]');

      const stopFeedTimer = () => {
        if (maternityTimers[containerId]?.feed) {
          clearInterval(maternityTimers[containerId].feed);
          delete maternityTimers[containerId].feed;
        }
      };

      el.querySelectorAll('[data-bc-feed-side]').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeSide = btn.getAttribute('data-bc-feed-side');
          feedStartMs = Date.now();
          stopFeedTimer();
          if (feedTimerEl) feedTimerEl.textContent = `${activeSide}: 00:00`;
          maternityTimers[containerId].feed = setInterval(() => {
            if (feedTimerEl && feedStartMs) {
              feedTimerEl.textContent = `${activeSide}: ${fmtDuration((Date.now() - feedStartMs) / 1000)}`;
            }
          }, 1000);
        });
      });

      if (feedSaveBtn) {
        feedSaveBtn.addEventListener('click', () => {
          if (!activeSide || !feedStartMs) return;
          stopFeedTimer();
          const dur = fmtDuration((Date.now() - feedStartMs) / 1000);
          const timeLabel = new Date(feedStartMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          const nextFeeds = readStore('bc_feeds', []);
          nextFeeds.unshift({ side: activeSide, duration: dur, time: timeLabel });
          writeStore('bc_feeds', nextFeeds.slice(0, 15));
          activeSide = null;
          feedStartMs = null;
          renderMaternityCare(containerId, prof);
        });
      }

      if (feedResetBtn) {
        feedResetBtn.addEventListener('click', () => {
          stopFeedTimer();
          activeSide = null;
          feedStartMs = null;
          if (feedTimerEl) feedTimerEl.textContent = '00:00';
        });
      }
    }
  }

  global.BloomCareCare = {
    escapeHtml,
    renderSymptomTracker,
    renderBreathingTimer,
    renderLabTracker,
    renderMaternityCare
  };
})(typeof window !== 'undefined' ? window : globalThis);
