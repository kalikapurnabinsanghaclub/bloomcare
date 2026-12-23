import { NextRequest, NextResponse } from 'next/server';

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB decoded limit
const GEMINI_MODELS = ['gemini-2.5-flash', 'gemini-2.0-flash'] as const;
const FALLBACK_MESSAGE = 'AI extraction unavailable — please fill fields manually.';
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000; // 1 hour
const RATE_LIMIT_MAX_REQUESTS = 10;
const PRUNE_INTERVAL_MS = 10 * 60 * 1000; // prune at most every 10 minutes
const rateLimitStore = new Map<string, number[]>();
let lastPruneAt = Date.now();

function pruneRateLimitStore(now: number) {
  if (now - lastPruneAt < PRUNE_INTERVAL_MS) return;
  lastPruneAt = now;
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  for (const [key, timestamps] of rateLimitStore) {
    const active = timestamps.filter((t) => t > cutoff);
    if (active.length === 0) {
      rateLimitStore.delete(key);
    } else if (active.length !== timestamps.length) {
      rateLimitStore.set(key, active);
    }
  }
}

function checkRateLimit(
  key: string
): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  pruneRateLimitStore(now);

  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  const active = (rateLimitStore.get(key) ?? []).filter((t) => t > cutoff);

  if (active.length >= RATE_LIMIT_MAX_REQUESTS) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((active[0] + RATE_LIMIT_WINDOW_MS - now) / 1000)
    );
    rateLimitStore.set(key, active);
    return { allowed: false, retryAfterSec };
  }

  active.push(now);
  rateLimitStore.set(key, active);
  return { allowed: true };
}

type RecordType = 'lab' | 'prescription' | 'visit' | 'other';
type Confidence = 'high' | 'medium' | 'low';
type TestFlag = 'normal' | 'high' | 'low' | '';

interface ParsedVitals {
  hb: number | null;
  hemoglobin: number | null;
  tsh: number | null;
  sugar: number | null;
  bpSys: number | null;
  bpSystolic: number | null;
  bpDia: number | null;
  bpDiastolic: number | null;
  pulse: number | null;
  spo2: number | null;
  temperature: number | null;
  weight: number | null;
}

interface ParsedTestResult {
  name: string;
  value: string;
  unit: string;
  referenceRange: string;
  flag: TestFlag;
}

interface ParsedMedicine {
  name: string;
  dose: string;
  frequency: string;
  duration: string;
}

interface ParsedReport {
  recordType: RecordType;
  testName: string;
  title: string;
  reportDate: string;
  doctorName: string;
  hospitalName: string;
  diagnosis: string;
  vitals: ParsedVitals;
  tests: ParsedTestResult[];
  medicines: ParsedMedicine[];
  findingsSummary: string;
  summary: string;
  rawText: string;
  unreadableFields: string[];
  confidence: Confidence;
}

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

function extractBearerToken(req: NextRequest): string | null {
  const authHeader = req.headers.get('authorization');
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(\S+)$/i);
  return match ? match[1].trim() : null;
}

async function verifySupabaseUser(token: string): Promise<string | null> {
  const supabaseUrl = (
    process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL
  )
    ?.trim()
    .replace(/\/+$/, '');
  const supabaseKey = (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  )?.trim();

  if (!supabaseUrl || !supabaseKey) {
    return null;
  }

  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: supabaseKey,
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) return null;
    const user = await res.json().catch(() => null);
    return typeof user?.id === 'string' && user.id.length > 0 ? user.id : null;
  } catch {
    return null;
  }
}

function cleanString(value: unknown, maxLen = 200): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function cleanNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  let num: number;
  if (typeof value === 'string') {
    const match = value.trim().match(/^[-+]?\d+(?:\.\d+)?/);
    if (!match) return null;
    num = Number(match[0]);
  } else {
    num = Number(value);
  }
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100) / 100;
}

function normalizeRecordType(value: unknown): RecordType {
  if (value === 'lab' || value === 'prescription' || value === 'visit' || value === 'other') {
    return value;
  }
  const s = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (s.includes('lab') || s.includes('blood') || s.includes('pathology') || s.includes('test')) {
    return 'lab';
  }
  if (s.includes('rx') || s.includes('prescrip')) return 'prescription';
  if (s.includes('visit') || s.includes('consult') || s.includes('discharge')) return 'visit';
  return 'other';
}

