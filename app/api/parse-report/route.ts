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
): { allowed: true } | { allowed: false; retryAfterSec: number } {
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

interface ParsedVitals {
  hb: number | null;
  tsh: number | null;
  sugar: number | null;
  bpSys: number | null;
  bpDia: number | null;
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
  reportDate: string;
  doctorName: string;
  hospitalName: string;
  vitals: ParsedVitals;
  medicines: ParsedMedicine[];
  findingsSummary: string;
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
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, '');
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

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
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100) / 100;
}

function normalizeRecordType(value: unknown): RecordType {
  if (value === 'lab' || value === 'prescription' || value === 'visit' || value === 'other') {
    return value;
  }
  return 'other';
}

function normalizeConfidence(value: unknown): Confidence {
  if (value === 'high' || value === 'medium' || value === 'low') {
    return value;
  }
  return 'low';
}

function normalizeDate(value: unknown): string {
  const s = cleanString(value, 32);
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  return s;
}

function normalizeParsedReport(raw: unknown): ParsedReport | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const rawVitals =
    obj.vitals && typeof obj.vitals === 'object' && !Array.isArray(obj.vitals)
      ? (obj.vitals as Record<string, unknown>)
      : {};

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
            dose: cleanString(m.dose, 80),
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

  return {
    recordType: normalizeRecordType(obj.recordType),
    testName: cleanString(obj.testName, 160),
    reportDate: normalizeDate(obj.reportDate),
    doctorName: cleanString(obj.doctorName, 120),
    hospitalName: cleanString(obj.hospitalName, 160),
    vitals: {
      hb: cleanNumber(rawVitals.hb),
      tsh: cleanNumber(rawVitals.tsh),
      sugar: cleanNumber(rawVitals.sugar),
      bpSys: cleanNumber(rawVitals.bpSys),
      bpDia: cleanNumber(rawVitals.bpDia),
    },
    medicines,
    findingsSummary: cleanString(obj.findingsSummary, 1000),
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
  "reportDate": "YYYY-MM-DD (or empty string if not visible)",
  "doctorName": "string (or empty string)",
  "hospitalName": "string (hospital/clinic/lab name, or empty string)",
  "vitals": {
    "hb": number | null (Hemoglobin in g/dL if visible),
    "tsh": number | null (TSH in mIU/L or uIU/mL if visible),
    "sugar": number | null (Blood glucose/sugar in mg/dL if visible),
    "bpSys": number | null (Systolic BP in mmHg if visible),
    "bpDia": number | null (Diastolic BP in mmHg if visible)
  },
  "medicines": [
    {
      "name": "string",
      "dose": "string (e.g. 500mg)",
      "frequency": "string (e.g. 1-0-1 after food)",
      "duration": "string (e.g. 5 days)"
    }
  ],
  "findingsSummary": "string (concise factual summary of key visible findings, max 3 sentences, no diagnosis beyond what is written)",
  "unreadableFields": ["string"],
  "confidence": "high" | "medium" | "low"
}`;
}

async function extractWithGemini(
  imageBase64: string,
  mimeType: string,
  apiKey: string
): Promise<ParsedReport | null> {
  const prompt = buildExtractionPrompt();

  for (const model of GEMINI_MODELS) {
    try {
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
            generationConfig: {
              temperature: 0.1,
              responseMimeType: 'application/json',
            },
          }),
          signal: AbortSignal.timeout(20000),
        }
      );

      if (!res.ok) continue;

      const data = await res.json().catch(() => null);
      const rawText: string | undefined = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText || typeof rawText !== 'string') continue;

      const cleaned = rawText
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/```\s*$/i, '')
        .trim();

      const parsed = JSON.parse(cleaned);
      const normalized = normalizeParsedReport(parsed);
      if (normalized) return normalized;
    } catch {
      // Try next model or return fallback response
    }
  }

  return null;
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
          'Retry-After': String(rateLimit.retryAfterSec),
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

  const mimeType =
    typeof body?.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    return jsonResponse(
      { error: 'Unsupported image format. Allowed: image/jpeg, image/png, image/webp.' },
      400
    );
  }

  const rawImage = typeof body?.imageBase64 === 'string' ? body.imageBase64.trim() : '';
  if (!rawImage) {
    return jsonResponse({ error: 'Image data is required' }, 400);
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
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return jsonResponse({ fallback: true, error: FALLBACK_MESSAGE }, 200);
  }

  const extracted = await extractWithGemini(strippedBase64, mimeType, apiKey);
  if (!extracted) {
    return jsonResponse({ fallback: true, error: FALLBACK_MESSAGE }, 200);
  }

  return jsonResponse({ ...extracted, fallback: false }, 200);
}
