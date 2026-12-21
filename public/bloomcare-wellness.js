(function (global) {
  'use strict';

  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function localDateStr(d) {
    const dt = d ? new Date(d) : new Date();
    return (
      dt.getFullYear() +
      '-' +
      String(dt.getMonth() + 1).padStart(2, '0') +
      '-' +
      String(dt.getDate()).padStart(2, '0')
    );
  }

  function addDays(dateStr, delta) {
    const parts = String(dateStr).split('-').map(Number);
    const dt = new Date(parts[0], parts[1] - 1, parts[2]);
    dt.setDate(dt.getDate() + delta);
    return localDateStr(dt);
  }

  function readJson(key, fallback) {
    try {
      const raw = global.localStorage ? global.localStorage.getItem(key) : null;
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function writeJson(key, val) {
    try {
      if (global.localStorage) {
        global.localStorage.setItem(key, JSON.stringify(val));
      }
    } catch (_) {}
  }

  function sanitizePhone(phone) {
    return String(phone || '').replace(/[^\d+]/g, '');
  }

  function calcBmi(weightKg, heightCm) {
    const w = Number(weightKg);
    const h = Number(heightCm);
    if (!w || !h || h <= 0) return null;
    const bmi = w / Math.pow(h / 100, 2);
    return Number.isFinite(bmi) ? +bmi.toFixed(1) : null;
  }

  function bmiCategory(bmi) {
    if (bmi == null) return { label: 'N/A', color: '#9A7B9E', badge: 'info' };
    if (bmi < 18.5) return { label: 'Underweight', color: '#F4A742', badge: 'warn' };
    if (bmi < 25) return { label: 'Healthy', color: '#3DADA8', badge: 'safe' };
    if (bmi < 30) return { label: 'Overweight', color: '#F4A742', badge: 'warn' };
    return { label: 'Obese', color: '#E8608A', badge: 'danger' };
  }

  function getEl(containerId) {
    if (!containerId || typeof document === 'undefined') return null;
    return document.getElementById(containerId);
  }

  function getMedTakenMap(dateStr) {
    const all = readJson('bc_med_taken', {});
    return (all && typeof all === 'object' && all[dateStr]) ? all[dateStr] : {};
  }

  function getCycleTip(prof, lastPeriod) {
    if (prof && prof.pregnant === 'yes') {
      const wks = Number(prof.weeks) || 0;
      if (wks > 0 && wks <= 13) {
        return 'First Trimester Tip: Prioritize folate-rich foods (spinach, dal), small frequent meals for nausea, and stay well-hydrated.';
      }
      if (wks > 13 && wks <= 27) {
        return 'Second Trimester Tip: Pair iron-rich meals with Vitamin C (lemon/amla) to boost absorption and keep calcium intake steady.';
      }
      if (wks >= 28) {
        return 'Third Trimester Tip: Rest on your left side, stay hydrated, and track baby movements regularly.';
      }
      return 'Pregnancy Tip: Keep up with prenatal vitamins, balanced protein, and gentle daily hydration.';
    }
    if (prof && prof.pregnant === 'plan') {
      return 'Preconception Tip: Include 400mcg folate daily, iron-rich greens, and track your fertile window calmly.';
    }
    const lp = lastPeriod || (typeof document !== 'undefined' && document.getElementById('lp') ? document.getElementById('lp').value : '');
    if (lp) {
      const start = new Date(lp);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      start.setHours(0, 0, 0, 0);
      const diff = Math.floor((today - start) / 86400000);
      if (diff >= 0) {
        const day = (diff % 28) + 1;
        if (day <= 5) {
          return 'Menstrual Phase (Day ' + day + '): Focus on warm iron-rich foods, ginger tea, and gentle rest.';
        }
        if (day <= 13) {
          return 'Follicular Phase (Day ' + day + '): Energy rises naturally — great time for protein-rich meals and light cardio.';
        }
        if (day <= 16) {
          return 'Ovulation Window (Day ' + day + '): Stay hydrated and include antioxidant-rich fruits and healthy fats.';
        }
        return 'Luteal Phase (Day ' + day + '): Magnesium-rich foods (nuts, seeds, bananas) and steady hydration help ease PMS.';
      }
    }
    return 'Daily Wellness Tip: Aim for steady water sips every 2 hours, colorful veggies at lunch, and timely medicines.';
  }

  function countMealItems(meals) {
    if (!meals) return 0;
    if (typeof meals === 'number') return meals;
    if (Array.isArray(meals)) return meals.length;
    if (typeof meals === 'object') {
      return Object.values(meals).reduce(function (sum, m) {
        if (m && Array.isArray(m.items)) return sum + m.items.length;
        if (Array.isArray(m)) return sum + m.length;
        return sum;
      }, 0);
    }
    return 0;
  }

  function updateStreak(score) {
    const today = localDateStr();
    const yesterday = addDays(today, -1);
    const data = readJson('bc_streak', { count: 0, lastDate: '', best: 0 });
    let count = Number(data.count) || 0;
    let lastDate = data.lastDate || '';
    let best = Number(data.best) || 0;

    if (score >= 50) {
      if (lastDate === today) {
        // already counted today
      } else if (lastDate === yesterday) {
        count += 1;
        lastDate = today;
      } else {
        count = 1;
        lastDate = today;
      }
      if (count > best) best = count;
      writeJson('bc_streak', { count: count, lastDate: lastDate, best: best });
    } else if (lastDate && lastDate !== today && lastDate !== yesterday) {
      count = 0;
      writeJson('bc_streak', { count: 0, lastDate: lastDate, best: best });
    }

    return { count: count, lastDate: lastDate, best: best };
  }

  // 1. Daily Wellness Dashboard
  function renderWellnessDashboard(containerId, state) {
    const el = getEl(containerId);
    if (!el) return;

    const st = state || {};
    const prof = st.prof || readJson('bc_prof', null);
    const wMl = Number(st.wMl ?? st.waterMl ?? (st.water && st.water.ml) ?? 0);
    const wGoal = Number(st.wGoal ?? st.waterGoal ?? (st.water && st.water.goal) ?? readJson('bc_wg', 2000)) || 2000;
    const waterPts = Math.min(35, Math.round((Math.max(0, wMl) / wGoal) * 35));

    const mealCount = countMealItems(st.meals ?? st.mealCount);
    const mealPts = Math.min(35, Math.round((mealCount / 4) * 35));

    const meds = Array.isArray(st.meds) ? st.meds : readJson('bc_meds', []);
    const today = localDateStr();
    const takenMap = getMedTakenMap(today);
    let medPts = 30;
    let medTakenCount = 0;
    if (meds.length > 0) {
      medTakenCount = meds.filter(function (m) {
        return Boolean(takenMap[String(m.id ?? m.name)]);
      }).length;
      medPts = Math.round((medTakenCount / meds.length) * 30);
    }

    const totalScore = Math.max(0, Math.min(100, waterPts + mealPts + medPts));
    const streak = updateStreak(totalScore);
    const tip = getCycleTip(prof, st.lastPeriod);

    const scoreColor = totalScore >= 75 ? '#3DADA8' : totalScore >= 45 ? '#F4A742' : '#E8608A';
    const r = 34;
    const circ = +(2 * Math.PI * r).toFixed(2);
    const dash = +((totalScore / 100) * circ).toFixed(2);

    el.innerHTML =
      '<div class="card" style="border-color:rgba(232,96,138,.28);">' +
        '<div class="ct" style="justify-content:space-between;">' +
          '<span>✨ Daily Wellness Score</span>' +
          '<span style="font-family:\'DM Sans\',sans-serif;font-size:12px;font-weight:700;padding:4px 10px;border-radius:50px;background:#FFF4E0;color:#B86200;">🔥 ' + escapeHtml(streak.count) + ' Day Streak</span>' +
        '</div>' +
        '<div style="display:flex;align-items:center;gap:16px;margin-bottom:12px;">' +
          '<svg width="86" height="86" viewBox="0 0 86 86" style="flex-shrink:0;">' +
            '<circle cx="43" cy="43" r="' + r + '" fill="none" stroke="rgba(200,150,190,.2)" stroke-width="8"></circle>' +
            '<circle cx="43" cy="43" r="' + r + '" fill="none" stroke="' + scoreColor + '" stroke-width="8" stroke-linecap="round" stroke-dasharray="' + dash + ' ' + circ + '" transform="rotate(-90 43 43)"></circle>' +
            '<text x="43" y="47" text-anchor="middle" font-family="Playfair Display,serif" font-size="20" font-weight="700" fill="#3D2040">' + totalScore + '</text>' +
          '</svg>' +
          '<div style="flex:1;min-width:0;">' +
            '<div style="font-size:12.5px;font-weight:700;color:#3D2040;margin-bottom:6px;">Today\'s Breakdown (Best streak: ' + escapeHtml(streak.best) + 'd)</div>' +
            '<div style="display:flex;flex-wrap:wrap;gap:6px;font-size:11px;">' +
              '<span style="background:#EEF4FF;color:#1A4A70;padding:4px 9px;border-radius:50px;font-weight:600;">💧 Water ' + waterPts + '/35</span>' +
              '<span style="background:#FFF4E0;color:#7A4E00;padding:4px 9px;border-radius:50px;font-weight:600;">🍽️ Meals ' + mealPts + '/35</span>' +
              '<span style="background:#E6FAF5;color:#1F6B5E;padding:4px 9px;border-radius:50px;font-weight:600;">💊 Meds ' + medPts + '/30</span>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="rb info" style="margin-top:0;"><b>💡 Smart Daily Tip</b>' + escapeHtml(tip) + '</div>' +
      '</div>';
  }

  // 2. Weekly Weight & BMI Progress Tracker + SVG Chart
  function renderWeightChart(containerId, prof) {
    const el = getEl(containerId);
    if (!el) return;

    const p = prof || readJson('bc_prof', null) || {};
    const heightCm = Number(p.height) || 0;
    const weights = readJson('bc_weights', []);
    const list = Array.isArray(weights) ? weights.slice() : [];
    list.sort(function (a, b) {
      return String(a.date).localeCompare(String(b.date));
    });

    const recent = list.slice(-10);
    const latest = recent.length ? recent[recent.length - 1] : null;
    const prev = recent.length > 1 ? recent[recent.length - 2] : null;
    const currentWt = latest ? Number(latest.weight) : (Number(p.weight) || '');
    const currentBmi = latest && latest.bmi ? latest.bmi : calcBmi(currentWt, heightCm);
    const bmiMeta = bmiCategory(currentBmi);

    let deltaHtml = '';
    if (latest && prev) {
      const diff = +(Number(latest.weight) - Number(prev.weight)).toFixed(1);
      const sign = diff > 0 ? '+' : '';
      deltaHtml = '<span style="font-size:11.5px;color:#9A7B9E;margin-left:6px;">(' + sign + diff + ' kg vs prev)</span>';
    }

    let chartHtml = '<p class="hint" style="text-align:center;padding:14px 0;">Log your weight to see your weekly progress chart.</p>';
    if (recent.length > 0) {
      const W = 320;
      const H = 150;
      const padL = 36;
      const padR = 16;
      const padT = 18;
      const padB = 28;
      const vals = recent.map(function (r) { return Number(r.weight); });
      let minV = Math.min.apply(null, vals);
      let maxV = Math.max.apply(null, vals);
      if (minV === maxV) {
        minV = Math.max(20, minV - 2);
        maxV = maxV + 2;
      } else {
        const pad = Math.max(0.5, (maxV - minV) * 0.2);
        minV = +(minV - pad).toFixed(1);
        maxV = +(maxV + pad).toFixed(1);
      }

      const plotW = W - padL - padR;
      const plotH = H - padT - padB;
      const pts = recent.map(function (item, idx) {
        const x = recent.length === 1 ? padL + plotW / 2 : padL + (idx / (recent.length - 1)) * plotW;
        const y = padT + ((maxV - Number(item.weight)) / (maxV - minV)) * plotH;
        return { x: +x.toFixed(1), y: +y.toFixed(1), item: item };
      });

      const linePts = pts.map(function (pt) { return pt.x + ',' + pt.y; }).join(' ');
      const areaPath =
        'M ' + pts[0].x + ' ' + (padT + plotH) +
        ' L ' + pts.map(function (pt) { return pt.x + ' ' + pt.y; }).join(' L ') +
        ' L ' + pts[pts.length - 1].x + ' ' + (padT + plotH) + ' Z';

      const dots = pts.map(function (pt, idx) {
        const showLbl = idx === 0 || idx === pts.length - 1 || pts.length <= 5;
        const lbl = String(pt.item.date || '').slice(5);
        return (
          '<circle cx="' + pt.x + '" cy="' + pt.y + '" r="4" fill="#E8608A" stroke="#fff" stroke-width="1.5">' +
            '<title>' + escapeHtml(pt.item.date + ': ' + pt.item.weight + ' kg' + (pt.item.bmi ? ' (BMI ' + pt.item.bmi + ')' : '')) + '</title>' +
          '</circle>' +
          (showLbl
            ? '<text x="' + pt.x + '" y="' + (H - 8) + '" text-anchor="middle" font-size="9" fill="#9A7B9E">' + escapeHtml(lbl) + '</text>'
            : '')
        );
      }).join('');

      chartHtml =
        '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;display:block;margin-top:8px;">' +
          '<defs><linearGradient id="bcWtGrad" x1="0" y1="0" x2="0" y2="1">' +
            '<stop offset="0%" stop-color="#E8608A" stop-opacity="0.28"></stop>' +
            '<stop offset="100%" stop-color="#E8608A" stop-opacity="0.02"></stop>' +
          '</linearGradient></defs>' +
          '<line x1="' + padL + '" y1="' + padT + '" x2="' + (W - padR) + '" y2="' + padT + '" stroke="rgba(200,150,190,.25)" stroke-dasharray="3,3"></line>' +
          '<line x1="' + padL + '" y1="' + (padT + plotH) + '" x2="' + (W - padR) + '" y2="' + (padT + plotH) + '" stroke="rgba(200,150,190,.25)"></line>' +
          '<text x="' + (padL - 5) + '" y="' + (padT + 4) + '" text-anchor="end" font-size="9.5" fill="#9A7B9E">' + maxV.toFixed(1) + '</text>' +
          '<text x="' + (padL - 5) + '" y="' + (padT + plotH + 3) + '" text-anchor="end" font-size="9.5" fill="#9A7B9E">' + minV.toFixed(1) + '</text>' +
          (pts.length > 1 ? '<path d="' + areaPath + '" fill="url(#bcWtGrad)"></path>' : '') +
          (pts.length > 1 ? '<polyline fill="none" stroke="#7B3B6E" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="' + linePts + '"></polyline>' : '') +
          dots +
        '</svg>';
    }

    const inputId = containerId + '_wt_inp';
    const btnId = containerId + '_wt_btn';

    el.innerHTML =
      '<div class="card">' +
        '<div class="ct" style="justify-content:space-between;">' +
          '<span>⚖️ Weekly Weight &amp; BMI</span>' +
          (currentBmi != null
            ? '<span style="font-family:\'DM Sans\',sans-serif;font-size:11.5px;font-weight:700;padding:3px 10px;border-radius:50px;background:rgba(232,96,138,.12);color:' + bmiMeta.color + ';">BMI ' + escapeHtml(currentBmi) + ' · ' + escapeHtml(bmiMeta.label) + '</span>'
            : '') +
        '</div>' +
        (currentWt !== ''
          ? '<div style="font-size:13px;font-weight:600;color:#3D2040;margin-bottom:8px;">Latest: <b>' + escapeHtml(currentWt) + ' kg</b>' + deltaHtml + '</div>'
          : '') +
        '<div class="row" style="align-items:center;">' +
          '<input type="number" step="0.1" min="20" max="250" id="' + escapeHtml(inputId) + '" placeholder="Today\'s weight (kg)" value="' + escapeHtml(currentWt) + '" style="margin-bottom:0;" />' +
          '<button type="button" class="btn sm" id="' + escapeHtml(btnId) + '" style="flex:0 0 auto;">Log Weight</button>' +
        '</div>' +
        chartHtml +
      '</div>';

    const btn = document.getElementById(btnId);
    const inp = document.getElementById(inputId);
    if (btn && inp) {
      btn.addEventListener('click', function () {
        const val = parseFloat(inp.value);
        if (!Number.isFinite(val) || val < 20 || val > 250) {
          if (typeof global.notify === 'function') global.notify('⚠️ Enter a valid weight (20-250 kg)');
          return;
        }
        const today = localDateStr();
        const bmi = calcBmi(val, heightCm);
        const existing = readJson('bc_weights', []);
        const filtered = Array.isArray(existing)
          ? existing.filter(function (e) { return e && e.date !== today; })
          : [];
        filtered.push({ date: today, weight: +val.toFixed(1), bmi: bmi });
        filtered.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
        writeJson('bc_weights', filtered.slice(-60));
        renderWeightChart(containerId, p);
        if (typeof global.notify === 'function') global.notify('⚖️ Weight logged!');
        if (typeof global.onBloomCareWellnessChange === 'function') global.onBloomCareWellnessChange();
      });
    }
  }

  // 3. Today's Medicine Taken Checklist
  function renderMedTakenChecklist(containerId, meds) {
    const el = getEl(containerId);
    if (!el) return;

    const list = Array.isArray(meds) ? meds : readJson('bc_meds', []);
    const today = localDateStr();
    const allTaken = readJson('bc_med_taken', {});
    const todayMap = (allTaken && allTaken[today]) ? allTaken[today] : {};

    if (!list.length) {
      el.innerHTML =
        '<div class="card">' +
          '<div class="ct">✅ Today\'s Medicine Checklist</div>' +
          '<p class="hint" style="margin-bottom:0;">Add medicines above to track your daily doses here.</p>' +
        '</div>';
      return;
    }

    const takenCount = list.filter(function (m) {
      return Boolean(todayMap[String(m.id ?? m.name)]);
    }).length;

    const rowsHtml = list.map(function (m, idx) {
      const key = String(m.id ?? m.name ?? idx);
      const checked = Boolean(todayMap[key]);
      const timesText = Array.isArray(m.times) && m.times.length
        ? m.times.map(function (t) { return (t.label ? t.label + ' ' : '') + (t.time || ''); }).join(', ')
        : (m.freq || 'Daily');

      return (
        '<label style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;margin-bottom:8px;border-radius:12px;border:1.5px solid ' + (checked ? '#6ECDB5' : 'rgba(200,150,190,.25)') + ';background:' + (checked ? '#E6FAF5' : 'rgba(255,255,255,.75)') + ';cursor:pointer;text-transform:none;letter-spacing:0;">' +
          '<div style="min-width:0;">' +
            '<div style="font-size:13.5px;font-weight:700;color:#3D2040;' + (checked ? 'text-decoration:line-through;opacity:.75;' : '') + '">' + escapeHtml(m.name) + '</div>' +
            '<div style="font-size:11px;color:#9A7B9E;">' + escapeHtml(timesText) + '</div>' +
          '</div>' +
          '<div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">' +
            '<span style="font-size:11.5px;font-weight:700;color:' + (checked ? '#1F6B5E' : '#9A7B9E') + ';">' + (checked ? 'Taken ✅' : 'Mark taken') + '</span>' +
            '<input type="checkbox" data-med-key="' + escapeHtml(key) + '" ' + (checked ? 'checked' : '') + ' style="width:18px;height:18px;margin:0;accent-color:#3DADA8;cursor:pointer;" />' +
          '</div>' +
        '</label>'
      );
    }).join('');

    el.innerHTML =
      '<div class="card">' +
        '<div class="ct" style="justify-content:space-between;">' +
          '<span>✅ Today\'s Medicine Checklist</span>' +
          '<span style="font-family:\'DM Sans\',sans-serif;font-size:11.5px;font-weight:700;color:#1F6B5E;background:#E6FAF5;padding:3px 10px;border-radius:50px;">' + takenCount + ' / ' + list.length + ' taken</span>' +
        '</div>' +
        rowsHtml +
      '</div>';

    el.querySelectorAll('input[type="checkbox"][data-med-key]').forEach(function (cb) {
      cb.addEventListener('change', function () {
        const key = cb.getAttribute('data-med-key');
        const store = readJson('bc_med_taken', {});
        if (!store[today] || typeof store[today] !== 'object') store[today] = {};
        store[today][key] = cb.checked;
        writeJson('bc_med_taken', store);
        renderMedTakenChecklist(containerId, list);
        if (typeof global.onBloomCareWellnessChange === 'function') {
          global.onBloomCareWellnessChange();
        }
      });
    });
  }

  // 4. Doctor Quick-Call & Nearby Emergency Finder
  function renderDoctorEmergencyCard(containerId) {
    const el = getEl(containerId);
    if (!el) return;

    const doc = readJson('bc_doc', null);
    const cleanPhone = doc && doc.phone ? sanitizePhone(doc.phone) : '';

    const docBlock = doc && doc.name
      ? '<div class="rb safe" style="margin-top:0;margin-bottom:10px;">' +
          '<b>👩‍⚕️ Dr. ' + escapeHtml(doc.name) + '</b>' +
          (doc.spec ? escapeHtml(doc.spec) + ' · ' : '') + escapeHtml(doc.place || '') +
        '</div>'
      : '<p class="hint">Save your doctor\'s details above for 1-tap calling.</p>';

    const callBtn = cleanPhone
      ? '<a href="tel:' + escapeHtml(cleanPhone) + '" class="btn mint" style="display:block;text-align:center;text-decoration:none;margin-bottom:8px;">📞 1-Tap Call Dr. ' + escapeHtml(doc.name || 'Doctor') + '</a>'
      : '';

    el.innerHTML =
      '<div class="card">' +
        '<div class="ct">🚑 Quick Call &amp; Emergency Help</div>' +
        docBlock +
        callBtn +
        '<div class="row" style="margin-bottom:8px;">' +
          '<a href="tel:112" class="btn amr sm" style="text-align:center;text-decoration:none;">🆘 Emergency 112</a>' +
          '<a href="tel:108" class="btn sky sm" style="text-align:center;text-decoration:none;">🚑 Ambulance 108</a>' +
        '</div>' +
        '<div class="row">' +
          '<a href="https://www.google.com/maps/search/?api=1&query=Gynecologist+near+me" target="_blank" rel="noopener noreferrer" class="btn sec sm" style="text-align:center;text-decoration:none;">📍 Gynecologist near me</a>' +
          '<a href="https://www.google.com/maps/search/?api=1&query=24+hour+pharmacy+near+me" target="_blank" rel="noopener noreferrer" class="btn sec sm" style="text-align:center;text-decoration:none;">💊 24h Pharmacy near me</a>' +
        '</div>' +
      '</div>';
  }

  // 5. Print-Friendly Doctor Report
  function printDoctorReport(prof, meds, meals, water) {
    const p = prof || readJson('bc_prof', {}) || {};
    const mList = Array.isArray(meds) ? meds : readJson('bc_meds', []);
    const conds = readJson('bc_cond', []);
    const labs = readJson('bc_labs', []);
    const doc = readJson('bc_doc', null);
    const today = localDateStr();
    const takenMap = getMedTakenMap(today);

    const bmi = calcBmi(p.weight, p.height);
    const bmiInfo = bmiCategory(bmi);

    const lpEl = typeof document !== 'undefined' ? document.getElementById('lp') : null;
    const lastPeriod = p.lastPeriod || readJson('bc_lp', '') || (lpEl ? lpEl.value : '') || 'Not recorded';

    // Summarize today's nutrition
    const mealEntries = [];
    const totals = { cal: 0, protein: 0, iron: 0, calcium: 0, vitC: 0, folate: 0, fiber: 0 };
    if (meals && typeof meals === 'object') {
      const iterable = Array.isArray(meals) ? [['Meals', { items: meals }]] : Object.entries(meals);
      iterable.forEach(function (pair) {
        const key = pair[0];
        const grp = pair[1];
        const items = grp && Array.isArray(grp.items) ? grp.items : (Array.isArray(grp) ? grp : []);
        if (items.length) {
          mealEntries.push({ name: (grp && grp.name) || key, items: items });
          items.forEach(function (it) {
            totals.cal += Number(it.cal) || 0;
            totals.protein += Number(it.protein) || 0;
            totals.iron += Number(it.iron) || 0;
            totals.calcium += Number(it.calcium) || 0;
            totals.vitC += Number(it.vitC) || 0;
            totals.folate += Number(it.folate) || 0;
            totals.fiber += Number(it.fiber) || 0;
          });
        }
      });
    }

    const wMl = Number(water && (water.ml ?? water.wMl ?? water)) || 0;
    const wGoal = Number(water && (water.goal ?? water.wGoal)) || Number(readJson('bc_wg', 2000)) || 2000;

    const labsArr = Array.isArray(labs) ? labs : (labs && typeof labs === 'object' ? [labs] : []);
    const labsHtml = labsArr.length
      ? '<table><thead><tr><th>Date</th><th>Hb (g/dL)</th><th>TSH (mIU/L)</th><th>Blood Sugar</th><th>BP</th></tr></thead><tbody>' +
          labsArr.slice(-8).map(function (l) {
            const sysVal = l.sys ?? l.systolic;
            const diaVal = l.dia ?? l.diastolic;
            const bp = l.bp || (sysVal ? sysVal + '/' + (diaVal ?? '') : '—');
            return '<tr><td>' + escapeHtml(l.date || '—') + '</td><td>' + escapeHtml(l.hb ?? '—') + '</td><td>' + escapeHtml(l.tsh ?? '—') + '</td><td>' + escapeHtml(l.sugar ?? l.bloodSugar ?? '—') + '</td><td>' + escapeHtml(bp) + '</td></tr>';
          }).join('') +
        '</tbody></table>'
      : '<p class="muted">No lab reports recorded.</p>';

    const medsHtml = mList.length
      ? '<ul>' + mList.map(function (m) {
          const taken = takenMap[String(m.id ?? m.name)] ? ' [Taken today]' : '';
          return '<li><b>' + escapeHtml(m.name) + '</b> — ' + escapeHtml(m.freq || '') + (m.notes ? ' (' + escapeHtml(m.notes) + ')' : '') + escapeHtml(taken) + '</li>';
        }).join('') + '</ul>'
      : '<p class="muted">No medicines listed.</p>';

    const condHtml = Array.isArray(conds) && conds.length
      ? conds.map(escapeHtml).join(', ')
      : 'None recorded';

    const nutritionHtml = mealEntries.length
      ? '<p><b>Total:</b> ' + Math.round(totals.cal) + ' kcal · Protein ' + totals.protein.toFixed(1) + 'g · Iron ' + totals.iron.toFixed(1) + 'mg · Calcium ' + Math.round(totals.calcium) + 'mg · Folate ' + Math.round(totals.folate) + 'mcg</p>' +
        '<ul>' + mealEntries.map(function (me) {
          return '<li><b>' + escapeHtml(me.name) + ':</b> ' + me.items.map(function (i) { return escapeHtml(i.name) + ' (' + escapeHtml(i.grams || i.qty || '') + 'g)'; }).join(', ') + '</li>';
        }).join('') + '</ul>'
      : '<p class="muted">No meals logged today.</p>';

    const html =
      '<!DOCTYPE html><html><head><meta charset="UTF-8"><title>BloomCare Doctor Report</title>' +
      '<style>' +
        'body{font-family:system-ui,-apple-system,sans-serif;color:#2b182e;margin:28px;line-height:1.5;}' +
        'h1{color:#7B3B6E;margin:0 0 4px;font-size:22px;}' +
        'h2{color:#7B3B6E;font-size:15px;border-bottom:1.5px solid #f0d7e8;padding-bottom:4px;margin:18px 0 8px;}' +
        '.meta{color:#6e5672;font-size:12px;margin-bottom:14px;}' +
        '.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:10px;}' +
        '.box{background:#fdf6fa;border:1px solid #efd9e8;border-radius:8px;padding:8px 10px;font-size:13px;}' +
        'table{width:100%;border-collapse:collapse;font-size:12.5px;margin-top:6px;}' +
        'th,td{border:1px solid #ead6e4;padding:6px 8px;text-align:left;}' +
        'th{background:#f9ebf4;color:#7B3B6E;}' +
        '.muted{color:#7c6580;font-size:13px;}' +
        '.noprint{margin-bottom:16px;}' +
        '@media print{.noprint{display:none;}}' +
      '</style></head><body>' +
      '<div class="noprint"><button onclick="window.print()" style="padding:8px 16px;background:#7B3B6E;color:#fff;border:none;border-radius:8px;cursor:pointer;font-weight:600;">🖨️ Print / Save PDF</button></div>' +
      '<h1>BloomCare Health Summary</h1>' +
      '<div class="meta">Generated on ' + escapeHtml(today) + (doc && doc.name ? ' · Consulting Dr. ' + escapeHtml(doc.name) : '') + '</div>' +
      '<h2>Profile &amp; BMI</h2>' +
      '<div class="grid">' +
        '<div class="box"><b>Name:</b> ' + escapeHtml(p.name || '—') + '</div>' +
        '<div class="box"><b>Age / Blood:</b> ' + escapeHtml(p.age || '—') + ' yrs / ' + escapeHtml(p.blood || '—') + '</div>' +
        '<div class="box"><b>Pregnancy:</b> ' + escapeHtml(p.pregnant === 'yes' ? 'Yes (' + (p.weeks || '?') + ' wks)' : (p.pregnant || 'No')) + '</div>' +
        '<div class="box"><b>Height / Weight:</b> ' + escapeHtml(p.height || '—') + ' cm / ' + escapeHtml(p.weight || '—') + ' kg</div>' +
        '<div class="box"><b>BMI:</b> ' + escapeHtml(bmi ?? '—') + ' (' + escapeHtml(bmiInfo.label) + ')</div>' +
        '<div class="box"><b>Last Period:</b> ' + escapeHtml(lastPeriod) + '</div>' +
      '</div>' +
      '<h2>Medical Conditions</h2><p>' + condHtml + '</p>' +
      '<h2>Lab Reports</h2>' + labsHtml +
      '<h2>Medicines</h2>' + medsHtml +
      '<h2>Today\'s Nutrition &amp; Hydration</h2>' +
      '<p><b>Water:</b> ' + escapeHtml(wMl) + ' / ' + escapeHtml(wGoal) + ' ml</p>' +
      nutritionHtml +
      '</body></html>';

    const win = global.open ? global.open('', '_blank', 'width=840,height=900') : null;
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
      win.focus();
      setTimeout(function () {
        try { win.print(); } catch (_) {}
      }, 250);
    } else if (typeof global.print === 'function') {
      global.print();
    }
  }

  // 6. Privacy 4-Digit PIN Lock + 1-Click JSON Export
  function showPinOverlay() {
    if (typeof document === 'undefined') return;
    const savedPin = global.localStorage ? global.localStorage.getItem('bc_pin') : null;
    if (!savedPin || !/^\d{4}$/.test(savedPin)) return;
    try {
      if (global.sessionStorage && global.sessionStorage.getItem('bc_pin_unlocked') === '1') return;
    } catch (_) {}
    if (document.getElementById('bc-pin-overlay')) return;

    const overlay = document.createElement('div');
    overlay.id = 'bc-pin-overlay';
    overlay.style.cssText =
      'position:fixed;inset:0;z-index:99999;background:linear-gradient(135deg,#7B3B6E,#E8608A);display:flex;align-items:center;justify-content:center;padding:20px;';
    overlay.innerHTML =
      '<div style="background:#fff;border-radius:22px;padding:26px 22px;width:100%;max-width:340px;text-align:center;box-shadow:0 16px 48px rgba(0,0,0,.22);">' +
        '<div style="font-size:30px;margin-bottom:6px;">🔒</div>' +
        '<h3 style="font-family:\'Playfair Display\',serif;color:#7B3B6E;margin-bottom:4px;">BloomCare Locked</h3>' +
        '<p style="font-size:12px;color:#9A7B9E;margin-bottom:14px;">Enter your 4-digit privacy PIN to continue</p>' +
        '<input type="password" inputmode="numeric" maxlength="4" id="bc-pin-unlock-inp" placeholder="••••" style="text-align:center;font-size:20px;letter-spacing:8px;" />' +
        '<div id="bc-pin-unlock-err" style="color:#E8608A;font-size:12px;min-height:16px;margin-bottom:8px;"></div>' +
        '<button type="button" class="btn" id="bc-pin-unlock-btn">Unlock 🌸</button>' +
      '</div>';

    document.body.appendChild(overlay);
    const inp = document.getElementById('bc-pin-unlock-inp');
    const btn = document.getElementById('bc-pin-unlock-btn');
    const err = document.getElementById('bc-pin-unlock-err');

    function tryUnlock() {
      if (!inp) return;
      if (inp.value === savedPin) {
        try {
          if (global.sessionStorage) global.sessionStorage.setItem('bc_pin_unlocked', '1');
        } catch (_) {}
        overlay.remove();
      } else {
        if (err) err.textContent = 'Incorrect PIN. Please try again.';
        inp.value = '';
        inp.focus();
      }
    }

    if (btn) btn.addEventListener('click', tryUnlock);
    if (inp) {
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') tryUnlock();
      });
      setTimeout(function () { inp.focus(); }, 60);
    }
  }

  function exportAllJson() {
    const payload = {
      app: 'BloomCare',
      exportedAt: new Date().toISOString(),
      data: {}
    };
    if (global.localStorage) {
      for (let i = 0; i < global.localStorage.length; i++) {
        const k = global.localStorage.key(i);
        if (k && k.indexOf('bc_') === 0 && k !== 'bc_pin') {
          const raw = global.localStorage.getItem(k);
          try {
            payload.data[k] = JSON.parse(raw);
          } catch (_) {
            payload.data[k] = raw;
          }
        }
      }
      writeJson('bc_export', { exportedAt: payload.exportedAt, keys: Object.keys(payload.data) });
    }

    const jsonStr = JSON.stringify(payload, null, 2);
    if (typeof document !== 'undefined' && typeof Blob !== 'undefined' && global.URL) {
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = global.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'bloomcare-export-' + localDateStr() + '.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      global.URL.revokeObjectURL(url);
    }
    if (typeof global.notify === 'function') global.notify('📦 Health data exported!');
    return payload;
  }

  function initPrivacyPin(containerId) {
    showPinOverlay();

    const el = getEl(containerId);
    if (!el) return;

    const hasPin = Boolean(global.localStorage && /^\d{4}$/.test(global.localStorage.getItem('bc_pin') || ''));
    const lastExp = readJson('bc_export', null);
    const inpId = containerId + '_pin_inp';
    const setId = containerId + '_pin_set';
    const remId = containerId + '_pin_rem';
    const expId = containerId + '_export_btn';

    el.innerHTML =
      '<div class="card">' +
        '<div class="ct" style="justify-content:space-between;">' +
          '<span>🔐 Privacy PIN &amp; Data Export</span>' +
          '<span style="font-family:\'DM Sans\',sans-serif;font-size:11px;font-weight:700;padding:3px 9px;border-radius:50px;background:' + (hasPin ? '#E6FAF5' : '#FFF4E0') + ';color:' + (hasPin ? '#1F6B5E' : '#7A4E00') + ';">' + (hasPin ? 'PIN Active 🔒' : 'No PIN Set') + '</span>' +
        '</div>' +
        '<label for="' + escapeHtml(inpId) + '">4-Digit App PIN</label>' +
        '<div class="row" style="align-items:center;flex-wrap:wrap;margin-bottom:10px;">' +
          '<input type="password" inputmode="numeric" maxlength="4" id="' + escapeHtml(inpId) + '" placeholder="Enter 4-digit PIN" style="margin-bottom:0;min-width:130px;" />' +
          '<button type="button" class="btn sm" id="' + escapeHtml(setId) + '" style="flex:0 0 auto;">' + (hasPin ? 'Update PIN' : 'Set PIN') + '</button>' +
          (hasPin ? '<button type="button" class="btn sec sm" id="' + escapeHtml(remId) + '" style="flex:0 0 auto;">Remove</button>' : '') +
        '</div>' +
        '<button type="button" class="btn sky" id="' + escapeHtml(expId) + '">📦 Export My Health Data (JSON)</button>' +
        (lastExp && lastExp.exportedAt
          ? '<p class="hint" style="margin-top:8px;margin-bottom:0;">Last exported: ' + escapeHtml(new Date(lastExp.exportedAt).toLocaleString()) + '</p>'
          : '') +
      '</div>';

    const setBtn = document.getElementById(setId);
    const remBtn = document.getElementById(remId);
    const expBtn = document.getElementById(expId);
    const pinInp = document.getElementById(inpId);

    if (setBtn && pinInp) {
      setBtn.addEventListener('click', function () {
        const val = String(pinInp.value || '').trim();
        if (!/^\d{4}$/.test(val)) {
          if (typeof global.notify === 'function') global.notify('⚠️ Enter exactly 4 digits');
          return;
        }
        if (global.localStorage) global.localStorage.setItem('bc_pin', val);
        try {
          if (global.sessionStorage) global.sessionStorage.setItem('bc_pin_unlocked', '1');
        } catch (_) {}
        if (typeof global.notify === 'function') global.notify('🔒 4-digit PIN saved!');
        initPrivacyPin(containerId);
      });
    }

    if (remBtn) {
      remBtn.addEventListener('click', function () {
        if (global.localStorage) global.localStorage.removeItem('bc_pin');
        try {
          if (global.sessionStorage) global.sessionStorage.removeItem('bc_pin_unlocked');
        } catch (_) {}
        if (typeof global.notify === 'function') global.notify('🔓 PIN removed');
        initPrivacyPin(containerId);
      });
    }

    if (expBtn) {
      expBtn.addEventListener('click', function () {
        exportAllJson();
        initPrivacyPin(containerId);
      });
    }
  }

  global.BloomCareWellness = {
    escapeHtml: escapeHtml,
    renderWellnessDashboard: renderWellnessDashboard,
    renderWeightChart: renderWeightChart,
    renderMedTakenChecklist: renderMedTakenChecklist,
    renderDoctorEmergencyCard: renderDoctorEmergencyCard,
    printDoctorReport: printDoctorReport,
    initPrivacyPin: initPrivacyPin
  };
})(typeof window !== 'undefined' ? window : globalThis);