function normalizeConfidence(value: unknown): Confidence {
  if (value === 'high' || value === 'medium' || value === 'low') {
    return value;
  }
  return 'low';
}

function normalizeTestFlag(value: unknown): TestFlag {
  const s = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (s === 'high' || s === 'h' || s === 'elevated') return 'high';
  if (s === 'low' || s === 'l' || s === 'decreased') return 'low';
  if (s === 'normal' || s === 'n') return 'normal';
  return '';
}

function normalizeDate(value: unknown): string {
  const s = cleanString(value, 32);
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const isoMatch = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) return isoMatch[1];
  return s;
}

function normalizeParsedReport(raw: unknown): ParsedReport | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const rawVitals =
    obj.vitals && typeof obj.vitals === 'object' && !Array.isArray(obj.vitals)
      ? (obj.vitals as Record<string, unknown>)
      : {};

  const hb = cleanNumber(rawVitals.hb ?? rawVitals.hemoglobin);
  const tsh = cleanNumber(rawVitals.tsh);
  const sugar = cleanNumber(rawVitals.sugar ?? rawVitals.glucose ?? rawVitals.bloodSugar);
  const bpSys = cleanNumber(rawVitals.bpSys ?? rawVitals.bpSystolic);
  const bpDia = cleanNumber(rawVitals.bpDia ?? rawVitals.bpDiastolic);

  const tests: ParsedTestResult[] = Array.isArray(obj.tests ?? obj.results)
    ? ((obj.tests ?? obj.results) as unknown[])
        .slice(0, 40)
        .map((item) => {
          const t =
            item && typeof item === 'object' && !Array.isArray(item)
              ? (item as Record<string, unknown>)
              : {};
          return {
            name: cleanString(t.name ?? t.testName, 120),
            value:
              typeof t.value === 'number' && Number.isFinite(t.value)
                ? String(t.value)
                : cleanString(t.value ?? t.result, 60),
            unit: cleanString(t.unit, 40),
            referenceRange: cleanString(t.referenceRange ?? t.range ?? t.refRange, 80),
            flag: normalizeTestFlag(t.flag ?? t.status),
          };
        })
        .filter((t) => t.name.length > 0 && (t.value.length > 0 || t.referenceRange.length > 0))
    : [];

  const medicines: ParsedMedicine[] = Array.isArray(obj.medicines)
    ? obj.medicines
        .slice(0, 30)
        .map((item) => {
          const m =
            item && typeof item === 'object' && !Array.isArray(item)
              ? (item as Record<string, unknown>)
              : {};
          return {
            name: cleanString(m.name, 120),
            dose: cleanString(m.dose ?? m.dosage, 80),
            frequency: cleanString(m.frequency, 80),
            duration: cleanString(m.duration, 80),
          };
        })
        .filter((m) => m.name.length > 0)
    : [];

  const unreadableFields: string[] = Array.isArray(obj.unreadableFields)
    ? obj.unreadableFields
        .slice(0, 30)
        .map((f) => cleanString(f, 80))
        .filter((f) => f.length > 0)
    : [];

  const title = cleanString(obj.testName || obj.title, 160);
  const summary = cleanString(obj.findingsSummary || obj.summary, 1000);

  return {
    recordType: normalizeRecordType(obj.recordType),
    testName: title,
    title,
    reportDate: normalizeDate(obj.reportDate),
    doctorName: cleanString(obj.doctorName, 120),
    hospitalName: cleanString(obj.hospitalName, 160),
    diagnosis: cleanString(obj.diagnosis, 300),
    vitals: {
      hb,
      hemoglobin: hb,
      tsh,
      sugar,
      bpSys,
      bpSystolic: bpSys,
      bpDia,
      bpDiastolic: bpDia,
      pulse: cleanNumber(rawVitals.pulse ?? rawVitals.heartRate),
      spo2: cleanNumber(rawVitals.spo2),
      temperature: cleanNumber(rawVitals.temperature ?? rawVitals.temp),
      weight: cleanNumber(rawVitals.weight),
    },
    tests,
    medicines,
    findingsSummary: summary,
    summary,
    rawText: cleanString(obj.rawText, 4000),
    unreadableFields,
    confidence: normalizeConfidence(obj.confidence),
  };
}

