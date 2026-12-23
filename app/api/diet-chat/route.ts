import { NextRequest, NextResponse } from 'next/server';

const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000; // 1 hour
const RATE_LIMIT_MAX_REQUESTS = 20;
const PRUNE_INTERVAL_MS = 10 * 60 * 1000; // prune at most every 10 minutes
const rateLimitStore = new Map<string, number[]>();
let lastPruneAt = Date.now();

const WEEKLY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000; // 7 days rolling window
const WEEKLY_LIMIT = 2;
const weeklyPlanStore = new Map<string, number[]>();
let lastWeeklyPruneAt = Date.now();

function pruneWeeklyPlanStore(now: number) {
  if (now - lastWeeklyPruneAt < PRUNE_INTERVAL_MS) return;
  lastWeeklyPruneAt = now;
  const cutoff = now - WEEKLY_WINDOW_MS;
  for (const [key, timestamps] of weeklyPlanStore) {
    const active = timestamps.filter((t) => t > cutoff);
    if (active.length === 0) {
      weeklyPlanStore.delete(key);
    } else if (active.length !== timestamps.length) {
      weeklyPlanStore.set(key, active);
    }
  }
}

function checkWeeklyLimit(
  key: string
): { allowed: boolean; resetAt?: string; retryAfterSec?: number } {
  const now = Date.now();
  pruneWeeklyPlanStore(now);

  const cutoff = now - WEEKLY_WINDOW_MS;
  const active = (weeklyPlanStore.get(key) ?? []).filter((t) => t > cutoff);
  if (active.length === 0) {
    weeklyPlanStore.delete(key);
  } else {
    weeklyPlanStore.set(key, active);
  }

  if (active.length >= WEEKLY_LIMIT) {
    const resetAtMs = active[0] + WEEKLY_WINDOW_MS;
    return {
      allowed: false,
      resetAt: new Date(resetAtMs).toISOString(),
      retryAfterSec: Math.max(1, Math.ceil((resetAtMs - now) / 1000)),
    };
  }

  return { allowed: true };
}

function recordWeeklyUsage(key: string) {
  const now = Date.now();
  const cutoff = now - WEEKLY_WINDOW_MS;
  const active = (weeklyPlanStore.get(key) ?? []).filter((t) => t > cutoff);
  active.push(now);
  weeklyPlanStore.set(key, active);
}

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

