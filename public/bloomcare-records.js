(function (global) {
  'use strict';

  const STORAGE_BUCKET = 'medical-files';
  const MEDICAL_RETENTION_DAYS = 400; // 400 days (low egress)
  const PERIOD_RETENTION_DAYS = 60;   // 2 months
  const PERIOD_HIST_KEY = 'bc_period_hist';
  const MEDICAL_RECORDS_KEY = 'bc_medical_records';
  const MAX_LOCAL_THUMBS = 25;
  const LP_KEY = 'bc_lp';
  const HEALTH_LOG_KEYS = [
    'bc_labs',
    'bc_symptoms',
    'bc_weights',
    'bc_med_taken',
    'bc_water_rem',
    'bc_med_rem',
    'bc_preg_week',
    'bc_maternity_checks',
    'bc_streak',
    'bc_kicks',
    'bc_contractions',
    'bc_feeds',
    'bc_wg'
  ];

  // Ephemeral in-memory state per gallery container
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

  function normalizeDateStr(val, fallback) {
    if (typeof val === 'string') {
      const m = /^(\d{4}-\d{2}-\d{2})/.exec(val.trim());
      if (m) return m[1];
    }
    return fallback || localDateStr();
  }

  function normalizeRecordType(val) {
    return String(val || '').toLowerCase() === 'prescription' ? 'prescription' : 'lab';
  }

  function recordTypeLabel(val) {
    return normalizeRecordType(val) === 'prescription' ? 'Prescription' : 'Lab Report';
  }

  function isMissingColumnError(err) {
    if (!err) return false;
    const msg = String(err.message || err.details || err.hint || '').toLowerCase();
    const code = String(err.code || '').toUpperCase();
    return code === '42703' || code === 'PGRST204' || (msg.includes('health_logs') && (msg.includes('column') || msg.includes('schema cache')));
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

  function createThumbnailDataUrl(dataUrl, maxEdge = 360, quality = 0.65) {
    return new Promise((resolve) => {
      if (!dataUrl || typeof dataUrl !== 'string') {
        resolve('');
        return;
      }
      try {
        const img = new Image();
        img.onerror = () => resolve('');
        img.onload = () => {
          try {
            let w = img.naturalWidth || img.width;
            let h = img.naturalHeight || img.height;
            if (!w || !h) {
              resolve('');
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
              resolve('');
              return;
            }
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            resolve(canvas.toDataURL('image/jpeg', quality));
          } catch (e) {
            resolve('');
          }
        };
        img.src = dataUrl;
      } catch (e) {
        resolve('');
      }
    });
  }

  /* ── 2. Prescription & Lab Report Photo Gallery (400-Day Retention) ── */
  function sortRecordsDesc(list) {
    return (Array.isArray(list) ? list : []).slice().sort((a, b) => {
      const da = String((a && a.record_date) || '');
      const db = String((b && b.record_date) || '');
      if (da !== db) return da < db ? 1 : -1;
      const ca = String((a && a.created_at) || '');
      const cb = String((b && b.created_at) || '');
      if (ca !== cb) return ca < cb ? 1 : -1;
      return 0;
    });
  }

  function pruneRecordsByDays(list, days) {
    const cutoff = localDateStr(addDays(new Date(), -days));
    return sortRecordsDesc(
      (Array.isArray(list) ? list : []).filter(
        (r) => r && typeof r === 'object' && normalizeDateStr(r.record_date, '') >= cutoff
      )
    );
  }

  function toMinimalRecord(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const id = raw.id ? String(raw.id) : '';
    if (!id) return null;
    const recType = normalizeRecordType(raw.record_type || raw.recordType);
    const title = String(raw.title || '').trim() || recordTypeLabel(recType);
    return {
      id,
      record_date: normalizeDateStr(raw.record_date || raw.date, localDateStr()),
      record_type: recType,
      title,
      file_path: raw.file_path || null,
      thumb_data_url: typeof raw.thumb_data_url === 'string' ? raw.thumb_data_url : '',
      sync_status: raw.sync_status === 'cloud' ? 'cloud' : 'local',
      created_at: raw.created_at || new Date().toISOString()
    };
  }

  function loadLocalRecords() {
    const raw = readJson(MEDICAL_RECORDS_KEY, []);
    if (!Array.isArray(raw)) return [];
    const cleaned = raw.map(toMinimalRecord).filter(Boolean);
    return pruneRecordsByDays(cleaned, MEDICAL_RETENTION_DAYS);
  }

  // Returns { saved: boolean, quotaWarning: string }
  function saveLocalRecords(list) {
    const pruned = pruneRecordsByDays(
      (Array.isArray(list) ? list : []).map(toMinimalRecord).filter(Boolean),
      MEDICAL_RETENTION_DAYS
    );
    const seen = new Set();
    const deduped = [];
    pruned.forEach((r) => {
      if (seen.has(r.id)) return;
      seen.add(r.id);
      deduped.push(r);
    });

    let working = deduped.map((r, idx) => {
      if (idx >= MAX_LOCAL_THUMBS && r.thumb_data_url) {
        return Object.assign({}, r, { thumb_data_url: '' });
      }
      return r;
    });

    if (writeJson(MEDICAL_RECORDS_KEY, working)) {
      return { saved: true, quotaWarning: '' };
    }

    // QuotaExceededError fallback: strip thumbnails from oldest records progressively
    for (let i = working.length - 1; i >= 0; i--) {
      if (working[i].thumb_data_url) {
        working = working.slice();
        working[i] = Object.assign({}, working[i], { thumb_data_url: '' });
        if (writeJson(MEDICAL_RECORDS_KEY, working)) {
          return {
            saved: true,
            quotaWarning: 'Browser storage is nearly full — older photo thumbnails were cleared to keep your latest photo.'
          };
        }
      }
    }

    return {
      saved: false,
      quotaWarning: 'Browser storage is full — could not cache this photo on this device. Delete old photos or sign in to keep them in the cloud.'
    };
  }

  function mergeRecords(cloudRows, localRows) {
    const byId = new Map();
    (Array.isArray(localRows) ? localRows : []).forEach((lr) => {
      const norm = toMinimalRecord(lr);
      if (norm) byId.set(norm.id, norm);
    });
    (Array.isArray(cloudRows) ? cloudRows : []).forEach((cr) => {
      const norm = toMinimalRecord(cr);
      if (!norm) return;
      const prev = byId.get(norm.id);
      const merged = Object.assign({}, prev || {}, norm, { sync_status: 'cloud' });
      if (!merged.thumb_data_url && prev && prev.thumb_data_url) {
        merged.thumb_data_url = prev.thumb_data_url;
      }
      byId.set(norm.id, merged);
    });
    return pruneRecordsByDays(Array.from(byId.values()), MEDICAL_RETENTION_DAYS);
  }

  function getAnyCachedSignedUrl(filePath) {
    if (!filePath) return '';
    const keys = Object.keys(scannerState);
    for (let i = 0; i < keys.length; i++) {
      const url = getCachedSignedUrl(scannerState[keys[i]], filePath);
      if (url) return url;
    }
    return '';
  }

  function recordToPublicReport(r) {
    const norm = toMinimalRecord(r);
    if (!norm) return null;
    const cachedUrl = norm.file_path ? getAnyCachedSignedUrl(norm.file_path) : '';
    const photoUrl = cachedUrl || norm.thumb_data_url || '';
    return {
      id: norm.id,
      date: norm.record_date,
      recordType: norm.record_type,
      title: norm.title,
      doctorName: '',
      hospitalName: '',
      vitals: {},
      tests: [],
      medicines: [],
      findingsSummary: '',
      rawText: '',
      photoUrl: photoUrl,
      filePath: norm.file_path || '',
      source: norm.sync_status === 'cloud' ? 'cloud' : 'local'
    };
  }

  function getRecentReports(days) {
    const winDays = Number.isFinite(Number(days)) && Number(days) > 0 ? Number(days) : 90;
    const localRows = loadLocalRecords();
    const memRows = [];
    Object.keys(scannerState).forEach((k) => {
      const s = scannerState[k];
      if (s && Array.isArray(s.records)) {
        s.records.forEach((r) => memRows.push(r));
      }
    });
    const merged = mergeRecords(memRows, localRows);
    const cutoff = localDateStr(addDays(new Date(), -winDays));
    return merged
      .filter((r) => r && normalizeDateStr(r.record_date, '') >= cutoff)
      .map(recordToPublicReport)
      .filter(Boolean);
  }

  const SIGNED_URL_TTL_SEC = 3600;
  let activeLightboxCleanup = null;

  function filterPhotoRecords(list) {
    return (Array.isArray(list) ? list : []).filter(
      (r) => r && (r.file_path || r.thumb_data_url)
    );
  }

  function getCachedSignedUrl(st, filePath) {
    if (!filePath || !st || !st.signedUrls) return '';
    const entry = st.signedUrls[filePath];
    if (!entry || !entry.url) return '';
    if (entry.expiresAt && entry.expiresAt <= Date.now()) {
      delete st.signedUrls[filePath];
      return '';
    }
    return entry.url;
  }

  function closeLightbox() {
    if (typeof activeLightboxCleanup === 'function') {
      const fn = activeLightboxCleanup;
      activeLightboxCleanup = null;
      fn();
    }
    const existing = global.document && global.document.getElementById('bcr-lightbox-overlay');
    if (existing && existing.parentNode) {
      existing.parentNode.removeChild(existing);
    }
  }

  function openLightbox(opts) {
    if (!global.document || !global.document.body) return;
    closeLightbox();

    const url = opts && opts.url ? String(opts.url) : '';
    const title = opts && opts.title ? String(opts.title) : 'Saved Photo';
    const onDelete = opts && typeof opts.onDelete === 'function' ? opts.onDelete : null;
    if (!url) return;

    const prevOverflow = global.document.body.style.overflow;
    global.document.body.style.overflow = 'hidden';

    const overlay = global.document.createElement('div');
    overlay.id = 'bcr-lightbox-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', title);
    overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(18,10,16,.93);display:flex;flex-direction:column;padding:12px;box-sizing:border-box;';

    overlay.innerHTML = (
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:4px 4px 10px;color:#fff;flex-shrink:0;flex-wrap:wrap;">'
      + '<div style="font-size:13px;font-weight:600;min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">'
      + escapeHtml(title)
      + '</div>'
      + '<div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">'
      + '<a href="' + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer" '
      + 'style="color:#fff;background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.32);border-radius:8px;padding:7px 11px;font-size:12px;font-weight:600;text-decoration:none;white-space:nowrap;">Open Full Size</a>'
      + (onDelete
        ? '<button type="button" data-bcr-lb-del '
          + 'style="color:#fff;background:#C62828;border:1px solid #EF9A9A;border-radius:8px;padding:7px 11px;font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap;">🗑️ Delete</button>'
        : '')
      + '<button type="button" data-bcr-lb-close aria-label="Close" title="Close" '
      + 'style="width:38px;height:38px;border-radius:999px;border:1px solid rgba(255,255,255,.45);background:rgba(255,255,255,.18);color:#fff;font-size:24px;line-height:1;display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0;">&times;</button>'
      + '</div>'
      + '</div>'
      + '<div data-bcr-lb-backdrop style="flex:1;min-height:0;display:flex;align-items:center;justify-content:center;overflow:auto;">'
      + '<img src="' + escapeHtml(url) + '" alt="' + escapeHtml(title) + '" '
      + 'style="max-width:100%;max-height:100%;object-fit:contain;border-radius:8px;box-shadow:0 8px 32px rgba(0,0,0,.45);">'
      + '</div>'
    );

    const onKeyDown = (ev) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        closeLightbox();
      }
    };

    activeLightboxCleanup = () => {
      global.document.removeEventListener('keydown', onKeyDown);
      global.document.body.style.overflow = prevOverflow;
    };

    global.document.addEventListener('keydown', onKeyDown);

    const closeBtn = overlay.querySelector('[data-bcr-lb-close]');
    if (closeBtn) {
      closeBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        closeLightbox();
      });
    }

    const backdrop = overlay.querySelector('[data-bcr-lb-backdrop]');
    if (backdrop) {
      backdrop.addEventListener('click', (ev) => {
        if (ev.target === backdrop) {
          closeLightbox();
        }
      });
    }

    const delBtn = overlay.querySelector('[data-bcr-lb-del]');
    if (delBtn && onDelete) {
      delBtn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        const deleted = await onDelete();
        if (deleted) closeLightbox();
      });
    }

    global.document.body.appendChild(overlay);
    if (closeBtn && typeof closeBtn.focus === 'function') {
      try { closeBtn.focus(); } catch (e) { /* ignore focus errors */ }
    }
  }

  function renderGalleryHtml(st) {
    const rows = filterPhotoRecords(st.records);
    const parts = [];

    if (st.loadingHistory && !rows.length) {
      return '<div class="hint" style="margin:6px 0 0;">Loading saved photos…</div>';
    }
    if (st.loadingHistory && rows.length) {
      parts.push('<div class="hint" style="margin:0 0 6px;">Syncing with cloud… showing saved photos below.</div>');
    }
    if (st.historyError) {
      parts.push(
        '<div style="font-size:12px;color:#8A5A00;background:#FFF8E1;border:1px solid #F0C36D;border-radius:8px;padding:6px 8px;margin-bottom:8px;">'
        + escapeHtml(st.historyError)
        + '</div>'
      );
    }
    if (!rows.length) {
      parts.push(
        '<div class="hint" style="margin:6px 0 0;">No photos saved yet. Choose Lab Report or Prescription and upload a picture above (kept for 400 days).</div>'
      );
      return parts.join('');
    }

    const cards = rows
      .map((r) => {
        const isCloud = r.sync_status === 'cloud';
        const typeLabel = recordTypeLabel(r.record_type);
        const typeBg = r.record_type === 'prescription' ? 'rgba(124,77,110,.12)' : 'rgba(232,96,138,.14)';
        const typeColor = r.record_type === 'prescription' ? 'var(--plum)' : 'var(--rose)';
        const syncBadge = isCloud
          ? '<span style="font-size:10px;font-weight:600;padding:1px 6px;border-radius:999px;background:#E8F5E9;color:#1E7E34;">Synced</span>'
          : '<span style="font-size:10px;font-weight:600;padding:1px 6px;border-radius:999px;background:#F3E5F5;color:var(--plum);">Local</span>';

        const cachedSigned = r.file_path ? getCachedSignedUrl(st, r.file_path) : '';
        const imgSrc = r.thumb_data_url || cachedSigned;
        const isLoadingImg = Boolean(!imgSrc && r.file_path && st.signedUrlLoading && st.signedUrlLoading[r.file_path]);
        const hasImgErr = Boolean(!imgSrc && r.file_path && st.signedUrlErrors && st.signedUrlErrors[r.file_path]);

        let thumbHtml;
        if (imgSrc) {
          thumbHtml = '<img src="' + escapeHtml(imgSrc) + '" alt="' + escapeHtml(r.title || typeLabel) + '" '
            + 'data-bcr-view="' + escapeHtml(r.id) + '" data-bcr-path="' + escapeHtml(r.file_path || '') + '" '
            + 'style="width:100%;height:120px;object-fit:cover;border-radius:8px;border:1px solid var(--border);cursor:pointer;display:block;background:#faf6f8;">';
        } else if (hasImgErr) {
          thumbHtml = '<div style="width:100%;height:120px;border-radius:8px;border:1px dashed #E57373;background:#FFF5F5;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#B71C1C;font-size:11px;text-align:center;padding:6px;gap:4px;">'
            + '<span>Photo unavailable</span>'
            + '</div>';
        } else {
          thumbHtml = '<div style="width:100%;height:120px;border-radius:8px;border:1px solid var(--border);background:#faf6f8;display:flex;align-items:center;justify-content:center;color:var(--muted);font-size:11px;">'
            + (isLoadingImg ? 'Loading photo…' : 'Loading…')
            + '</div>';
        }

        const canView = Boolean(imgSrc || (r.file_path && !hasImgErr));

        return (
          '<div style="background:rgba(255,255,255,.88);border:1px solid var(--border);border-radius:12px;padding:8px;display:flex;flex-direction:column;gap:6px;">'
          + thumbHtml
          + '<div style="display:flex;align-items:center;justify-content:space-between;gap:4px;flex-wrap:wrap;">'
          + '<span style="font-size:10px;font-weight:700;padding:2px 7px;border-radius:999px;background:' + typeBg + ';color:' + typeColor + ';">' + escapeHtml(typeLabel) + '</span>'
          + syncBadge
          + '</div>'
          + '<div style="font-size:11px;font-weight:600;color:var(--plum);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="' + escapeHtml(r.title || typeLabel) + '">'
          + escapeHtml(r.title || typeLabel)
          + '</div>'
          + '<div style="font-size:10px;color:var(--muted);">📅 ' + escapeHtml(r.record_date || '') + '</div>'
          + '<div style="display:flex;gap:5px;margin-top:auto;">'
          + (canView
            ? '<button type="button" class="btn xs sec" style="flex:1;" data-bcr-view="' + escapeHtml(r.id) + '" data-bcr-path="' + escapeHtml(r.file_path || '') + '">View</button>'
            : '')
          + '<button type="button" class="btn xs sec" style="flex:1;color:#B71C1C;border-color:rgba(183,28,28,.35);" data-bcr-del="' + escapeHtml(r.id) + '" data-bcr-path="' + escapeHtml(r.file_path || '') + '">🗑️ Delete</button>'
          + '</div>'
          + '</div>'
        );
      })
      .join('');

    parts.push(
      '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;">'
      + cards
      + '</div>'
    );
    return parts.join('');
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
      .select('id,record_date,record_type,title,file_path,created_at')
      .eq('user_id', uid)
      .gte('record_date', cutoff)
      .order('record_date', { ascending: false })
      .order('created_at', { ascending: false });

    if (error) throw error;
    return Array.isArray(data) ? data : [];
  }

  async function savePhotoRecord(opts) {
    const {
      recordType,
      recordDate,
      title,
      compressed,
      thumbDataUrl,
      liveSb,
      liveUser
    } = opts;

    const recordId = genUuid();
    const createdAt = new Date().toISOString();
    const normType = normalizeRecordType(recordType);
    const normDate = normalizeDateStr(recordDate, localDateStr());
    const finalTitle = String(title || '').trim() || recordTypeLabel(normType);

    let filePath = null;
    let storageWarning = '';
    let cloudWarning = '';
    let savedToCloud = false;

    if (liveSb && liveUser && liveUser.id) {
      // 1. Upload JPEG to private Supabase Storage bucket
      if (compressed && compressed.blob) {
        const path = liveUser.id + '/' + genUuid() + '.jpg';
        try {
          const upRes = await liveSb.storage
            .from(STORAGE_BUCKET)
            .upload(path, compressed.blob, {
              contentType: 'image/jpeg',
              upsert: false
            });
          if (upRes && upRes.error) {
            storageWarning = ' (Cloud photo upload skipped: storage bucket unavailable)';
          } else {
            filePath = path;
          }
        } catch (e) {
          storageWarning = ' (Cloud photo upload skipped: storage unavailable)';
        }
      }

      // 2. Insert minimal photo metadata row into Supabase medical_records
      try {
        const { error: insErr } = await liveSb.from('medical_records').insert({
          id: recordId,
          user_id: liveUser.id,
          record_date: normDate,
          record_type: normType,
          title: finalTitle,
          extracted_data: {},
          file_path: filePath,
          verified_by_user: true
        });
        if (insErr) throw insErr;
        savedToCloud = true;
      } catch (e) {
        cloudWarning = ' (Saved on this device; cloud sync failed: ' + (e && e.message ? e.message : 'database error') + ')';
      }
    }

    const recordObj = {
      id: recordId,
      record_date: normDate,
      record_type: normType,
      title: finalTitle,
      file_path: filePath,
      thumb_data_url: thumbDataUrl || '',
      sync_status: savedToCloud ? 'cloud' : 'local',
      created_at: createdAt
    };

    const existingLocal = loadLocalRecords();
    const updated = mergeRecords([recordObj], existingLocal);
    const localResult = saveLocalRecords(updated);

    return {
      record: recordObj,
      records: updated,
      savedToCloud,
      storageWarning,
      cloudWarning,
      quotaWarning: localResult.quotaWarning
    };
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
        selectedType: 'lab',
        selectedDate: localDateStr(),
        statusMsg: '',
        statusType: 'info',
        busy: false,
        signedIn,
        loadingHistory: false,
        historyError: '',
        records: loadLocalRecords(),
        signedUrls: {},
        signedUrlLoading: {},
        signedUrlErrors: {}
      };
    }
    const st = scannerState[containerId];
    st.signedIn = signedIn;
    if (!Array.isArray(st.records) || !st.records.length) {
      st.records = loadLocalRecords();
    }
    if (!st.signedUrls) st.signedUrls = {};
    if (!st.signedUrlLoading) st.signedUrlLoading = {};
    if (!st.signedUrlErrors) st.signedUrlErrors = {};

    async function resolveMissingSignedUrls(client) {
      if (!client || !client.storage) return;
      const missingPaths = [];
      const seen = new Set();
      filterPhotoRecords(st.records).forEach((r) => {
        if (!r.file_path || r.thumb_data_url) return;
        const p = String(r.file_path);
        if (seen.has(p)) return;
        if (getCachedSignedUrl(st, p)) return;
        if (st.signedUrlLoading[p] || st.signedUrlErrors[p]) return;
        seen.add(p);
        missingPaths.push(p);
      });
      if (!missingPaths.length) return;

      missingPaths.forEach((p) => { st.signedUrlLoading[p] = true; });
      paint();

      const expiresAt = Date.now() + (SIGNED_URL_TTL_SEC - 120) * 1000;
      await Promise.all(
        missingPaths.map(async (filePath) => {
          try {
            const { data, error } = await client.storage
              .from(STORAGE_BUCKET)
              .createSignedUrl(filePath, SIGNED_URL_TTL_SEC);
            if (error || !data || !data.signedUrl) {
              throw error || new Error('Signed URL unavailable');
            }
            st.signedUrls[filePath] = { url: data.signedUrl, expiresAt };
            delete st.signedUrlErrors[filePath];
          } catch (e) {
            st.signedUrlErrors[filePath] = true;
          } finally {
            delete st.signedUrlLoading[filePath];
          }
        })
      );
      paint();
    }

    async function deleteRecordById(id, filePath) {
      if (!id) return false;
      if (!global.confirm || !global.confirm('Delete this saved photo permanently?')) return false;

      const liveCtx = safeCtx(getCtx);
      const liveSb = liveCtx.supabaseClient;
      const liveUser = liveCtx.sessionUser;
      const rec = (st.records || []).find((r) => String(r.id) === String(id));
      const effectivePath = filePath || (rec && rec.file_path) || '';
      let cloudDelErr = '';

      if (liveSb && liveUser && liveUser.id && rec && rec.sync_status === 'cloud') {
        try {
          if (effectivePath) {
            try {
              await liveSb.storage.from(STORAGE_BUCKET).remove([effectivePath]);
            } catch (e) { /* continue deleting row */ }
          }
          const { error } = await liveSb
            .from('medical_records')
            .delete()
            .eq('id', id)
            .eq('user_id', liveUser.id);
          if (error) throw error;
        } catch (e) {
          cloudDelErr = ' (Removed on this device; cloud delete failed.)';
        }
      }

      if (effectivePath) {
        delete st.signedUrls[effectivePath];
        delete st.signedUrlErrors[effectivePath];
        delete st.signedUrlLoading[effectivePath];
      }

      const remaining = (st.records || []).filter((r) => String(r.id) !== String(id));
      st.records = remaining;
      saveLocalRecords(remaining);
      st.statusMsg = 'Photo deleted.' + cloudDelErr;
      st.statusType = cloudDelErr ? 'warn' : 'ok';

      if (typeof liveCtx.onDataChanged === 'function') {
        try { liveCtx.onDataChanged(); } catch (e) { /* ignore callback error */ }
      }
      paint();
      return true;
    }

    function paint() {
      const target = document.getElementById(containerId);
      if (!target) return;

      const statusColor = st.statusType === 'error'
        ? '#B71C1C'
        : st.statusType === 'warn'
          ? '#8A5A00'
          : st.statusType === 'ok'
            ? '#1E7E34'
            : 'var(--plum)';
      const photoCount = filterPhotoRecords(st.records).length;

      target.innerHTML = (
        '<div class="card">'
        + '<div class="ct">📸 Prescription &amp; Lab Report Photos</div>'
        + '<p class="hint" style="margin-bottom:10px;">Save photos of your prescriptions and lab reports in one place for easy access during doctor visits.</p>'
        + '<div class="row" style="margin-bottom:8px;">'
        + '<div><label>Type</label>'
        + '<select data-bcr-type>'
        + '<option value="lab"' + (st.selectedType === 'lab' ? ' selected' : '') + '>Lab Report</option>'
        + '<option value="prescription"' + (st.selectedType === 'prescription' ? ' selected' : '') + '>Prescription</option>'
        + '</select></div>'
        + '<div><label>Date</label>'
        + '<input type="date" data-bcr-date value="' + escapeHtml(st.selectedDate || localDateStr()) + '"></div>'
        + '</div>'
        + '<label style="display:flex;align-items:center;justify-content:center;gap:8px;padding:12px;border:1.5px dashed var(--rose);border-radius:12px;background:rgba(232,96,138,.05);color:var(--plum);font-size:13px;font-weight:600;cursor:pointer;margin:0;">'
        + '<span>📷 Take Photo / Upload Image</span>'
        + '<input type="file" accept="image/*" capture="environment" data-bcr-file style="display:none;">'
        + '</label>'
        + (st.busy ? '<div style="margin-top:8px;font-size:12px;color:var(--rose);font-weight:600;">Saving photo… please wait.</div>' : '')
        + (st.statusMsg ? '<div style="margin-top:8px;font-size:12px;font-weight:600;color:' + statusColor + ';">' + escapeHtml(st.statusMsg) + '</div>' : '')
        + '<div style="margin-top:14px;border-top:1px dashed var(--border);padding-top:12px;">'
        + '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">'
        + '<label style="margin:0;">Saved Photos (' + photoCount + ')</label>'
        + (st.signedIn ? '<button type="button" class="btn xs sec" data-bcr-refresh>Refresh</button>' : '')
        + '</div>'
        + renderGalleryHtml(st)
        + '</div>'
        + '</div>'
      );

      bindEvents(target);
    }

    function bindEvents(target) {
      const typeSelect = target.querySelector('[data-bcr-type]');
      if (typeSelect) {
        typeSelect.addEventListener('change', () => {
          st.selectedType = normalizeRecordType(typeSelect.value);
        });
      }

      const dateInput = target.querySelector('[data-bcr-date]');
      if (dateInput) {
        dateInput.addEventListener('change', () => {
          st.selectedDate = normalizeDateStr(dateInput.value, localDateStr());
        });
      }

      const fileInput = target.querySelector('[data-bcr-file]');
      if (fileInput) {
        fileInput.addEventListener('change', async (ev) => {
          const file = ev.target.files && ev.target.files[0];
          if (!file) return;

          const chosenType = normalizeRecordType(typeSelect ? typeSelect.value : st.selectedType);
          const chosenDate = normalizeDateStr(dateInput ? dateInput.value : st.selectedDate, localDateStr());
          st.selectedType = chosenType;
          st.selectedDate = chosenDate;

          st.busy = true;
          st.statusMsg = 'Compressing & saving photo…';
          st.statusType = 'info';
          paint();

          try {
            const compressed = await compressImageToJpeg(file, 1400, 0.78);
            const thumbDataUrl = await createThumbnailDataUrl(compressed.dataUrl, 360, 0.65);

            const liveCtx = safeCtx(getCtx);
            const liveSb = liveCtx.supabaseClient || null;
            const liveUser = liveCtx.sessionUser || null;

            const saved = await savePhotoRecord({
              recordType: chosenType,
              recordDate: chosenDate,
              title: recordTypeLabel(chosenType),
              compressed,
              thumbDataUrl,
              liveSb,
              liveUser
            });

            st.records = mergeRecords(saved.records, st.records);
            const warnings = [];
            if (saved.storageWarning) warnings.push(saved.storageWarning.trim());
            if (saved.cloudWarning) warnings.push(saved.cloudWarning.trim());
            if (saved.quotaWarning) warnings.push(saved.quotaWarning.trim());

            if (warnings.length) {
              st.statusMsg = 'Photo saved with notice: ' + warnings.join(' ');
              st.statusType = 'warn';
            } else if (saved.savedToCloud) {
              st.statusMsg = recordTypeLabel(chosenType) + ' photo saved & synced!';
              st.statusType = 'ok';
            } else {
              st.statusMsg = recordTypeLabel(chosenType) + ' photo saved on this device!';
              st.statusType = 'ok';
            }

            if (typeof liveCtx.onDataChanged === 'function') {
              try { liveCtx.onDataChanged(); } catch (e) { /* ignore callback error */ }
            }
          } catch (e) {
            st.statusMsg = e && e.message ? e.message : 'Failed to save photo.';
            st.statusType = 'error';
          } finally {
            st.busy = false;
            paint();
          }
        });
      }

      const refreshBtn = target.querySelector('[data-bcr-refresh]');
      if (refreshBtn) {
        refreshBtn.addEventListener('click', () => {
          const liveCtx = safeCtx(getCtx);
          st.signedUrlErrors = {};
          if (liveCtx.supabaseClient && liveCtx.sessionUser && liveCtx.sessionUser.id) {
            refreshHistory(liveCtx.supabaseClient, liveCtx.sessionUser.id);
          } else {
            st.records = loadLocalRecords();
            paint();
          }
        });
      }

      target.querySelectorAll('[data-bcr-view]').forEach((elView) => {
        elView.addEventListener('click', async () => {
          const liveCtx = safeCtx(getCtx);
          const liveSb = liveCtx.supabaseClient;
          const id = elView.getAttribute('data-bcr-view');
          const filePath = elView.getAttribute('data-bcr-path');
          const rec = (st.records || []).find((r) => String(r.id) === String(id));
          const title = rec ? (rec.title || recordTypeLabel(rec.record_type)) + ' · ' + (rec.record_date || '') : 'Saved Photo';

          let fullUrl = filePath ? getCachedSignedUrl(st, filePath) : '';

          if (!fullUrl && liveSb && filePath) {
            st.statusMsg = 'Opening photo…';
            st.statusType = 'info';
            paint();
            try {
              const { data, error } = await liveSb.storage
                .from(STORAGE_BUCKET)
                .createSignedUrl(filePath, SIGNED_URL_TTL_SEC);
              if (error || !data || !data.signedUrl) {
                throw error || new Error('Signed URL unavailable');
              }
              fullUrl = data.signedUrl;
              st.signedUrls[filePath] = {
                url: fullUrl,
                expiresAt: Date.now() + (SIGNED_URL_TTL_SEC - 120) * 1000
              };
              delete st.signedUrlErrors[filePath];
              st.statusMsg = '';
            } catch (e) {
              st.signedUrlErrors[filePath] = true;
            }
          }

          if (!fullUrl && rec && rec.thumb_data_url) {
            fullUrl = rec.thumb_data_url;
            st.statusMsg = '';
          }

          if (fullUrl) {
            paint();
            openLightbox({
              url: fullUrl,
              title,
              onDelete: () => deleteRecordById(id, filePath)
            });
          } else {
            st.statusMsg = 'Could not load photo preview.';
            st.statusType = 'error';
            paint();
          }
        });
      });

      target.querySelectorAll('[data-bcr-del]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-bcr-del');
          const filePath = btn.getAttribute('data-bcr-path');
          deleteRecordById(id, filePath);
        });
      });
    }

    async function refreshHistory(client, uid) {
      st.loadingHistory = true;
      st.historyError = '';
      paint();
      try {
        const cloudRows = await pruneAndLoadMedicalRecords(client, uid);
        const localRows = loadLocalRecords();
        const merged = mergeRecords(cloudRows, localRows);
        st.records = merged;
        saveLocalRecords(merged);
      } catch (e) {
        st.records = loadLocalRecords();
        st.historyError = 'Could not sync cloud photos (' + (e && e.message ? e.message : 'check connection') + '). Showing saved photos on this device.';
      } finally {
        st.loadingHistory = false;
        paint();
        if (client) {
          resolveMissingSignedUrls(client);
        }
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
        if (key === 'bc_wg') {
          const n = Number(String(raw).trim());
          if (!Number.isFinite(n) || n <= 0) return;
          payload[key] = Math.round(n);
          return;
        }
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
        if (val === null || val === undefined || val === '') return;
        try {
          if (key === 'bc_wg') {
            const n = Number(typeof val === 'string' ? val.trim() : val);
            if (!Number.isFinite(n) || n <= 0) return;
            global.localStorage.setItem(key, String(Math.round(n)));
            restored += 1;
            return;
          }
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
    getRecentReports,
    saveAndRenderPeriodLogs,
    syncHealthLogsToSupabase,
    loadHealthLogsFromSupabase
  };
})(typeof window !== 'undefined' ? window : this);