function buildExtractionPrompt(): string {
  return `You are a careful medical document reader helping a patient digitize their own lab report, prescription, or clinic visit note.
Extract ONLY information that is clearly visible in the image. Do NOT guess, invent, or infer missing values.
If a field is blurry, cropped, handwritten illegibly, or uncertain, leave its value empty ("" or null) and list the field name in "unreadableFields".
If the image is mostly unclear or unreadable, set "confidence" to "low".

Return ONLY a valid JSON object matching this exact schema:
{
  "recordType": "lab" | "prescription" | "visit" | "other",
  "testName": "string (main test/panel name or document title, or empty string)",
  "title": "string (same as testName)",
  "reportDate": "YYYY-MM-DD (or empty string if not visible)",
  "doctorName": "string (or empty string)",
  "hospitalName": "string (hospital/clinic/lab name, or empty string)",
  "diagnosis": "string (only if explicitly written on the document, else empty string)",
  "vitals": {
    "hb": number | null (Hemoglobin in g/dL if visible),
    "tsh": number | null (TSH in mIU/L or uIU/mL if visible),
    "sugar": number | null (Blood glucose/sugar in mg/dL if visible),
    "bpSys": number | null (Systolic BP in mmHg if visible),
    "bpDia": number | null (Diastolic BP in mmHg if visible),
    "pulse": number | null (Heart rate / pulse in bpm if visible),
    "spo2": number | null (SpO2 % if visible),
    "temperature": number | null (Temperature if visible),
    "weight": number | null (Weight in kg if visible)
  },
  "tests": [
    {
      "name": "string (lab parameter name, e.g. Hemoglobin, WBC, HbA1c, Vitamin D)",
      "value": "string (numeric or text result as printed)",
      "unit": "string (e.g. g/dL, %, mg/dL)",
      "referenceRange": "string (e.g. 12.0-15.5, or empty string)",
      "flag": "normal" | "high" | "low" | ""
    }
  ],
  "medicines": [
    {
      "name": "string",
      "dose": "string (e.g. 500mg)",
      "frequency": "string (e.g. 1-0-1 after food)",
      "duration": "string (e.g. 5 days)"
    }
  ],
  "findingsSummary": "string (concise factual summary of key visible findings, max 3 sentences, no diagnosis beyond what is written)",
  "rawText": "string (concise plain-text transcription of the main visible text on the document)",
  "unreadableFields": ["string"],
  "confidence": "high" | "medium" | "low"
}`;
}

function extractJsonObject(rawText: string): unknown | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  // 1. Direct parse
  try {
    return JSON.parse(trimmed);
  } catch {
    // continue
  }

  // 2. Strip markdown code fence anywhere in the response
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    try {
      return JSON.parse(fenceMatch[1].trim());
    } catch {
      // continue
    }
  }

  // 3. Extract outermost JSON object braces
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
    } catch {
      return null;
    }
  }

  return null;
}

interface ExtractionResult {
  report: ParsedReport | null;
  errorCode?: string;
  errorMessage?: string;
}

async function extractWithGemini(
  imageBase64: string,
  mimeType: string,
  apiKey: string
): Promise<ExtractionResult> {
  const prompt = buildExtractionPrompt();
  let lastStatus = 0;

  for (const model of GEMINI_MODELS) {
    try {
      const generationConfig: Record<string, unknown> = {
        temperature: 0.1,
        maxOutputTokens: 2048,
        responseMimeType: 'application/json',
      };
      if (model.startsWith('gemini-2.5')) {
        generationConfig.thinkingConfig = { thinkingBudget: 0 };
      }

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [
                  { text: prompt },
                  {
                    inline_data: {
                      mime_type: mimeType,
                      data: imageBase64,
                    },
                  },
                ],
              },
            ],
            generationConfig,
          }),
          signal: AbortSignal.timeout(25000),
        }
      );

      if (!res.ok) {
        lastStatus = res.status;
        console.error(`[parse-report] Gemini model ${model} returned HTTP ${res.status}`);
        continue;
      }

      const data = await res.json().catch(() => null);
      const parts = data?.candidates?.[0]?.content?.parts;
      const rawText = Array.isArray(parts)
        ? parts
            .filter((p) => p && typeof p.text === 'string' && !p.thought)
            .map((p) => p.text as string)
            .join('\n')
        : '';
      if (!rawText) {
        console.error(`[parse-report] Gemini model ${model} returned empty content`);
        continue;
      }

      const parsed = extractJsonObject(rawText);
      const normalized = normalizeParsedReport(parsed);
      if (normalized) return { report: normalized };
      console.error(`[parse-report] Gemini model ${model} returned unparseable JSON`);
    } catch (err) {
      const errName = err instanceof Error ? err.name : 'UnknownError';
      console.error(`[parse-report] Gemini model ${model} threw ${errName}`);
    }
  }

  if (lastStatus === 429) {
    return {
      report: null,
      errorCode: 'AI_RATE_LIMITED',
      errorMessage: 'AI extraction quota reached — please try again shortly or fill fields manually.',
    };
  }
  if (lastStatus === 401 || lastStatus === 403) {
    return {
      report: null,
      errorCode: 'AI_AUTH_ERROR',
      errorMessage: 'AI extraction service credentials rejected — please fill fields manually.',
    };
  }
  return {
    report: null,
    errorCode: lastStatus > 0 ? `AI_HTTP_${lastStatus}` : 'AI_PARSE_FAILED',
    errorMessage: FALLBACK_MESSAGE,
  };
}