function getClientIp(req: NextRequest): string {
  const forwardedFor = req.headers.get('x-forwarded-for');
  if (forwardedFor) {
    const first = forwardedFor.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  return 'unknown';
}

type Language = 'bengali' | 'english' | 'hinglish';

interface UserProfile {
  name?: string;
  age?: number | string;
  weight?: number | string;
  height?: number | string;
  blood?: string;
  pregnant?: string;
  weeks?: number | string;
}

interface ChatMessage {
  role?: string;
  content?: string;
  text?: string;
}

interface MealItem {
  slot: string;
  time: string;
  items: string;
  cost: number;
  cal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
}

interface DayPlan {
  day: string;
  meals: MealItem[];
}

interface WeeklyPlan {
  days: DayPlan[];
  weeklyTarget: {
    cal: number;
    protein: number;
    carbs: number;
    fat: number;
    fiber: number;
  };
  removedSlots: string[];
  budgetPerDay: number;
  months: number;
}

interface DietChatRequest {
  language?: string;
  profile?: UserProfile;
  messages?: ChatMessage[];
  currentPlan?: WeeklyPlan | null;
}

function normalizeLanguage(lang: unknown): Language {
  if (typeof lang !== 'string') return 'english';
  const l = lang.trim().toLowerCase();
  if (l === 'bengali' || l === 'bn' || l === 'bangla') return 'bengali';
  if (l === 'hinglish') return 'hinglish';
  return 'english';
}

function computeBmi(profile?: UserProfile): number | null {
  const w = Number(profile?.weight);
  const h = Number(profile?.height);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  const hm = h / 100;
  return Math.round((w / (hm * hm)) * 10) / 10;
}

function normalizeDigits(s: string): string {
  const bn = '০১২৩৪৫৬৭৮৯';
  const hi = '०१२३४५६७८९';
  return s.replace(/[০-৯]/g, (d) => String(bn.indexOf(d))).replace(/[०-९]/g, (d) => String(hi.indexOf(d)));
}

function extractContextFromChat(messages: ChatMessage[], currentPlan?: WeeklyPlan | null) {
  const rawUserText = messages
    .filter((m) => (m?.role ?? 'user') === 'user')
    .map((m) => String(m?.content ?? m?.text ?? ''))
    .join(' \n ');
  const allUserText = normalizeDigits(rawUserText);
  const lower = allUserText.toLowerCase();

  let goal: 'lose' | 'gain' | 'healthy' = 'healthy';
  if (/\b(lose|loss|slim|fat|reduce|কমা|কমাবো|kam karna|patla)\b/i.test(allUserText)) goal = 'lose';
  else if (/\b(gain|increase|বাড়া|বাড়াবো|badhana|mota)\b/i.test(allUserText)) goal = 'gain';

  let dietType: 'veg' | 'egg' | 'nonveg' = 'nonveg';
  if (/\b(pure veg|vegetarian|veg only|নিরামিষ|shakahari)\b/i.test(allUserText)) dietType = 'veg';
  else if (/\b(egg|eggetarian|ডিম)\b/i.test(allUserText) && !/\b(fish|chicken|meat|মাছ|মাংস)\b/i.test(allUserText)) dietType = 'egg';

  const budgetRe = /(?:₹|rs\.?|rupees?|টাকা|বাজেট|बजट|budget)\s*(?:to|হবে|করো|করে|করুন|karo|kar\s*do|=|:)?\s*(\d{2,4})|(\d{2,4})\s*(?:₹|rs\.?|rupees?|টাকা|বাজেট|बजट|\/day|per day)/gi;
  let lastParsedBudget = NaN;
  let bm: RegExpExecArray | null;
  while ((bm = budgetRe.exec(allUserText)) !== null) {
    const val = Number(bm[1] || bm[2]);
    if (Number.isFinite(val) && val >= 30) lastParsedBudget = val;
  }
  const budget = Number.isFinite(lastParsedBudget) && lastParsedBudget >= 30
    ? lastParsedBudget
    : currentPlan?.budgetPerDay || 120;

  const monthMatch = allUserText.match(/(\d{1,2})\s*(?:month|months|মাস|mahine)/i);
  const parsedMonths = monthMatch ? Number(monthMatch[1]) : NaN;
  const months = Number.isFinite(parsedMonths) ? Math.max(2, parsedMonths) : currentPlan?.months || 2;

  const removedSlots = new Set<string>(currentPlan?.removedSlots || []);
  const lastMsg = normalizeDigits(messages.filter((m) => (m?.role ?? 'user') === 'user').pop()?.content ?? '').toLowerCase();

  const checkRemove = (pattern: RegExp, slot: string) => {
    if (pattern.test(lower)) removedSlots.add(slot);
  };
  checkRemove(/(?:no|not|skip|remove|don't|dont|বাদ|না|nahi|mat)\b[^.\n]{0,25}\b(breakfast|সকালের নাশতা|nashta)/i, 'Breakfast');
  checkRemove(/(?:no|not|skip|remove|don't|dont|বাদ|না|nahi|mat)\b[^.\n]{0,25}\b(mid[\s-]?morning|মিড[\s-]?মর্নিং)/i, 'Mid-Morning');
  checkRemove(/(?:no|not|skip|remove|don't|dont|বাদ|না|nahi|mat)\b[^.\n]{0,25}\b(lunch|দুপুর)/i, 'Lunch');
  checkRemove(/(?:no|not|skip|remove|don't|dont|বাদ|না|nahi|mat)\b[^.\n]{0,25}\b(tiffin|evening|বিকেল|tea|shaam)/i, 'Evening Tiffin');
  checkRemove(/(?:no|not|skip|remove|don't|dont|বাদ|না|nahi|mat)\b[^.\n]{0,25}\b(dinner|night|রাত|raat)/i, 'Dinner');

  // Allow adding a slot back if user explicitly says "add mid morning"
  if (/\b(add|include|keep|যোগ)\b[^.\n]{0,20}\b(mid[\s-]?morning|মিড[\s-]?মর্নিং)/i.test(lastMsg)) removedSlots.delete('Mid-Morning');
  if (/\b(add|include|keep|যোগ)\b[^.\n]{0,20}\b(evening|tiffin|বিকেল)/i.test(lastMsg)) removedSlots.delete('Evening Tiffin');

  const isApproval = /^(ok|okay|yes|haan|ha|হ্যাঁ|ঠিক আছে|apply|add|save|done|looks good|confirm)\b/i.test(lastMsg.trim());

  return { goal, dietType, budget, months, removedSlots: [...removedSlots], isApproval, lastMsg, allUserText };
}

function buildVariedWeeklyPlan(params: {
  lang: Language;
  goal: 'lose' | 'gain' | 'healthy';
  dietType: 'veg' | 'egg' | 'nonveg';
  budget: number;
  months: number;
  removedSlots: string[];
  isPregnant: boolean;
}): WeeklyPlan {
  const { lang, goal, dietType, budget, months, removedSlots, isPregnant } = params;
  const effectiveGoal = isPregnant && goal === 'lose' ? 'healthy' : goal;
  const calMult = effectiveGoal === 'lose' ? 0.85 : effectiveGoal === 'gain' ? 1.2 : 1.0;

  const dayNames =
    lang === 'bengali'
      ? ['দিন ১ (সোম)', 'দিন ২ (মঙ্গল)', 'দিন ৩ (বুধ)', 'দিন ৪ (বৃহঃ)', 'দিন ৫ (শুক্র)', 'দিন ৬ (শনি)', 'দিন ৭ (রবি)']
      : ['Day 1 (Mon)', 'Day 2 (Tue)', 'Day 3 (Wed)', 'Day 4 (Thu)', 'Day 5 (Fri)', 'Day 6 (Sat)', 'Day 7 (Sun)'];

  const isVeg = dietType === 'veg';
  const isEgg = dietType === 'egg';

  const breakfasts = [
    { en: isVeg ? 'Vegetable Poha + Curd (100g)' : 'Vegetable Poha + 1 Boiled Egg', bn: isVeg ? 'সবজি চিঁড়ে + টক দই (১০০g)' : 'সবজি চিঁড়ে + ১টি সেদ্ধ ডিম', cal: 310, p: 11, c: 46, f: 8, fib: 4 },
    { en: isVeg ? '2 Whole-Wheat Rotis + 50g Paneer Bhurji' : '2 Whole-Wheat Rotis + 1 Egg Omelette', bn: isVeg ? '২টি আটার রুটি + ৫০g পনির ভুর্জি' : '২টি আটার রুটি + ১টি ডিম অমলেট', cal: 340, p: 14, c: 42, f: 11, fib: 5 },
    { en: 'Masala Oats (40g) + Chia/Peanuts (10g)', bn: 'মসলা ওটস (৪০g) + চিনাবাদাম (১০g)', cal: 290, p: 11, c: 40, f: 9, fib: 6 },
    { en: isVeg ? 'Moong Dal Chilla (2 pcs) + Mint Chutney' : 'Moong Dal Chilla (2 pcs) + 1 Boiled Egg', bn: isVeg ? 'মুগ ডালের চিলা (২টি) + চাটনি' : 'মুগ ডালের চিলা (২টি) + ১টি সেদ্ধ ডিম', cal: 320, p: 15, c: 41, f: 8, fib: 5 },
    { en: '2 Idlis / Plain Dosa + Sambar', bn: '২টি ইডলি / প্লেন ধোসা + সাম্বার', cal: 295, p: 10, c: 48, f: 5, fib: 4 },
    { en: isVeg ? 'Chira (Flattened Rice) + Banana + Curd' : 'দই-চিঁড়ে + ১টি কলা + ১টি সেদ্ধ ডিম', bn: isVeg ? 'দই-চিঁড়ে + ১টি পাকা কলা' : 'দই-চিঁড়ে + কলা + ১টি সেদ্ধ ডিম', cal: 330, p: 12, c: 50, f: 7, fib: 4 },
    { en: 'Vegetable Dalia / Upma (1 bowl) + Sprouts', bn: 'সবজি ডালিয়া / উপমা (১ বাটি) + অঙ্কুরিত ছোলা', cal: 305, p: 12, c: 45, f: 7, fib: 6 },
  ];

  const midMornings = [
    { en: '1 Banana + 25g Soaked Chana', bn: '১টি কলা + ২৫g ভেজানো ছোলা', cal: 150, p: 5, c: 28, f: 2, fib: 4 },
    { en: '1 Guava + 10g Roasted Peanuts', bn: '১টি পেয়ারা + ১০g ভাজা বাদাম', cal: 135, p: 4, c: 19, f: 5, fib: 5 },
    { en: '1 Apple / Papaya bowl + Lemon water', bn: '১টি আপেল / পেঁপে বাটি + লেবু জল', cal: 110, p: 1, c: 26, f: 0, fib: 4 },
    { en: 'Sprouted Moong Salad (50g) + Cucumber', bn: 'অঙ্কুরিত মুগ সালাদ (৫০g) + শসা', cal: 130, p: 7, c: 20, f: 1, fib: 5 },
    { en: '1 Orange / Seasonal Fruit + 4 Almonds', bn: '১টি কমলালেবু / মৌসুমি ফল + ৪টি কাঠবাদাম', cal: 125, p: 3, c: 20, f: 4, fib: 4 },
    { en: 'Buttermilk / Chhach (1 glass) + 1 Cucumber', bn: 'ঘোল/বাটারমিল্ক (১ গ্লাস) + ১টি শসা', cal: 95, p: 4, c: 10, f: 3, fib: 2 },
    { en: '1 Pear / Banana + 1 tbsp Flax/Pumpkin Seeds', bn: '১টি নাসপাতি/কলা + ১ চামচ বীজ', cal: 145, p: 4, c: 24, f: 4, fib: 5 },
  ];

  const lunches = [
    { en: isVeg ? 'Rice (1 cup) + Masoor Dal + Palak Sabzi + 50g Soya' : isEgg ? 'Rice (1 cup) + Masoor Dal + Palak + 1 Egg Curry' : 'Rice (1 cup) + Masoor Dal + Palak + 1 pc Rohu Fish', bn: isVeg ? 'ভাত (১ কাপ) + মসুর ডাল + পালং শাক + ৫০g সয়াবিন' : isEgg ? 'ভাত (১ কাপ) + মসুর ডাল + পালং শাক + ১টি ডিম কারি' : 'ভাত (১ কাপ) + মসুর ডাল + পালং শাক + ১ পিস রুই মাছ', cal: 520, p: 24, c: 70, f: 13, fib: 9 },
    { en: isVeg ? '2 Rotis + Rice (0.5 cup) + Rajma + Salad' : '2 Rotis + Rice (0.5 cup) + Moong Dal + Lau/Bottle Gourd + Chicken/Egg', bn: isVeg ? '২টি রুটি + অল্প ভাত + রাজমা + সালাদ' : '২টি রুটি + অল্প ভাত + মুগ ডাল + লাউ তরকারি + ডিম/চিকেন', cal: 540, p: 25, c: 72, f: 12, fib: 10 },
    { en: isVeg ? 'Khichdi (1.5 cup) + Mixed Veg + Curd (100g)' : 'Vegetable Khichdi (1.5 cup) + 1 Boiled Egg + Curd', bn: isVeg ? 'সবজি খিচুড়ি (১.৫ কাপ) + টক দই (১০০g)' : 'সবজি খিচুড়ি (১.৫ কাপ) + ১টি ডিম + টক দই', cal: 490, p: 20, c: 68, f: 12, fib: 8 },
    { en: isVeg ? 'Rice (1 cup) + Chana Dal + Bhindi/Alu Sabzi + 50g Paneer' : 'Rice (1 cup) + Chana Dal + Bhindi Sabzi + 1 pc Fish/Egg', bn: isVeg ? 'ভাত (১ কাপ) + ছোলার ডাল + ঢেঁড়স ভাজি + ৫০g পনির' : 'ভাত (১ কাপ) + ছোলার ডাল + ঢেঁড়স ভাজি + ১ পিস মাছ/ডিম', cal: 535, p: 24, c: 69, f: 15, fib: 9 },
    { en: isVeg ? 'Rice (1 cup) + Toor Dal + Kumro/Pumpkin + Soya Bhurji' : 'Rice (1 cup) + Toor Dal + Kumro Sabzi + Chicken/Fish Curry', bn: isVeg ? 'ভাত (১ কাপ) + অড়হর ডাল + কুমড়ো তরকারি + সয়াবিন' : 'ভাত (১ কাপ) + ডাল + কুমড়ো তরকারি + মাছ/চিকেন ঝোল', cal: 510, p: 25, c: 66, f: 13, fib: 8 },
    { en: isVeg ? '2 Rotis + Chole Curry + Onion Lemon Salad' : 'Rice (1 cup) + Moong Dal + Patol/Pointed Gourd + Egg/Fish', bn: isVeg ? '২টি রুটি + কাবুলি ছোলা কারি + লেবু সালাদ' : 'ভাত (১ কাপ) + মুগ ডাল + পটল তরকারি + ডিম/মাছ', cal: 525, p: 23, c: 71, f: 13, fib: 10 },
    { en: isVeg ? 'Veg Pulao (1.5 cup) + Raita + Soya Chunks' : 'Light Home Chicken/Egg Pulao (1.5 cup) + Cucumber Raita', bn: isVeg ? 'সবজি পোলাও (১.৫ কাপ) + রায়তা + সয়াবিন' : 'হালকা ঘরোয়া চিকেন/ডিম পোলাও (১.৫ কাপ) + শসা রায়তা', cal: 560, p: 26, c: 74, f: 15, fib: 7 },
  ];

  const tiffins = [
    { en: 'Roasted Chana (30g) + Sugar-free Tea', bn: 'ভাজা ছোলা (৩০g) + চিনি ছাড়া চা', cal: 140, p: 7, c: 22, f: 2, fib: 5 },
    { en: 'Murmura/Muri (30g) + Onion, Tomato & Mustard oil (1 tsp)', bn: 'ঝালমুড়ি (৩০g মুড়ি + শসা, টমেটো)', cal: 155, p: 4, c: 26, f: 4, fib: 3 },
    { en: 'Sattu Drink (2 tbsp Sattu + Lemon + Water)', bn: 'ছাতুর শরবত (২ চামচ ছাতু + লেবু)', cal: 150, p: 8, c: 24, f: 2, fib: 4 },
    { en: '1 Bowl Boiled Sweet Corn / Makhana (20g)', bn: '১ বাটি সেদ্ধ ভুট্টা / মাখানা (২০g)', cal: 135, p: 4, c: 24, f: 2, fib: 3 },
    { en: '2 Digestive Biscuits / Khakhra + Green Tea', bn: '২টি সুগার-ফ্রি বিস্কুট / খাকরা + গ্রিন টি', cal: 120, p: 3, c: 19, f: 4, fib: 2 },
    { en: 'Sprouts Chaat (40g) + Lemon', bn: 'অঙ্কুরিত ছোলা চাট (৪০g) + লেবু', cal: 145, p: 7, c: 22, f: 2, fib: 5 },
    { en: '1 Cup Milk / Curd + 1 tsp Chia Seeds', bn: '১ কাপ দুধ / দই + ১ চামচ চিয়া সিড', cal: 160, p: 7, c: 12, f: 8, fib: 3 },
  ];

  const dinners = [
    { en: isVeg ? '2 Whole-Wheat Rotis + Mixed Veg + 50g Paneer' : '2 Whole-Wheat Rotis + Mixed Veg + 1 Boiled Egg', bn: isVeg ? '২টি আটার রুটি + পাঁচমিশালি সবজি + ৫০g পনির' : '২টি আটার রুটি + পাঁচমিশালি সবজি + ১টি সেদ্ধ ডিম', cal: 370, p: 17, c: 46, f: 11, fib: 7 },
    { en: '2 Rotis + Thick Moong Dal + Sautéed Greens', bn: '২টি রুটি + ঘন মুগ ডাল + শাক ভাজা', cal: 350, p: 15, c: 50, f: 8, fib: 8 },
    { en: isVeg ? 'Dalia Khichdi (1 bowl) + 40g Soya Chunks' : 'Dalia Khichdi (1 bowl) + 1 Egg Bhurji', bn: isVeg ? 'ডালিয়া খিচুড়ি (১ বাটি) + ৪০g সয়াবিন' : 'ডালিয়া খিচুড়ি (১ বাটি) + ১টি ডিম ভুর্জি', cal: 380, p: 18, c: 52, f: 9, fib: 8 },
    { en: isVeg ? '2 Rotis + Lauki/Lau Sabzi + 100g Curd' : '2 Rotis + Lauki Sabzi + 1 pc Grilled Fish/Chicken', bn: isVeg ? '২টি রুটি + লাউ ঘন্ট + ১০০g টক দই' : '২টি রুটি + লাউ তরকারি + ১ পিস মাছ/চিকেন', cal: 365, p: 19, c: 45, f: 10, fib: 7 },
    { en: '2 Besan/Atta Rotis + Masoor Dal + Cucumber Salad', bn: '২টি বেসন-আটার রুটি + মসুর ডাল + শসা সালাদ', cal: 360, p: 16, c: 48, f: 9, fib: 8 },
    { en: isVeg ? '1 Bowl Veg Soup + 2 Rotis + 50g Paneer' : '1 Bowl Veg Soup + 2 Rotis + 1 Egg', bn: isVeg ? '১ বাটি ভেজ স্যুপ + ২টি রুটি + ৫০g পনির' : '১ বাটি সবজি স্যুপ + ২টি রুটি + ১টি ডিম', cal: 385, p: 18, c: 47, f: 11, fib: 7 },
    { en: isVeg ? '2 Rotis + Palak Paneer (50g) + Salad' : '2 Rotis + Palak Sabzi + 1 Egg / Fish', bn: isVeg ? '২টি রুটি + পালং পনির (৫০g) + সালাদ' : '২টি রুটি + পালং শাক + ১টি ডিম/মাছ', cal: 390, p: 19, c: 46, f: 12, fib: 8 },
  ];

  const weights: Record<string, number> = { Breakfast: 0.22, 'Mid-Morning': 0.1, Lunch: 0.35, 'Evening Tiffin': 0.11, Dinner: 0.22 };
  const activeSlots = ['Breakfast', 'Mid-Morning', 'Lunch', 'Evening Tiffin', 'Dinner'].filter((s) => !removedSlots.includes(s));
  const totalWeight = activeSlots.reduce((acc, s) => acc + weights[s], 0) || 1;

  const days: DayPlan[] = dayNames.map((day, i) => {
    const rawMeals = [
      { slot: 'Breakfast', time: '7:30–8:30 AM', data: breakfasts[i] },
      { slot: 'Mid-Morning', time: '10:30–11:00 AM', data: midMornings[i] },
      { slot: 'Lunch', time: '1:00–2:00 PM', data: lunches[i] },
      { slot: 'Evening Tiffin', time: '4:30–5:30 PM', data: tiffins[i] },
      { slot: 'Dinner', time: '8:00–9:00 PM', data: dinners[i] },
    ].filter((m) => !removedSlots.includes(m.slot));

    let runningCost = 0;
    const meals: MealItem[] = rawMeals.map((m, idx) => {
      const isLast = idx === rawMeals.length - 1;
      const cost = isLast
        ? Math.max(5, budget - runningCost)
        : Math.max(5, Math.round((budget * weights[m.slot]) / totalWeight));
      runningCost += cost;
      return {
        slot: m.slot,
        time: m.time,
        items: lang === 'bengali' ? m.data.bn : m.data.en,
        cost,
        cal: Math.round(m.data.cal * calMult),
        protein: Math.round(m.data.p * calMult),
        carbs: Math.round(m.data.c * calMult),
        fat: Math.round(m.data.f * calMult),
        fiber: Math.round(m.data.fib * calMult),
      };
    });

    return { day, meals };
  });

  const dailyTargetCal = isPregnant ? 2300 : effectiveGoal === 'lose' ? 1500 : effectiveGoal === 'gain' ? 2200 : 1850;
  const dailyTargetPro = isPregnant ? 71 : effectiveGoal === 'lose' ? 60 : effectiveGoal === 'gain' ? 75 : 55;
  const weeklyTarget = {
    cal: dailyTargetCal * 7,
    protein: dailyTargetPro * 7,
    carbs: Math.round((dailyTargetCal * 0.5) / 4) * 7,
    fat: Math.round((dailyTargetCal * 0.25) / 9) * 7,
    fiber: (isPregnant ? 28 : 25) * 7,
  };

  return { days, weeklyTarget, removedSlots, budgetPerDay: budget, months };
}

async function queryGeminiConversational(params: {
  apiKey: string;
  lang: Language;
  profile?: UserProfile;
  bmi: number | null;
  isPregnant: boolean;
  messages: ChatMessage[];
  fallbackPlan: WeeklyPlan;
}): Promise<{ reply: string; weeklyPlan?: WeeklyPlan; askToApply?: boolean } | null> {
  const { apiKey, lang, profile, bmi, isPregnant, messages, fallbackPlan } = params;
  const langName = lang === 'bengali' ? 'Bengali (বাংলা)' : lang === 'hinglish' ? 'Hinglish' : 'English';

  const systemInstruction = `You are BloomCare AI Dietitian, a friendly conversational assistant for women's health and Indian/Bengali home-cooked nutrition.
Always reply in ${langName}.
User profile: Name=${profile?.name || 'User'}, Age=${profile?.age || '?'}, Weight=${profile?.weight || '?'}kg, Height=${profile?.height || '?'}cm, BMI=${bmi ?? '?'}, Pregnant=${isPregnant ? 'YES' : 'no'}.

CRITICAL BEHAVIOR:
1. Talk naturally like a helpful dietitian in chat (NO stiff questionnaires).
2. If the user hasn't shared their goal or daily budget yet, warmly ask them in 1-2 short sentences (mentioning you can build a 7-day varied weekly plan for their exact budget and >=2 month timeline).
3. As soon as the user mentions a goal, budget, or asks for a diet plan or any change (like "I don't eat mid-morning", "make it veg", "swap dinner to khichdi"), AUTOMATICALLY understand their intent, update the 7-day varied weeklyPlan (every day must have different dishes!), and include nutrition per meal (cal, protein, carbs, fat, fiber, cost).
4. Whenever you generate or modify weeklyPlan, set "askToApply": true and end your reply by asking if they like it and if you should add/apply it to their daily plan.
5. Safety: If pregnant or BMI < 18.5, NEVER give a crash weight-loss diet; guide to safe nourishing meals.

Return ONLY valid JSON matching:
{
  "reply": "string (short friendly chat message in ${langName})",
  "askToApply": boolean,
  "weeklyPlan": {
    "days": [
      { "day": "Day 1 (Mon)", "meals": [ { "slot": "Breakfast", "time": "7:30–8:30 AM", "items": "...", "cost": 25, "cal": 310, "protein": 11, "carbs": 46, "fat": 8, "fiber": 4 } ] }
    ],
    "weeklyTarget": ${JSON.stringify(fallbackPlan.weeklyTarget)},
    "removedSlots": ["..."],
    "budgetPerDay": 120,
    "months": 2
  }
}
If you are just asking an initial question and not generating a plan yet, omit "weeklyPlan" and set "askToApply": false.`;

  const contents = messages
    .filter((m) => typeof (m?.content ?? m?.text) === 'string' && (m?.content ?? m?.text)!.trim() !== '')
    .slice(-10)
    .map((m) => ({
      role: m.role === 'assistant' || m.role === 'model' ? 'model' : 'user',
      parts: [{ text: String(m.content ?? m.text).trim().slice(0, 1500) }],
    }));

  if (contents.length === 0) return null;

  const models = ['gemini-2.5-flash', 'gemini-2.0-flash'];
  for (const model of models) {
    try {
      const generationConfig: Record<string, unknown> = {
        temperature: 0.5,
        maxOutputTokens: 4096,
        responseMimeType: 'application/json',
      };
      if (model.startsWith('gemini-2.5-')) {
        generationConfig.thinkingConfig = { thinkingBudget: 0 };
      }
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemInstruction }] },
            contents,
            generationConfig,
          }),
          signal: AbortSignal.timeout(22000),
        }
      );
      if (!res.ok) continue;
      const data = await res.json();
      const parts = Array.isArray(data?.candidates?.[0]?.content?.parts)
        ? data.candidates[0].content.parts
        : [];
      const joined = parts
        .filter((p: { thought?: boolean; text?: string }) => p && !p.thought && typeof p.text === 'string')
        .map((p: { text: string }) => p.text)
        .join('')
        .trim();
      const rawText = joined.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
      if (!rawText) continue;
      const parsed = JSON.parse(rawText);
      if (parsed && typeof parsed.reply === 'string') {
        const weeklyPlan = parsed.weeklyPlan && Array.isArray(parsed.weeklyPlan.days)
          ? {
              ...parsed.weeklyPlan,
              budgetPerDay: Number(parsed.weeklyPlan.budgetPerDay) || fallbackPlan.budgetPerDay,
              months: Number(parsed.weeklyPlan.months) || fallbackPlan.months,
            }
          : undefined;
        return {
          reply: parsed.reply,
          weeklyPlan,
          askToApply: Boolean(parsed.askToApply),
        };
      }
    } catch {
      // Try next model or fallback
    }
  }
  return null;
}

export async function POST(req: NextRequest) {
  try {
    // Enforce per-IP sliding-window rate limit (20 requests/hour)
    const clientIp = getClientIp(req);
    const rateLimit = checkRateLimit(clientIp);
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: 'Hourly diet chat limit reached. Please try again later.' },
        {
          status: 429,
          headers: { 'Retry-After': String(rateLimit.retryAfterSec ?? 60) },
        }
      );
    }

    let body: DietChatRequest;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
    }

    const lang = normalizeLanguage(body.language);
    const profile = body.profile && typeof body.profile === 'object' ? body.profile : {};
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const currentPlan = body.currentPlan || null;

    const isPregnant = String(profile?.pregnant ?? '').toLowerCase() === 'yes';
    const bmi = computeBmi(profile);
    const ctx = extractContextFromChat(messages, currentPlan);
    const isPureApproval = ctx.isApproval && Boolean(currentPlan);

    // Enforce server-side 2-per-week rolling limit for plan/budget generations
    if (!isPureApproval) {
      const weekly = checkWeeklyLimit(clientIp);
      if (!weekly.allowed) {
        return NextResponse.json(
          {
            error: 'Weekly limit reached (2 diet/budget plans per week).',
            resetAt: weekly.resetAt,
            retryAfterSec: weekly.retryAfterSec,
            limitReached: true,
          },
          {
            status: 429,
            headers: { 'Retry-After': String(weekly.retryAfterSec ?? 60) },
          }
        );
      }
    }

    // Safety guardrail if pregnant or BMI < 18.5 and user asks to lose weight
    if ((isPregnant || (bmi !== null && bmi < 18.5)) && ctx.goal === 'lose') {
      const safePlan = buildVariedWeeklyPlan({
        lang,
        goal: 'healthy',
        dietType: ctx.dietType,
        budget: ctx.budget,
        months: ctx.months,
        removedSlots: ctx.removedSlots,
        isPregnant,
      });
      const reply =
        lang === 'bengali'
          ? `⚠️ ${isPregnant ? 'আপনি গর্ভবতী' : `আপনার BMI (${bmi}) ১৮.৫-এর নিচে`} — তাই ওজন কমানোর ক্র্যাশ ডায়েট নিরাপদ নয়। আমি আপনার জন্য **₹${ctx.budget}/দিন** বাজেটে ৭ দিনের নিরাপদ ও পুষ্টিকর সাপ্তাহিক ডায়েট প্ল্যান তৈরি করেছি। আপনি চাইলে কোনো খাবার বদলাতে বলতে পারেন, অথবা এটি কি আপনার দৈনিক প্ল্যানে যোগ করব?`
          : lang === 'hinglish'
          ? `⚠️ ${isPregnant ? 'Aap pregnant hain' : `Aapka BMI (${bmi}) 18.5 se kam hai`} — isliye weight-loss diet safe nahi hai. Maine aapke liye **₹${ctx.budget}/day** budget mein 7 din ka safe nourishing plan banaya hai. Kya main ise aapke daily plan mein add kar doon?`
          : `⚠️ Because ${isPregnant ? 'you are pregnant' : `your BMI (${bmi}) is below 18.5`}, a weight-loss diet is not safe. I created a nourishing 7-day plan within **₹${ctx.budget}/day** instead. Would you like me to add this to your daily plan?`;

      recordWeeklyUsage(clientIp);
      return NextResponse.json({ reply, weeklyPlan: safePlan, askToApply: true, safetyBlocked: true });
    }

    const fallbackPlan = buildVariedWeeklyPlan({
      lang,
      goal: ctx.goal,
      dietType: ctx.dietType,
      budget: ctx.budget,
      months: ctx.months,
      removedSlots: ctx.removedSlots,
      isPregnant,
    });

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (apiKey) {
      const aiRes = await queryGeminiConversational({
        apiKey,
        lang,
        profile,
        bmi,
        isPregnant,
        messages,
        fallbackPlan,
      });
      if (aiRes) {
        if (aiRes.weeklyPlan && !isPureApproval) {
          recordWeeklyUsage(clientIp);
        }
        return NextResponse.json(aiRes);
      }
    }

    // Smart conversational fallback when GEMINI_API_KEY is not configured
    if (isPureApproval && currentPlan) {
      const reply =
        lang === 'bengali'
          ? 'দারুণ! ✅ আপনার ৭ দিনের সাপ্তাহিক ডায়েট প্ল্যানটি সেভ করা হয়েছে। নিচের **"📥 Log Today\'s Meals"** বাটনে চাপলেই আজকের খাবারগুলো আপনার ডেইলি ট্র্যাকারে যোগ হয়ে যাবে!'
          : lang === 'hinglish'
          ? 'Badhiya! ✅ Aapka 7-day weekly diet plan save ho gaya hai. Neeche **"📥 Log Today\'s Meals"** par click karke aaj ka khana daily tracker mein add kar sakti hain!'
          : 'Awesome! ✅ Your 7-day weekly diet plan is saved. Click **"📥 Log Today\'s Meals"** below anytime to add today’s meals straight into your daily tracker!';
      return NextResponse.json({ reply, weeklyPlan: currentPlan, askToApply: false, applied: true });
    }

    const removedNote = ctx.removedSlots.length
      ? lang === 'bengali'
        ? ` (${ctx.removedSlots.join(', ')} বাদ দেওয়া হয়েছে)`
        : ` (Removed: ${ctx.removedSlots.join(', ')})`
      : '';

    const reply =
      lang === 'bengali'
        ? `আপনার কথা বুঝেছি! আমি **₹${ctx.budget}/দিন** বাজেট এবং **${ctx.months} মাসের** লক্ষ্য অনুযায়ী প্রতিদিন আলাদা মেনুসহ **৭ দিনের সাপ্তাহিক ডায়েট প্ল্যান** তৈরি/আপডেট করেছি${removedNote}। নিচে পুরো সপ্তাহের পুষ্টিগুণ চার্ট দেখুন। সব পরিবর্তন ঠিক থাকলে কি আমি এটি আপনার দৈনিক প্ল্যানে যোগ করে দেব?`
        : lang === 'hinglish'
        ? `Samajh gayi! Maine aapke **₹${ctx.budget}/day** budget aur **${ctx.months} months** goal ke hisaab se har roz alag menu ke saath **7-day weekly diet plan** update kar diya hai${removedNote}. Neeche weekly nutrient chart dekhein — kya main ise aapke daily plan mein add kar doon?`
        : `Got it! I created/updated your **7-day varied weekly diet plan** for **₹${ctx.budget}/day** over **${ctx.months} months**${removedNote}. Check the weekly nutrient fulfillment chart below — shall I add this to your daily plan?`;

    recordWeeklyUsage(clientIp);
    return NextResponse.json({
      reply,
      weeklyPlan: fallbackPlan,
      askToApply: true,
      fallback: true,
    });
  } catch {
    return NextResponse.json({ error: 'Unable to process diet chat request.' }, { status: 500 });
  }
}
