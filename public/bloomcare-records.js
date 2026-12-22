(function (global) {
  'use strict';

  const STORAGE_BUCKET = 'medical-files';
  const MEDICAL_RETENTION_DAYS = 400; // 400 days (low egress)
  const PERIOD_RETENTION_DAYS = 60;   // 2 months
  const PERIOD_HIST_KEY = 'bc_period_hist';
  const LP_KEY = 'bc_lp';
  const LABS_KEY = 'bc_labs';
  const MEDS_KEY = 'bc_meds';
  const HEALTH_LOG_KEYS = [
    'bc_labs',
    'bc_symptoms',
    'bc_weights',
    'bc_med_taken',
    'bc_water_rem',
    'bc_med_rem',
    'bc_preg_week',
    'bc_maternity_checks',
    'bc_streak'
  ];

  // Ephemeral in-memory state per scanner container so pending photos never touch localStorage
  const scannerState = {};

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

  function readJson(key, fallback) {
    try {
      const raw = global.localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed !== null && parsed !== undefined ? parsed : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function writeJson(key, val) {
    try {
      global.localStorage.setItem(key, JSON.stringify(val));
      return true;
    } catch (e) {
      return false;
    }
  }

  function safeCtx(getCtx) {
    try {
      const c = typeof getCtx === 'function' ? getCtx() : getCtx;
      return c && typeof c === 'object' ? c : {};
    } catch (e) {
      return {};
    }
  }

  function genUuid() {
    try {
      if (global.crypto && typeof global.crypto.randomUUID === 'function') {
        return global.crypto.randomUUID();
      }
    } catch (e) { /* fallback below */ }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : ((r & 0x3) | 0x8);
      return v.toString(16);
    });
  }

  function parseOptionalNumber(val) {
    if (val === null || val === undefined) return null;
    const s = String(val).trim();
    if (!s) return null;
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : null;
  }

  function normalizeDateStr(val, fallback) {
    if (typeof val === 'string') {
      const m = /^(\d{4}-\d{2}-\d{2})/.exec(val.trim());
      if (m) return m[1];
    }
    return fallback || localDateStr();
  }

  function mapFreqKey(freqText) {
    const s = String(freqText || '').toLowerCase();
    if (/four|4\s*(x|times)|qid/.test(s)) return '4';
    if (/three|3\s*(x|times)|tid|thrice/.test(s)) return '3';
    if (/two|2\s*(x|times)|bid|twice/.test(s)) return '2';
    if (/week/.test(s)) return 'w';
    if (/need|prn|sos/.test(s)) return 'asn';
    return '1';
  }

  function freqLabelFromKey(key, rawFreq) {
    const map = {
      '1': 'Once daily',
      '2': 'Twice daily',
      '3': 'Three times daily',
      '4': 'Four times daily',
      'w': 'Weekly',
      'asn': 'As needed'
    };
    return (rawFreq && String(rawFreq).trim()) || map[key] || 'Once daily';
  }

  function defaultTimesForFreq(key) {
    if (key === '1') return [{ label: 'Morning', time: '08:00' }];
    if (key === '2') return [{ label: 'Morning', time: '08:00' }, { label: 'Night', time: '21:00' }];
    if (key === '3') return [{ label: 'Morning', time: '08:00' }, { label: 'Afternoon', time: '14:00' }, { label: 'Night', time: '21:00' }];
    if (key === '4') return [{ label: 'Morning', time: '08:00' }, { label: 'Midday', time: '12:00' }, { label: 'Evening', time: '17:00' }, { label: 'Night', time: '21:00' }];
    if (key === 'w') return [{ label: 'Weekly', time: '09:00' }];
    return [];
  }

  function isMissingColumnError(err) {
    if (!err) return false;
    const msg = String(err.message || err.details || err.hint || '').toLowerCase();
    const code = String(err.code || '').toUpperCase();
    return code === '42703' || code === 'PGRST204' || msg.includes('health_logs') && (msg.includes('column') || msg.includes('schema cache'));
  }

  /* ── 1. Image Compression (canvas -> JPEG) ── */
  function compressImageToJpeg(file, maxEdge = 1400, quality = 0.75) {
    return new Promise((resolve, reject) => {
      if (!file || (file.type && !file.type.startsWith('image/'))) {
        reject(new Error('Please select a valid image file.'));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read the selected image file.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Could not decode the selected image.'));
        img.onload = () => {
          try {
            let w = img.naturalWidth || img.width;
            let h = img.naturalHeight || img.height;
            if (!w || !h) {
              reject(new Error('Invalid image dimensions.'));
              return;
            }
            const longest = Math.max(w, h);
            if (longest > maxEdge) {
              const ratio = maxEdge / longest;
              w = Math.max(1, Math.round(w * ratio));
              h = Math.max(1, Math.round(h * ratio));
            }
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              reject(new Error('Canvas context unavailable.'));
              return;
            }
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);

            const dataUrl = canvas.toDataURL('image/jpeg', quality);
            const commaIdx = dataUrl.indexOf(',');
            const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;

            const finalize = (blob) => {
              resolve({
                dataUrl,
                base64,
                blob,
                mimeType: 'image/jpeg',
                width: w,
                height: h
              });
            };

            if (typeof canvas.toBlob === 'function') {
              canvas.toBlob(
                (blob) => {
                  if (blob) {
                    finalize(blob);
                  } else {
                    finalize(base64ToBlob(base64, 'image/jpeg'));
                  }
                },
                'image/jpeg',
                quality
              );
            } else {
              finalize(base64ToBlob(base64, 'image/jpeg'));
            }
          } catch (e) {
            reject(e);
          }
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function base64ToBlob(base64, mimeType) {
    const bin = global.atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType || 'image/jpeg' });
  }

  /* ── 2. Report Scanner + Confirmation + 400-Day Medical Records History ── */
  function normalizeExtracted(raw) {
    const d = raw && typeof raw === 'object' ? raw : {};
    const v = d.vitals && typeof d.vitals === 'object' ? d.vitals : {};
    const allowedTypes = ['lab', 'prescription', 'visit', 'other'];
    const recType = allowedTypes.includes(d.recordType) ? d.recordType : 'lab';
    const meds = Array.isArray(d.medicines)
      ? d.medicines
          .filter((m) => m && typeof m === 'object')
          .map((m) => ({
            name: String(m.name || '').trim(),
            dose: String(m.dose || '').trim(),
            frequency: String(m.frequency || '').trim(),
            duration: String(m.duration || '').trim()
          }))
      : [];
    const unreadable = Array.isArray(d.unreadableFields)
      ? d.unreadableFields.map((f) => String(f || '').trim()).filter(Boolean)
      : [];
    const conf = d.confidence === 'high' || d.confidence === 'medium' || d.confidence === 'low'
      ? d.confidence
      : 'medium';

    return {
      recordType: recType,
      testName: String(d.testName || '').trim(),
      reportDate: normalizeDateStr(d.reportDate, localDateStr()),
      doctorName: String(d.doctorName || '').trim(),
      hospitalName: String(d.hospitalName || '').trim(),
      vitals: {
        hb: parseOptionalNumber(v.hb),
        tsh: parseOptionalNumber(v.tsh),
        sugar: parseOptionalNumber(v.sugar),
        bpSys: parseOptionalNumber(v.bpSys !== undefined ? v.bpSys : v.sys),
        bpDia: parseOptionalNumber(v.bpDia !== undefined ? v.bpDia : v.dia)
      },
      medicines: meds,
      findingsSummary: String(d.findingsSummary || '').trim(),
      unreadableFields: unreadable,
      confidence: conf
    };
  }

  function getAuthToken(ctx) {
    const sb = ctx.supabaseClient;
    if (!sb || !sb.auth || typeof sb.auth.getSession !== 'function') {
      return Promise.resolve(null);
    }
    return sb.auth
      .getSession()
      .then((res) => (res && res.data && res.data.session ? res.data.session.access_token : null))
      .catch(() => null);
  }

  async function parseReportImage(compressed, ctx) {
    const token = await getAuthToken(ctx);
    if (!token) {
      return {
        fallback: true,
        error: 'Sign in to use AI auto-extraction, or fill in the report details manually below.'
      };
    }
    try {
      const resp = await fetch('/api/parse-report', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + token
        },
        body: JSON.stringify({
          imageBase64: compressed.base64,
          mimeType: compressed.mimeType || 'image/jpeg'
        })
      });
      if (!resp.ok) {
        return {
          fallback: true,
          error: 'AI extraction unavailable (HTTP ' + resp.status + ') — please fill fields manually.'
        };
      }
      const data = await resp.json();
      if (!data || data.fallback) {
        return {
          fallback: true,
          error: (data && data.error) || 'AI extraction unavailable — please fill fields manually.'
        };
      }
      const payload = data.data && typeof data.data === 'object' ? data.data : data;
      return { fallback: false, extracted: normalizeExtracted(payload) };
    } catch (e) {
      return {
        fallback: true,
        error: 'Could not reach AI extraction service — please fill fields manually.'
      };
    }
  }

  function renderConfirmationPanelHtml(st) {
    const ex = st.extracted;
    if (!ex) return '';
    const v = ex.vitals || {};
    const conf = ex.confidence || 'medium';
    const isLow = conf === 'low';
    const hasUnreadable = Array.isArray(ex.unreadableFields) && ex.unreadableFields.length > 0;
    const hasAnyVital =
      v.hb !== null || v.tsh !== null || v.sugar !== null || (v.bpSys !== null && v.bpDia !== null);

    const warnBanner = isLow || hasUnreadable
      ? '<div style="background:#FFF3CD;border:1px solid #F0C36D;color:#7A4F01;border-radius:10px;padding:8px 10px;font-size:12px;margin-bottom:10px;line-height:1.45;">'
        + (isLow ? '<strong>Low AI confidence:</strong> The image may be blurry or handwritten. Please double-check every field carefully.<br>' : '')
        + (hasUnreadable
          ? '<strong>Unreadable / uncertain fields:</strong> ' + ex.unreadableFields.map((f) => escapeHtml(f)).join(', ')
          : '')
        + '</div>'
      : '';

    const apiNotice = st.apiNotice
      ? '<div style="background:rgba(124,77,110,.08);border:1px solid var(--border);color:var(--plum);border-radius:10px;padding:8px 10px;font-size:12px;margin-bottom:10px;">'
        + escapeHtml(st.apiNotice)
        + '</div>'
      : '';

    const previewImg = st.compressed && st.compressed.dataUrl
      ? '<div style="margin-bottom:10px;text-align:center;">'
        + '<img src="' + escapeHtml(st.compressed.dataUrl) + '" alt="Scanned report preview" style="max-height:150px;max-width:100%;border-radius:10px;border:1px solid var(--border);object-fit:contain;">'
        + '</div>'
      : '';

    const medsRowsHtml = (ex.medicines || []).length
      ? ex.medicines
          .map((m, idx) =>
            '<div data-bcr-med-row="' + idx + '" style="display:grid;grid-template-columns:1.3fr .8fr .9fr .7fr auto;gap:5px;margin-bottom:5px;align-items:center;">'
            + '<input type="text" placeholder="Medicine" data-bcr-med="name" value="' + escapeHtml(m.name) + '" style="font-size:12px;padding:6px 7px;">'
            + '<input type="text" placeholder="Dose" data-bcr-med="dose" value="' + escapeHtml(m.dose) + '" style="font-size:12px;padding:6px 7px;">'
            + '<input type="text" placeholder="Frequency" data-bcr-med="frequency" value="' + escapeHtml(m.frequency) + '" style="font-size:12px;padding:6px 7px;">'
            + '<input type="text" placeholder="Days" data-bcr-med="duration" value="' + escapeHtml(m.duration) + '" style="font-size:12px;padding:6px 7px;">'
            + '<button type="button" class="btn xs sec" data-bcr-med-del="' + idx + '" title="Remove row">✕</button>'
            + '</div>'
          )
          .join('')
      : '<div class="hint" style="margin:4px 0;">No medicines detected. You can add one below if needed.</div>';

    const confColor = conf === 'high' ? '#1E7E34' : conf === 'low' ? '#B71C1C' : '#8A5A00';
    const confBg = conf === 'high' ? '#E8F5E9' : conf === 'low' ? '#FFEBEE' : '#FFF8E1';

    return (
      '<div style="background:rgba(255,255,255,.94);border:1.5px solid var(--rose);border-radius:14px;padding:12px;margin-top:12px;">'
      + '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap;">'
      + '<strong style="font-size:13px;color:var(--plum);">Review &amp; Verify Extracted Details</strong>'
      + '<span style="font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;background:' + confBg + ';color:' + confColor + ';">Confidence: ' + escapeHtml(conf) + '</span>'
      + '</div>'
      + apiNotice
      + warnBanner
      + previewImg
      + '<div class="row">'
      + '<div><label>Record Type</label>'
      + '<select data-bcr="recordType">'
      + ['lab', 'prescription', 'visit', 'other'].map((t) =>
          '<option value="' + t + '"' + (ex.recordType === t ? ' selected' : '') + '>'
          + escapeHtml(t.charAt(0).toUpperCase() + t.slice(1)) + '</option>'
        ).join('')
      + '</select></div>'
      + '<div><label>Report Date</label>'
      + '<input type="date" data-bcr="reportDate" value="' + escapeHtml(ex.reportDate) + '"></div>'
      + '</div>'
      + '<div class="row">'
      + '<div><label>Title / Test Name</label>'
      + '<input type="text" data-bcr="testName" placeholder="e.g. CBC / Thyroid / Prescription" value="' + escapeHtml(ex.testName) + '"></div>'
      + '<div><label>Doctor Name</label>'
      + '<input type="text" data-bcr="doctorName" placeholder="Dr. ..." value="' + escapeHtml(ex.doctorName) + '"></div>'
      + '</div>'
      + '<div><label>Hospital / Clinic / Lab</label>'
      + '<input type="text" data-bcr="hospitalName" placeholder="Clinic or lab name" value="' + escapeHtml(ex.hospitalName) + '"></div>'
      + '<div style="margin-top:8px;"><label>Vitals (Optional)</label>'
      + '<div class="row">'
      + '<div><input type="number" step="0.1" placeholder="Hb (g/dL)" data-bcr="hb" value="' + escapeHtml(v.hb !== null ? v.hb : '') + '"></div>'
      + '<div><input type="number" step="0.01" placeholder="TSH (mIU/L)" data-bcr="tsh" value="' + escapeHtml(v.tsh !== null ? v.tsh : '') + '"></div>'
      + '</div>'
      + '<div class="row">'
      + '<div><input type="number" step="1" placeholder="Sugar (mg/dL)" data-bcr="sugar" value="' + escapeHtml(v.sugar !== null ? v.sugar : '') + '"></div>'
      + '<div style="display:flex;gap:6px;">'
      + '<input type="number" step="1" placeholder="BP Sys" data-bcr="bpSys" value="' + escapeHtml(v.bpSys !== null ? v.bpSys : '') + '">'
      + '<input type="number" step="1" placeholder="BP Dia" data-bcr="bpDia" value="' + escapeHtml(v.bpDia !== null ? v.bpDia : '') + '">'
      + '</div></div></div>'
      + '<div style="margin-top:8px;">'
      + '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">'
      + '<label style="margin:0;">Medicines</label>'
      + '<button type="button" class="btn xs sec" data-bcr-med-add>+ Add Medicine</button>'
      + '</div>'
      + '<div data-bcr-meds-list>' + medsRowsHtml + '</div>'
      + '</div>'
      + '<div style="margin-top:8px;"><label>Findings / Notes Summary</label>'
      + '<textarea rows="2" data-bcr="findingsSummary" placeholder="Key findings or advice...">' + escapeHtml(ex.findingsSummary) + '</textarea></div>'
      + '<div style="margin-top:10px;display:flex;flex-direction:column;gap:5px;font-size:12px;color:var(--plum);">'
      + '<label style="display:flex;align-items:center;gap:6px;margin:0;font-weight:500;cursor:pointer;">'
      + '<input type="checkbox" data-bcr="appendLabs"' + (hasAnyVital ? ' checked' : '') + ' style="width:auto;margin:0;">'
      + 'Also save vitals to Lab Report Tracker</label>'
      + '<label style="display:flex;align-items:center;gap:6px;margin:0;font-weight:500;cursor:pointer;">'
      + '<input type="checkbox" data-bcr="appendMeds"' + ((ex.medicines || []).some((m) => m.name) ? ' checked' : '') + ' style="width:auto;margin:0;">'
      + 'Also add medicines to Medicine Reminder list</label>'
      + '</div>'
      + '<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap;">'
      + '<button type="button" class="btn" data-bcr-confirm>Confirm &amp; Save</button>'
      + '<button type="button" class="btn sec" data-bcr-cancel>Cancel</button>'
      + '</div>'
      + '</div>'
    );
  }

  function renderHistoryListHtml(st) {
    if (!st.signedIn) {
      return '<div class="hint" style="margin:6px 0 0;">Sign in to save and view your 400-day encrypted medical records history.</div>';
    }
    if (st.loadingHistory) {
      return '<div class="hint" style="margin:6px 0 0;">Loading medical records…</div>';
    }
    if (st.historyError) {
      return '<div style="font-size:12px;color:#B71C1C;margin-top:6px;">' + escapeHtml(st.historyError) + '</div>';
    }
    const rows = st.records || [];
    if (!rows.length) {
      return '<div class="hint" style="margin:6px 0 0;">No saved medical records yet (records are kept for 400 days).</div>';
    }
    return rows
      .map((r) => {
        const ext = r.extracted_data && typeof r.extracted_data === 'object' ? r.extracted_data : {};
        const v = ext.vitals && typeof ext.vitals === 'object' ? ext.vitals : {};
        const chips = [];
        if (v.hb !== null && v.hb !== undefined) chips.push('Hb ' + escapeHtml(v.hb));
        if (v.tsh !== null && v.tsh !== undefined) chips.push('TSH ' + escapeHtml(v.tsh));
        if (v.sugar !== null && v.sugar !== undefined) chips.push('Sugar ' + escapeHtml(v.sugar));
        if (v.bpSys !== null && v.bpSys !== undefined && v.bpDia !== null && v.bpDia !== undefined) {
          chips.push('BP ' + escapeHtml(v.bpSys) + '/' + escapeHtml(v.bpDia));
        }
        const medsCount = Array.isArray(ext.medicines) ? ext.medicines.length : 0;
        if (medsCount > 0) chips.push(medsCount + ' med' + (medsCount === 1 ? '' : 's'));

        const title = r.title || (r.record_type ? r.record_type.toUpperCase() : 'Medical Record');
        const subParts = [];
        if (r.record_type) subParts.push(r.record_type);
        if (r.doctor_name) subParts.push('Dr. ' + r.doctor_name);
        if (r.hospital_name) subParts.push(r.hospital_name);

        return (
          '<div style="background:rgba(255,255,255,.82);border:1px solid var(--border);border-radius:12px;padding:10px 12px;margin-bottom:7px;">'
          + '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;">'
          + '<div style="min-width:0;flex:1;">'
          + '<div style="font-size:13px;font-weight:700;color:var(--plum);">' + escapeHtml(title) + '</div>'
          + '<div style="font-size:11px;color:var(--muted);margin-top:2px;">📅 ' + escapeHtml(r.record_date || '')
          + (subParts.length ? ' · ' + escapeHtml(subParts.join(' · ')) : '')
          + '</div>'
          + (ext.findingsSummary
            ? '<div style="font-size:12px;color:#4a3544;margin-top:4px;">' + escapeHtml(ext.findingsSummary) + '</div>'
            : '')
          + (chips.length
            ? '<div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:6px;">'
              + chips.map((c) => '<span style="font-size:10px;font-weight:600;padding:2px 7px;border-radius:999px;background:rgba(232,96,138,.12);color:var(--plum);">' + c + '</span>').join('')
              + '</div>'
            : '')
          + '</div>'
          + '<div style="display:flex;gap:5px;flex-shrink:0;">'
          + (r.file_path
            ? '<button type="button" class="btn xs sec" data-bcr-view="' + escapeHtml(r.id) + '" data-bcr-path="' + escapeHtml(r.file_path) + '">View Photo</button>'
            : '')
          + '<button type="button" class="btn xs sec" data-bcr-del="' + escapeHtml(r.id) + '" data-bcr-path="' + escapeHtml(r.file_path || '') + '">Delete</button>'
          + '</div></div>'
          + '</div>'
        );
      })
      .join('');
  }

  function readEditedForm(el, st) {
    const val = (sel) => {
      const node = el.querySelector(sel);
      return node ? String(node.value || '').trim() : '';
    };
    const medRows = Array.from(el.querySelectorAll('[data-bcr-med-row]'));
    const medicines = medRows
      .map((row) => ({
        name: (row.querySelector('[data-bcr-med="name"]')?.value || '').trim(),
        dose: (row.querySelector('[data-bcr-med="dose"]')?.value || '').trim(),
        frequency: (row.querySelector('[data-bcr-med="frequency"]')?.value || '').trim(),
        duration: (row.querySelector('[data-bcr-med="duration"]')?.value || '').trim()
      }))
      .filter((m) => m.name);

    return {
      recordType: val('[data-bcr="recordType"]') || 'lab',
      reportDate: normalizeDateStr(val('[data-bcr="reportDate"]'), localDateStr()),
      testName: val('[data-bcr="testName"]'),
      doctorName: val('[data-bcr="doctorName"]'),
      hospitalName: val('[data-bcr="hospitalName"]'),
      vitals: {
        hb: parseOptionalNumber(val('[data-bcr="hb"]')),
        tsh: parseOptionalNumber(val('[data-bcr="tsh"]')),
        sugar: parseOptionalNumber(val('[data-bcr="sugar"]')),
        bpSys: parseOptionalNumber(val('[data-bcr="bpSys"]')),
        bpDia: parseOptionalNumber(val('[data-bcr="bpDia"]'))
      },
      medicines,
      findingsSummary: val('[data-bcr="findingsSummary"]'),
      unreadableFields: (st.extracted && st.extracted.unreadableFields) || [],
      confidence: (st.extracted && st.extracted.confidence) || 'medium'
    };
  }

  async function pruneAndLoadMedicalRecords(sb, uid) {
    const cutoff = localDateStr(addDays(new Date(), -MEDICAL_RETENTION_DAYS));
    try {
      const { data: oldRows } = await sb
        .from('medical_records')
        .select('id,file_path')
        .eq('user_id', uid)
        .lt('record_date', cutoff);

      if (Array.isArray(oldRows) && oldRows.length) {
        const paths = oldRows.map((r) => r.file_path).filter(Boolean);
        if (paths.length) {
          try {
            await sb.storage.from(STORAGE_BUCKET).remove(paths);
          } catch (e) { /* continue deleting expired DB rows */ }
        }
        await sb
          .from('medical_records')
          .delete()
          .eq('user_id', uid)
          .lt('record_date', cutoff);
      }
    } catch (e) {
      // Non-fatal; proceed to fetch current records
    }

    const { data, error } = await sb
      .from('medical_records')
      .select('id,record_date,record_type,title,doctor_name,hospital_name,extracted_data,file_path,verified_by_user,created_at')
      .eq('user_id', uid)
      .gte('record_date', cutoff)
      .order('record_date', { ascending: false })
      .order('created_at', { ascending: false });

    if (error) throw error;
    return Array.isArray(data) ? data : [];
  }

  function renderReportScanner(containerId, getCtx) {
    const el = document.getElementById(containerId);
    if (!el) return;

    const ctx = safeCtx(getCtx);
    const sb = ctx.supabaseClient || null;
    const user = ctx.sessionUser || null;
    const signedIn = Boolean(sb && user && user.id);

    if (!scannerState[containerId]) {
      scannerState[containerId] = {
        compressed: null,
        extracted: null,
        apiNotice: '',
        statusMsg: '',
        statusType: 'info',
        busy: false,
        signedIn,
        loadingHistory: false,
        historyError: '',
        records: [],
        previewUrl: '',
        previewTitle: ''
      };
    }
    const st = scannerState[containerId];
    st.signedIn = signedIn;

    function paint() {
      const target = document.getElementById(containerId);
      if (!target) return;

      const statusColor = st.statusType === 'error' ? '#B71C1C' : st.statusType === 'ok' ? '#1E7E34' : 'var(--plum)';
      const previewBoxHtml = st.previewUrl
        ? '<div style="margin-top:10px;background:#fff;border:1px solid var(--border);border-radius:12px;padding:10px;">'
          + '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">'
          + '<strong style="font-size:12px;color:var(--plum);">' + escapeHtml(st.previewTitle || 'Report Photo') + ' (link expires in 5 min)</strong>'
          + '<button type="button" class="btn xs sec" data-bcr-preview-close>Close</button>'
          + '</div>'
          + '<img src="' + escapeHtml(st.previewUrl) + '" alt="Saved medical report" style="max-width:100%;max-height:360px;border-radius:8px;display:block;margin:0 auto;">'
          + '</div>'
        : '';

      target.innerHTML = (
        '<div class="card">'
        + '<div class="ct">📸 Scan Lab Report / Prescription</div>'
        + '<p class="hint" style="margin-bottom:8px;"><em>AI extraction can make mistakes — always verify against the original report.</em></p>'
        + '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">'
        + '<input type="file" accept="image/*" capture="environment" data-bcr-file style="flex:1;min-width:180px;">'
        + '<button type="button" class="btn xs sec" data-bcr-manual>+ Manual Entry</button>'
        + '</div>'
        + (st.busy ? '<div style="margin-top:8px;font-size:12px;color:var(--rose);font-weight:600;">Processing… please wait.</div>' : '')
        + (st.statusMsg ? '<div style="margin-top:8px;font-size:12px;font-weight:600;color:' + statusColor + ';">' + escapeHtml(st.statusMsg) + '</div>' : '')
        + renderConfirmationPanelHtml(st)
        + previewBoxHtml
        + '<div style="margin-top:14px;border-top:1px dashed var(--border);padding-top:12px;">'
        + '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">'
        + '<label style="margin:0;">400-Day Medical Records History</label>'
        + (st.signedIn ? '<button type="button" class="btn xs sec" data-bcr-refresh>Refresh</button>' : '')
        + '</div>'
        + renderHistoryListHtml(st)
        + '</div>'
        + '</div>'
      );

      bindEvents(target);
    }

    function bindEvents(target) {
      const fileInput = target.querySelector('[data-bcr-file]');
      if (fileInput) {
        fileInput.addEventListener('change', async (ev) => {
          const file = ev.target.files && ev.target.files[0];
          if (!file) return;
          st.busy = true;
          st.statusMsg = 'Compressing photo & scanning report…';
          st.statusType = 'info';
          st.apiNotice = '';
          paint();
          try {
            const compressed = await compressImageToJpeg(file, 1400, 0.75);
            st.compressed = compressed;
            const liveCtx = safeCtx(getCtx);
            const result = await parseReportImage(compressed, liveCtx);
            if (result.fallback) {
              st.extracted = normalizeExtracted({ reportDate: localDateStr(), confidence: 'low' });
              st.apiNotice = result.error || 'AI extraction unavailable — please fill fields manually.';
              st.statusMsg = 'Photo ready. Please fill & verify details before saving.';
              st.statusType = 'info';
            } else {
              st.extracted = result.extracted;
              st.apiNotice = '';
              st.statusMsg = 'Extraction complete! Review and verify every field before clicking Confirm & Save.';
              st.statusType = 'ok';
            }
          } catch (e) {
            st.statusMsg = e && e.message ? e.message : 'Failed to process image.';
            st.statusType = 'error';
          } finally {
            st.busy = false;
            paint();
          }
        });
      }

      const manualBtn = target.querySelector('[data-bcr-manual]');
      if (manualBtn) {
        manualBtn.addEventListener('click', () => {
          st.compressed = null;
          st.extracted = normalizeExtracted({ reportDate: localDateStr(), confidence: 'high' });
          st.apiNotice = '';
          st.statusMsg = 'Enter your medical record details below and click Confirm & Save.';
          st.statusType = 'info';
          paint();
        });
      }

      const addMedBtn = target.querySelector('[data-bcr-med-add]');
      if (addMedBtn) {
        addMedBtn.addEventListener('click', () => {
          st.extracted = readEditedForm(target, st);
          st.extracted.medicines.push({ name: '', dose: '', frequency: '', duration: '' });
          paint();
        });
      }

      target.querySelectorAll('[data-bcr-med-del]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = parseInt(btn.getAttribute('data-bcr-med-del'), 10);
          st.extracted = readEditedForm(target, st);
          if (Number.isFinite(idx)) st.extracted.medicines.splice(idx, 1);
          paint();
        });
      });

      const cancelBtn = target.querySelector('[data-bcr-cancel]');
      if (cancelBtn) {
        cancelBtn.addEventListener('click', () => {
          st.compressed = null;
          st.extracted = null;
          st.apiNotice = '';
          st.statusMsg = '';
          paint();
        });
      }

      const confirmBtn = target.querySelector('[data-bcr-confirm]');
      if (confirmBtn) {
        confirmBtn.addEventListener('click', async () => {
          const liveCtx = safeCtx(getCtx);
          const liveSb = liveCtx.supabaseClient || null;
          const liveUser = liveCtx.sessionUser || null;
          const edited = readEditedForm(target, st);
          const appendLabs = Boolean(target.querySelector('[data-bcr="appendLabs"]')?.checked);
          const appendMeds = Boolean(target.querySelector('[data-bcr="appendMeds"]')?.checked);

          st.busy = true;
          st.statusMsg = 'Saving verified medical record…';
          st.statusType = 'info';
          paint();

          let storageWarning = '';
          let filePath = null;
          let savedToCloud = false;

          if (liveSb && liveUser && liveUser.id) {
            // 1. Upload JPEG to private bucket if photo attached (graceful fallback on failure)
            if (st.compressed && st.compressed.blob) {
              const path = liveUser.id + '/' + genUuid() + '.jpg';
              try {
                const upRes = await liveSb.storage
                  .from(STORAGE_BUCKET)
                  .upload(path, st.compressed.blob, {
                    contentType: 'image/jpeg',
                    upsert: false
                  });
                if (upRes && upRes.error) {
                  storageWarning = ' (Photo upload skipped: storage bucket unavailable)';
                } else {
                  filePath = path;
                }
              } catch (e) {
                storageWarning = ' (Photo upload skipped: storage unavailable)';
              }
            }

            // 2. Insert structured row into medical_records
            try {
              const { error: insErr } = await liveSb.from('medical_records').insert({
                user_id: liveUser.id,
                record_date: edited.reportDate,
                record_type: edited.recordType,
                title: edited.testName || (edited.recordType.charAt(0).toUpperCase() + edited.recordType.slice(1) + ' Record'),
                doctor_name: edited.doctorName || null,
                hospital_name: edited.hospitalName || null,
                extracted_data: {
                  vitals: edited.vitals,
                  medicines: edited.medicines,
                  findingsSummary: edited.findingsSummary,
                  confidence: edited.confidence,
                  unreadableFields: edited.unreadableFields
                },
                file_path: filePath,
                verified_by_user: true
              });
              if (insErr) throw insErr;
              savedToCloud = true;
            } catch (e) {
              st.busy = false;
              st.statusMsg = 'Could not save to cloud medical records: ' + (e && e.message ? e.message : 'database error');
              st.statusType = 'error';
              paint();
              return;
            }
          }

          // 3. Optional: append vitals to bc_labs ({ date, hb, tsh, sugar, sys, dia })
          let labsAdded = false;
          if (appendLabs) {
            const v = edited.vitals;
            const hasVital =
              v.hb !== null || v.tsh !== null || v.sugar !== null || (v.bpSys !== null && v.bpDia !== null);
            if (hasVital) {
              const labs = readJson(LABS_KEY, []);
              const list = Array.isArray(labs) ? labs : [];
              list.unshift({
                date: edited.reportDate,
                hb: v.hb,
                tsh: v.tsh,
                sugar: v.sugar,
                sys: v.bpSys,
                dia: v.bpDia
              });
              writeJson(LABS_KEY, list.slice(0, 30));
              labsAdded = true;
            }
          }

          // 4. Optional: append medicines to bc_meds
          let medsAddedCount = 0;
          if (appendMeds && edited.medicines.length) {
            const existing = readJson(MEDS_KEY, []);
            const medList = Array.isArray(existing) ? existing : [];
            const baseId = Date.now();
            edited.medicines.forEach((m, i) => {
              if (!m.name) return;
              const freqKey = mapFreqKey(m.frequency);
              const noteParts = [];
              if (m.dose) noteParts.push(m.dose);
              if (m.duration) noteParts.push(m.duration);
              medList.push({
                id: baseId + i,
                name: m.name,
                doc: edited.doctorName || '',
                place: edited.hospitalName || '',
                freq: freqLabelFromKey(freqKey, m.frequency),
                freqKey,
                times: defaultTimesForFreq(freqKey),
                notes: noteParts.join(' · ')
              });
              medsAddedCount += 1;
            });
            writeJson(MEDS_KEY, medList);
          }

          st.busy = false;
          st.compressed = null;
          st.extracted = null;
          st.apiNotice = '';

          const extras = [];
          if (labsAdded) extras.push('vitals added to Labs');
          if (medsAddedCount) extras.push(medsAddedCount + ' med(s) added');

          if (savedToCloud) {
            st.statusMsg = 'Saved verified record to your 400-day history!' + (extras.length ? ' (' + extras.join(', ') + ')' : '') + storageWarning;
            st.statusType = 'ok';
            await refreshHistory(liveSb, liveUser.id);
          } else if (extras.length) {
            st.statusMsg = 'Saved locally (' + extras.join(', ') + '). Sign in to back up photos & full history for 400 days.';
            st.statusType = 'ok';
          } else {
            st.statusMsg = 'Sign in to save records to your 400-day cloud history.';
            st.statusType = 'info';
          }

          if (typeof liveCtx.onDataChanged === 'function') {
            try { liveCtx.onDataChanged(); } catch (e) { /* ignore callback error */ }
          }
          paint();
        });
      }

      const refreshBtn = target.querySelector('[data-bcr-refresh]');
      if (refreshBtn) {
        refreshBtn.addEventListener('click', () => {
          const liveCtx = safeCtx(getCtx);
          if (liveCtx.supabaseClient && liveCtx.sessionUser && liveCtx.sessionUser.id) {
            refreshHistory(liveCtx.supabaseClient, liveCtx.sessionUser.id);
          }
        });
      }

      const previewCloseBtn = target.querySelector('[data-bcr-preview-close]');
      if (previewCloseBtn) {
        previewCloseBtn.addEventListener('click', () => {
          st.previewUrl = '';
          st.previewTitle = '';
          paint();
        });
      }

      target.querySelectorAll('[data-bcr-view]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const liveCtx = safeCtx(getCtx);
          const liveSb = liveCtx.supabaseClient;
          const filePath = btn.getAttribute('data-bcr-path');
          if (!liveSb || !filePath) return;
          st.statusMsg = 'Generating secure preview link…';
          st.statusType = 'info';
          paint();
          try {
            const { data, error } = await liveSb.storage
              .from(STORAGE_BUCKET)
              .createSignedUrl(filePath, 300);
            if (error || !data || !data.signedUrl) {
              throw error || new Error('Signed URL unavailable');
            }
            st.previewUrl = data.signedUrl;
            st.previewTitle = 'Medical Report Photo';
            st.statusMsg = '';
          } catch (e) {
            st.statusMsg = 'Could not load photo preview.';
            st.statusType = 'error';
          }
          paint();
        });
      });

      target.querySelectorAll('[data-bcr-del]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const liveCtx = safeCtx(getCtx);
          const liveSb = liveCtx.supabaseClient;
          const liveUser = liveCtx.sessionUser;
          const id = btn.getAttribute('data-bcr-del');
          const filePath = btn.getAttribute('data-bcr-path');
          if (!liveSb || !liveUser || !liveUser.id || !id) return;
          if (!global.confirm || !global.confirm('Delete this medical record permanently?')) return;
          try {
            if (filePath) {
              try {
                await liveSb.storage.from(STORAGE_BUCKET).remove([filePath]);
              } catch (e) { /* continue deleting row */ }
            }
            const { error } = await liveSb
              .from('medical_records')
              .delete()
              .eq('id', id)
              .eq('user_id', liveUser.id);
            if (error) throw error;
            st.previewUrl = '';
            st.statusMsg = 'Medical record deleted.';
            st.statusType = 'ok';
            await refreshHistory(liveSb, liveUser.id);
          } catch (e) {
            st.statusMsg = 'Could not delete record.';
            st.statusType = 'error';
            paint();
          }
        });
      });
    }

    async function refreshHistory(client, uid) {
      st.loadingHistory = true;
      st.historyError = '';
      paint();
      try {
        st.records = await pruneAndLoadMedicalRecords(client, uid);
      } catch (e) {
        st.historyError = 'Could not load medical records (ensure supabase_setup.sql is applied).';
      } finally {
        st.loadingHistory = false;
        paint();
      }
    }

    paint();
    if (signedIn) {
      refreshHistory(sb, user.id);
    }
  }

  /* ── 3. Period Logs (60-day / 2-month retention) ── */
  function normalizePeriodEntry(e) {
    if (!e || typeof e !== 'object' || !e.start_date) return null;
    const startDate = normalizeDateStr(e.start_date, '');
    if (!startDate) return null;
    const cl = parseInt(e.cycle_length, 10);
    const pd = parseInt(e.period_days, 10);
    return {
      start_date: startDate,
      end_date: e.end_date ? normalizeDateStr(e.end_date, '') : null,
      cycle_length: Number.isFinite(cl) && cl > 0 ? cl : 28,
      period_days: Number.isFinite(pd) && pd > 0 ? pd : 5,
      flow: e.flow ? String(e.flow).trim() : '',
      notes: e.notes ? String(e.notes).trim() : ''
    };
  }

  function pruneAndSortPeriods(list, cutoff60) {
    const byDate = {};
    (Array.isArray(list) ? list : []).forEach((item) => {
      const norm = normalizePeriodEntry(item);
      if (norm && norm.start_date >= cutoff60) {
        byDate[norm.start_date] = norm;
      }
    });
    return Object.values(byDate).sort((a, b) => (a.start_date < b.start_date ? 1 : a.start_date > b.start_date ? -1 : 0));
  }

  function paintPeriodList(containerId, rows, cutoff60, syncNote) {
    const el = document.getElementById(containerId);
    if (!el) return;

    const itemsHtml = rows.length
      ? rows
          .map((r) => (
            '<div style="background:rgba(255,255,255,.82);border:1px solid var(--border);border-radius:12px;padding:9px 12px;margin-bottom:6px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">'
            + '<div>'
            + '<strong style="font-size:12px;color:var(--plum);">🩸 ' + escapeHtml(r.start_date) + '</strong>'
            + '<div style="font-size:11px;color:var(--muted);">Cycle: ' + escapeHtml(r.cycle_length) + ' days · Period: ' + escapeHtml(r.period_days) + ' days'
            + (r.flow ? ' · Flow: ' + escapeHtml(r.flow) : '')
            + '</div>'
            + (r.notes ? '<div style="font-size:11px;color:#4a3544;margin-top:2px;">' + escapeHtml(r.notes) + '</div>' : '')
            + '</div>'
            + '<span style="font-size:10px;font-weight:700;padding:2px 8px;border-radius:999px;background:rgba(232,96,138,.14);color:var(--rose);">Saved</span>'
            + '</div>'
          ))
          .join('')
      : '<div class="hint" style="margin:0;">No period records saved in the last 2 months yet.</div>';

    el.innerHTML = (
      '<div class="card" style="margin-top:12px;">'
      + '<div class="ct">📅 Last 2 Months Period Records</div>'
      + '<p class="hint" style="margin-bottom:8px;">Automatically keeps the last 60 days (since ' + escapeHtml(cutoff60) + ').'
      + (syncNote ? ' · ' + escapeHtml(syncNote) : '') + '</p>'
      + itemsHtml
      + '</div>'
    );
  }

  async function saveAndRenderPeriodLogs(containerId, entry, getCtx) {
    const cutoff60 = localDateStr(addDays(new Date(), -PERIOD_RETENTION_DAYS));
    const localRaw = readJson(PERIOD_HIST_KEY, []);
    let rows = pruneAndSortPeriods(localRaw, cutoff60);

    const newEntry = entry ? normalizePeriodEntry(entry) : null;
    if (newEntry) {
      try {
        global.localStorage.setItem(LP_KEY, newEntry.start_date);
      } catch (e) { /* ignore storage quota error */ }
      rows = pruneAndSortPeriods([newEntry].concat(rows), cutoff60);
    }
    writeJson(PERIOD_HIST_KEY, rows);

    // Paint immediately from local cache
    paintPeriodList(containerId, rows, cutoff60, 'Local');

    const ctx = safeCtx(getCtx);
    const sb = ctx.supabaseClient || null;
    const user = ctx.sessionUser || null;
    if (!sb || !user || !user.id) return rows;

    try {
      // Prune rows older than 60 days in Supabase
      await sb
        .from('period_logs')
        .delete()
        .eq('user_id', user.id)
        .lt('start_date', cutoff60);

      // Upsert new entry if provided and within 60-day window
      if (newEntry && newEntry.start_date >= cutoff60) {
        await sb.from('period_logs').upsert(
          {
            user_id: user.id,
            start_date: newEntry.start_date,
            end_date: newEntry.end_date || null,
            cycle_length: newEntry.cycle_length,
            period_days: newEntry.period_days,
            flow: newEntry.flow || null,
            notes: newEntry.notes || null
          },
          { onConflict: 'user_id,start_date' }
        );
      }

      const { data, error } = await sb
        .from('period_logs')
        .select('start_date,end_date,cycle_length,period_days,flow,notes')
        .eq('user_id', user.id)
        .gte('start_date', cutoff60)
        .order('start_date', { ascending: false });

      if (!error && Array.isArray(data)) {
        rows = pruneAndSortPeriods(rows.concat(data), cutoff60);
        writeJson(PERIOD_HIST_KEY, rows);
        paintPeriodList(containerId, rows, cutoff60, 'Synced to cloud');
      }
    } catch (e) {
      paintPeriodList(containerId, rows, cutoff60, 'Local backup');
    }
    return rows;
  }

  /* ── 4. Sync Health Logs (localStorage <-> medical_info.health_logs jsonb) ── */
  async function syncHealthLogsToSupabase(supabaseClient, sessionUser) {
    if (!supabaseClient || !sessionUser || !sessionUser.id) {
      return { ok: false, skipped: true };
    }
    const payload = {};
    HEALTH_LOG_KEYS.forEach((key) => {
      try {
        const raw = global.localStorage.getItem(key);
        if (raw === null || raw === undefined || raw === '') return;
        try {
          payload[key] = JSON.parse(raw);
        } catch (e) {
          payload[key] = raw;
        }
      } catch (e) { /* ignore storage error */ }
    });

    try {
      const { error } = await supabaseClient
        .from('medical_info')
        .upsert(
          {
            user_id: sessionUser.id,
            health_logs: payload,
            updated_at: new Date().toISOString()
          },
          { onConflict: 'user_id' }
        );
      if (error) {
        if (isMissingColumnError(error)) {
          return { ok: false, skipped: true, reason: 'health_logs column not migrated yet' };
        }
        throw error;
      }
      return { ok: true, count: Object.keys(payload).length };
    } catch (e) {
      return { ok: false, error: e && e.message ? e.message : String(e) };
    }
  }

  async function loadHealthLogsFromSupabase(supabaseClient, sessionUser) {
    if (!supabaseClient || !sessionUser || !sessionUser.id) {
      return { ok: false, skipped: true };
    }
    try {
      const { data, error } = await supabaseClient
        .from('medical_info')
        .select('health_logs')
        .eq('user_id', sessionUser.id)
        .maybeSingle();

      if (error) {
        if (isMissingColumnError(error)) {
          return { ok: false, skipped: true, reason: 'health_logs column not migrated yet' };
        }
        throw error;
      }

      const logs = data && data.health_logs && typeof data.health_logs === 'object' ? data.health_logs : null;
      if (!logs) return { ok: true, restored: 0 };

      let restored = 0;
      HEALTH_LOG_KEYS.forEach((key) => {
        if (!Object.prototype.hasOwnProperty.call(logs, key)) return;
        const val = logs[key];
        if (val === null || val === undefined) return;
        try {
          const serialized = typeof val === 'string' ? val : JSON.stringify(val);
          global.localStorage.setItem(key, serialized);
          restored += 1;
        } catch (e) { /* ignore storage error */ }
      });

      return { ok: true, restored };
    } catch (e) {
      return { ok: false, error: e && e.message ? e.message : String(e) };
    }
  }

  global.BloomCareRecords = {
    escapeHtml,
    localDateStr,
    compressImageToJpeg,
    renderReportScanner,
    saveAndRenderPeriodLogs,
    syncHealthLogsToSupabase,
    loadHealthLogsFromSupabase
  };
})(typeof window !== 'undefined' ? window : this);