export async function POST(req: NextRequest) {
  // 1. Authenticate caller via Supabase Auth REST before any heavy parsing or AI call
  const token = extractBearerToken(req);
  if (!token) {
    return jsonResponse({ error: 'Authentication required' }, 401);
  }

  const userId = await verifySupabaseUser(token);
  if (!userId) {
    return jsonResponse({ error: 'Invalid or expired authentication token' }, 401);
  }

  // Enforce per-user sliding-window rate limit (10 scans/hour)
  const rateLimit = checkRateLimit(userId);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: 'Daily/hourly scan limit reached. Please try again later.' },
      {
        status: 429,
        headers: {
          ...NO_STORE_HEADERS,
          'Retry-After': String(rateLimit.retryAfterSec ?? 60),
        },
      }
    );
  }

  // 2. Parse and validate input payload
  let body: { imageBase64?: unknown; mimeType?: unknown } | null = null;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body' }, 400);
  }

  const rawImage = typeof body?.imageBase64 === 'string' ? body.imageBase64.trim() : '';
  if (!rawImage) {
    return jsonResponse({ error: 'Image data is required' }, 400);
  }

  const dataUrlMatch = rawImage.match(/^data:([^;]+);base64,/i);
  const rawMime =
    typeof body?.mimeType === 'string' && body.mimeType.trim()
      ? body.mimeType.trim().toLowerCase()
      : (dataUrlMatch?.[1]?.trim().toLowerCase() ?? '');
  const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    return jsonResponse(
      { error: 'Unsupported image format. Allowed: image/jpeg, image/png, image/webp.' },
      400
    );
  }

  const strippedBase64 = rawImage.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
  if (!strippedBase64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(strippedBase64)) {
    return jsonResponse({ error: 'Invalid base64 image payload' }, 400);
  }

  // Pre-check string length before decoding to avoid excessive allocation
  const maxEncodedLen = Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 4;
  if (strippedBase64.length > maxEncodedLen) {
    return jsonResponse({ error: 'Image exceeds maximum size of 4 MB' }, 413);
  }

  const decodedBytes = Buffer.from(strippedBase64, 'base64').byteLength;
  if (decodedBytes <= 0) {
    return jsonResponse({ error: 'Invalid base64 image payload' }, 400);
  }
  if (decodedBytes > MAX_IMAGE_BYTES) {
    return jsonResponse({ error: 'Image exceeds maximum size of 4 MB' }, 413);
  }

  // 3. Call Gemini Vision API with graceful fallback
  const apiKey = (
    process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY
  )?.trim();
  if (!apiKey) {
    return jsonResponse(
      {
        fallback: true,
        code: 'MISSING_API_KEY',
        error: 'AI extraction service is not configured on the server — please fill fields manually.',
      },
      200
    );
  }

  const result = await extractWithGemini(strippedBase64, mimeType, apiKey);
  if (!result.report) {
    return jsonResponse(
      {
        fallback: true,
        code: result.errorCode ?? 'AI_EXTRACTION_FAILED',
        error: result.errorMessage ?? FALLBACK_MESSAGE,
      },
      200
    );
  }

  return jsonResponse({ ...result.report, fallback: false }, 200);
}
