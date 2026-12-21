import { NextRequest, NextResponse } from 'next/server';

export interface FoodNutritionItem {
  name: string;
  cal: number;
  protein: number;
  iron: number;
  calcium: number;
  vitC: number;
  folate: number;
  fiber: number;
  note: string;
}

function round1(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 10) / 10;
}

function normalizeFoodItem(raw: Partial<FoodNutritionItem>, fallbackName: string): FoodNutritionItem {
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : fallbackName;
  const note =
    typeof raw.note === 'string' && raw.note.trim()
      ? raw.note.trim()
      : 'Estimated nutritional values per 100g';
  return {
    name,
    cal: round1(raw.cal),
    protein: round1(raw.protein),
    iron: round1(raw.iron),
    calcium: round1(raw.calcium),
    vitC: round1(raw.vitC),
    folate: round1(raw.folate),
    fiber: round1(raw.fiber),
    note,
  };
}

async function queryGeminiFood(query: string, apiKey: string): Promise<FoodNutritionItem | null> {
  const models = ['gemini-2.5-flash', 'gemini-2.0-flash'];
  const prompt = `You are a clinical nutritionist specializing in Indian, Bengali, and global foods.
The user searched for: "${query}".
1. Correct any spelling mistakes in the food name (for example "panner" -> "Paneer", "chiken biriyani" -> "Chicken Biryani", "alu posto" -> "Aloo Posto").
2. Provide accurate nutritional values PER 100g of the cooked/edible food as normally consumed.
3. Return ONLY a valid JSON object with these exact keys:
{
  "name": "Corrected Food Name",
  "cal": number (kcal per 100g),
  "protein": number (grams per 100g),
  "iron": number (mg per 100g),
  "calcium": number (mg per 100g),
  "vitC": number (mg per 100g),
  "folate": number (mcg per 100g),
  "fiber": number (grams per 100g),
  "note": "Brief 1-line note (e.g. spelling corrected from '...' or key nutrient highlight)"
}`;

  for (const model of models) {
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
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.2,
              responseMimeType: 'application/json',
            },
          }),
          signal: AbortSignal.timeout(10000),
        }
      );

      if (!res.ok) continue;

      const data = await res.json();
      const text: string | undefined = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) continue;

      const cleaned = text.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
      const parsed = JSON.parse(cleaned);
      if (parsed && typeof parsed === 'object') {
        return normalizeFoodItem(parsed, query);
      }
    } catch {
      // Try next model or fall back to Open Food Facts
    }
  }

  return null;
}

function toMg(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return 0;
  // Open Food Facts stores most micronutrients in grams per 100g; convert small gram values to mg.
  return n < 1 ? round1(n * 1000) : round1(n);
}

async function queryOpenFoodFacts(query: string): Promise<FoodNutritionItem[]> {
  try {
    const url = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(
      query
    )}&search_simple=1&action=process&json=1&page_size=5&fields=product_name,nutriments,brands`;

    const res = await fetch(url, {
      headers: { 'User-Agent': 'BloomCare/1.0 (https://bloomcare.local)' },
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) return [];
    const data = await res.json();
    const products = Array.isArray(data?.products) ? data.products : [];

    const items: FoodNutritionItem[] = [];
    for (const p of products) {
      const name = typeof p?.product_name === 'string' ? p.product_name.trim() : '';
      if (!name) continue;
      const nut = p?.nutriments ?? {};
      const cal = round1(nut['energy-kcal_100g'] ?? nut['energy_100g'] / 4.184);
      items.push({
        name: p?.brands ? `${name} (${String(p.brands).split(',')[0].trim()})` : name,
        cal,
        protein: round1(nut['proteins_100g']),
        iron: toMg(nut['iron_100g']),
        calcium: toMg(nut['calcium_100g']),
        vitC: toMg(nut['vitamin-c_100g']),
        folate: toMg(nut['vitamin-b9_100g']) * 1000,
        fiber: round1(nut['fiber_100g']),
        note: 'Open Food Facts (per 100g)',
      });
    }
    return items;
  } catch {
    return [];
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const rawQuery = typeof body?.query === 'string' ? body.query.trim() : '';

    if (!rawQuery) {
      return NextResponse.json({ error: 'Query is required' }, { status: 400 });
    }

    const query = rawQuery.slice(0, 120);
    const apiKey = process.env.GEMINI_API_KEY?.trim();

    if (apiKey) {
      const aiItem = await queryGeminiFood(query, apiKey);
      if (aiItem) {
        return NextResponse.json({
          ...aiItem,
          items: [aiItem],
          fallback: false,
        });
      }
    }

    const offItems = await queryOpenFoodFacts(query);
    return NextResponse.json({
      items: offItems,
      fallback: true,
    });
  } catch {
    return NextResponse.json(
      { error: 'Unable to process food lookup right now', items: [], fallback: true },
      { status: 500 }
    );
  }
}
