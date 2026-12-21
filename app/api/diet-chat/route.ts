import { NextRequest, NextResponse } from 'next/server';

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

interface DietChatRequest {
  language?: string;
  profile?: UserProfile;
  goal?: string;
  budget?: number | string;
  reason?: string;
  months?: number | string;
  dietType?: string;
  customPrefs?: string;
  messages?: ChatMessage[];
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

function isWeightLossGoal(goal: unknown, messages?: ChatMessage[]): boolean {
  const g = typeof goal === 'string' ? goal.trim().toLowerCase() : '';
  if (g === 'lose' || /lose|weight.?loss|fat.?loss|slim|reduce/i.test(g)) {
    return true;
  }
  const lastUserMsg = Array.isArray(messages)
    ? [...messages]
        .reverse()
        .find((m) => (m?.role ?? 'user') === 'user')
    : undefined;
  const text = (lastUserMsg?.content ?? lastUserMsg?.text ?? '').toLowerCase();
  return /\b(crash diet|starve|fast weight loss|lose weight fast|skip meals)\b/.test(text);
}

function getSafetyRefusal(
  lang: Language,
  isPregnant: boolean,
  bmi: number | null,
  budget: number
): string {
  const reasonTag = isPregnant
    ? {
        bengali: 'আপনি বর্তমানে গর্ভবতী (Pregnant)',
        hinglish: 'Aap abhi pregnant hain',
        english: 'you are currently pregnant',
      }
    : {
        bengali: `আপনার BMI (${bmi}) ১৮.৫-এর নিচে (Underweight)`,
        hinglish: `aapka BMI (${bmi}) 18.5 se kam hai (Underweight)`,
        english: `your BMI (${bmi}) is below 18.5 (Underweight)`,
      };

  const b1 = Math.round(budget * 0.2);
  const b2 = Math.round(budget * 0.12);
  const b3 = Math.round(budget * 0.35);
  const b4 = Math.round(budget * 0.13);
  const b5 = Math.max(10, budget - (b1 + b2 + b3 + b4));

  if (lang === 'bengali') {
    return `⚠️ **নিরাপদ পুষ্টি সতর্কতা (Safety Guidance)**
${reasonTag.bengali} — তাই কোনোভাবেই ওজন কমানোর বা ক্র্যাশ ডায়েট করা নিরাপদ নয়। সুস্থ মা ও শিশুর/শরীরের জন্য পর্যাপ্ত ক্যালোরি, আয়রন, ক্যালসিয়াম, ফলিক অ্যাসিড ও প্রোটিন প্রয়োজন।

আপনার দৈনিক **₹${budget}** বাজেটে নিরাপদ ও পুষ্টিকর ভারতীয়/বাঙালি খাদ্যতালিকা:
• **সকালের নাশতা (Breakfast) (~₹${b1}):** ২টি আটার রুটি বা চিঁড়ে/ওটস + ১টি সেদ্ধ ডিম বা ছানা/প্যালং ডাল
• **মিড-মর্নিং (Mid-Morning) (~₹${b2}):** ১টি পাকা কলা বা পেয়ারা + ভেজানো ছোলা/বাদাম
• **দুপুরের খাবার (Lunch) (~₹${b3}):** ভাত + ঘন মসুর/মুগ ডাল + সবুজ শাকসবজি + মাছ/ডিম/সয়াবিন + ১ চামচ লেবু
• **বিকেলের টিফিন (Evening Tiffin) (~₹${b4}):** ১ গ্লাস দুধ বা টক দই + মুড়ি/ছাতুর শরবত
• **রাতের খাবার (Dinner) (~₹${b5}):** ২-৩টি রুটি + ডাল বা সবজি + ডিম/পনির/মাছ

🩺 অনুগ্রহ করে কোনো ডায়েট শুরু করার আগে আপনার ডাক্তারের পরামর্শ নিন। আপনি চাইলে এই খাবারের বিকল্প বা রেসিপি জানতে পারেন!`;
  }

  if (lang === 'hinglish') {
    return `⚠️ **Safe Nutrition Alert**
${reasonTag.hinglish} — isliye crash dieting ya weight loss bilkul safe nahi hai. Aapke aur baby/body ke liye balanced calories, iron, calcium, folate aur protein zaroori hai.

Aapke daily **₹${budget}** budget mein safe Indian/Bengali nutrition plan:
• **Breakfast (~₹${b1}):** 2 atta roti ya poha/chira + 1 boiled egg ya dahi/paneer
• **Mid-Morning (~₹${b2}):** 1 seasonal fruit (kela/amrood) + bhige chane/moongfali
• **Lunch (~₹${b3}):** Chawal + gaadhi dal (masoor/moong) + hari sabzi + fish/egg/soya + nimbu
• **Evening Tiffin (~₹${b4}):** 1 glass doodh ya dahi + sattu/murmura
• **Dinner (~₹${b5}):** 2-3 roti + dal ya sabzi + anda/paneer

🩺 Koi bhi diet follow karne se pehle apne doctor se zaroor consult karein. Aap aur koi sawal pooch sakte hain!`;
  }

  return `⚠️ **Safe Nutrition Guidance**
Because ${reasonTag.english}, crash dieting or calorie-restricted weight loss is unsafe and strongly discouraged. Instead, your body needs steady nourishment rich in protein, iron, calcium, and folate.

Here is a safe, nourishing Indian/Bengali meal plan within your **₹${budget}/day** budget:
• **Breakfast (~₹${b1}):** 2 whole-wheat rotis or vegetable poha/chira + 1 boiled egg or paneer/curd
• **Mid-Morning (~₹${b2}):** 1 seasonal fruit (banana/guava) + soaked Bengal gram or peanuts
• **Lunch (~₹${b3}):** Rice + thick masoor/moong dal + leafy greens + fish/egg/soya chunks + lemon
• **Evening Tiffin (~₹${b4}):** 1 glass milk or curd + roasted chana/sattu drink
• **Dinner (~₹${b5}):** 2–3 rotis + dal or seasonal sabzi + egg/paneer/fish

🩺 Please consult your doctor or obstetrician before making major dietary changes. Ask me if you'd like affordable swaps!`;
}

function buildFallbackPlan(params: {
  lang: Language;
  budget: number;
  goal: string;
  reason: string;
  months: number;
  dietType: string;
  customPrefs: string;
  isPregnant: boolean;
  bmi: number | null;
  lastUserQuestion: string;
}): string {
  const { lang, budget, goal, reason, months, dietType, customPrefs, isPregnant, bmi, lastUserQuestion } = params;
  const b1 = Math.round(budget * 0.22);
  const b2 = Math.round(budget * 0.1);
  const b3 = Math.round(budget * 0.35);
  const b4 = Math.round(budget * 0.11);
  const b5 = Math.max(10, budget - (b1 + b2 + b3 + b4));
  const total = b1 + b2 + b3 + b4 + b5;

  const isVeg = dietType === 'veg';
  const isEgg = dietType === 'egg';
  const isLose = goal === 'lose' && !isPregnant;
  const isGain = goal === 'gain';

  // Nutrition estimates per meal [cal, protein(g), carbs(g), fat(g), fiber(g)]
  const n1 = isLose ? [280, 11, 42, 7, 5] : isGain ? [420, 15, 58, 13, 6] : [330, 13, 46, 9, 5];
  const n2 = [145, 5, 24, 3, 4];
  const n3 = isLose ? [460, 22, 62, 11, 9] : isGain ? [650, 28, 86, 18, 10] : [530, 24, 72, 13, 9];
  const n4 = [170, 7, 25, 4, 4];
  const n5 = isLose ? [320, 16, 40, 9, 7] : isGain ? [480, 22, 62, 14, 8] : [390, 18, 50, 11, 7];

  const totCal = n1[0] + n2[0] + n3[0] + n4[0] + n5[0];
  const totPro = n1[1] + n2[1] + n3[1] + n4[1] + n5[1];
  const totCarb = n1[2] + n2[2] + n3[2] + n4[2] + n5[2];
  const totFat = n1[3] + n2[3] + n3[3] + n4[3] + n5[3];
  const totFib = n1[4] + n2[4] + n3[4] + n4[4] + n5[4];

  const isFollowUp = lastUserQuestion.length > 0;
  const fmtN = (n: number[]) => `🔥 ${n[0]} kcal | 🥩 Protein: ${n[1]}g | 🍚 Carbs: ${n[2]}g | 🧈 Fat: ${n[3]}g | 🌾 Fiber: ${n[4]}g`;

  if (lang === 'bengali') {
    const bfItem = isVeg
      ? 'ওটস/চিঁড়ে (৪০ গ্রাম) বা ২টি আটার রুটি + ৫০ গ্রাম ছানা/টক দই'
      : '২টি আটার রুটি বা চিঁড়ে/ওটস + ১টি সেদ্ধ ডিম (বা ৫০ গ্রাম ছানা)';
    const lnProtein = isVeg ? '৫০ গ্রাম সয়াবিন/পনির' : isEgg ? '১–২টি ডিম বা ৫০ গ্রাম সয়াবিন' : 'মাছ (রুই/কাতলা ১ পিস) বা ডিম/সয়াবিন';
    const dnProtein = isVeg ? '৫০ গ্রাম পনির বা সয়াবিন' : '১টি ডিম বা ৫০ গ্রাম পনির/সয়াবিন';

    const intro = isFollowUp
      ? `আপনার কাস্টমাইজেশন/প্রশ্ন ("${lastUserQuestion}") এবং **₹${budget}/দিন** বাজেট (${months} মাসের লক্ষ্য) অনুযায়ী আপডেট করা ডায়েট প্ল্যান:`
      : `আপনার **${months} মাসের** কাস্টমাইজড ডায়েট চার্ট (দৈনিক বাজেট: **₹${budget}**, ধরন: ${isVeg ? 'সম্পূর্ণ নিরামিষ' : isEgg ? 'ডিমসহ নিরামিষ' : 'আমিষ'}, লক্ষ্য: ${goal || 'সুস্থ জীবনযাপন'}${reason ? `, কারণ: ${reason}` : ''}):`;
    const prefLine = customPrefs ? `\n✏️ *আপনার পছন্দ/নোট:* ${customPrefs}` : '';
    const pregNote = isPregnant
      ? '\n🤰 *গর্ভাবস্থার টিপস: আয়রন ও ফলিক অ্যাসিড সমৃদ্ধ শাকসবজি, ডাল এবং পর্যাপ্ত জল পান করুন।*'
      : bmi !== null
      ? `\n📊 *আপনার বর্তমান BMI: ${bmi}*`
      : '';

    return `${intro}${prefLine}${pregNote}

• **সকাল ৭:৩০–৮:৩০ (Breakfast) (~₹${b1}):** ${bfItem}
  ↳ ${fmtN(n1)}
• **সকাল ১০:৩০–১১:০০ (Mid-Morning) (~₹${b2}):** ১টি মৌসুমি ফল (কলা/পেয়ারা) + ৩০ গ্রাম ভেজানো ছোলা
  ↳ ${fmtN(n2)}
• **দুপুর ১:০০–২:০০ (Lunch) (~₹${b3}):** ভাত (${isLose ? '১ কাপ' : '১.৫ কাপ'}) + ঘন মসুর/মুগ ডাল + শাকসবজি + ${lnProtein} + লেবু সালাদ
  ↳ ${fmtN(n3)}
• **বিকেল ৪:৩০–৫:৩০ (Evening Tiffin) (~₹${b4}):** মুড়ি (৩০ গ্রাম) বা ছাতুর শরবত / ভাজা ছোলা + চিনি ছাড়া চা
  ↳ ${fmtN(n4)}
• **রাত ৮:০০–৯:০০ (Dinner) (~₹${b5}):** ২টি আটার রুটি + সবজি/ডাল + ${dnProtein}
  ↳ ${fmtN(n5)}

📊 **দৈনিক মোট পুষ্টি (Daily Total):** 🔥 ${totCal} kcal | 🥩 Protein: ${totPro}g | 🍚 Carbs: ${totCarb}g | 🧈 Fat: ${totFat}g | 🌾 Fiber: ${totFib}g
💰 **মোট আনুমানিক দৈনিক খরচ:** ~₹${total} (আপনার ₹${budget} বাজেটের মধ্যে)
⏳ **সময়সীমা:** অন্তত ${months} মাস মেনে চলুন ও প্রতিদিন ২.৫–৩ লিটার জল পান করুন।`;
  }

  if (lang === 'hinglish') {
    const bfItem = isVeg
      ? 'Oats/Poha (40g) ya 2 atta roti + 50g paneer/dahi'
      : '2 atta roti ya poha/oats + 1 boiled egg (ya 50g paneer/dahi)';
    const lnProtein = isVeg ? '50g soya chunks/paneer' : isEgg ? '1-2 boiled eggs ya soya' : '1 piece fish/chicken ya egg/soya';
    const dnProtein = isVeg ? '50g paneer/soya' : '1 egg ya 50g paneer/soya';

    const intro = isFollowUp
      ? `Aapke customization/sawal ("${lastUserQuestion}") aur **₹${budget}/day** budget (${months} months plan) ke hisaab se updated plan:`
      : `Aapka **${months} mahine** ka customized diet plan (Budget: **₹${budget}/day**, Type: ${isVeg ? 'Pure Veg' : isEgg ? 'Eggetarian' : 'Non-Veg'}, Goal: ${goal || 'Healthy'}${reason ? `, Reason: ${reason}` : ''}):`;
    const prefLine = customPrefs ? `\n✏️ *Aapki preference:* ${customPrefs}` : '';
    const pregNote = isPregnant
      ? '\n🤰 *Pregnancy tip: Iron, calcium aur folate ke liye hari sabzi, dal aur doodh/dahi zaroor lein.*'
      : bmi !== null
      ? `\n📊 *Current BMI: ${bmi}*`
      : '';

    return `${intro}${prefLine}${pregNote}

• **7:30–8:30 AM (Breakfast) (~₹${b1}):** ${bfItem}
  ↳ ${fmtN(n1)}
• **10:30–11:00 AM (Mid-Morning) (~₹${b2}):** 1 seasonal fruit (kela/amrood) + 30g bhige chane
  ↳ ${fmtN(n2)}
• **1:00–2:00 PM (Lunch) (~₹${b3}):** Chawal (${isLose ? '1 cup' : '1.5 cup'}) + masoor/moong dal + hari sabzi + ${lnProtein} + nimbu salad
  ↳ ${fmtN(n3)}
• **4:30–5:30 PM (Evening Tiffin) (~₹${b4}):** Murmura (30g) / sattu drink ya bhuna chana + bina cheeni chai
  ↳ ${fmtN(n4)}
• **8:00–9:00 PM (Dinner) (~₹${b5}):** 2 atta roti + dal/sabzi + ${dnProtein}
  ↳ ${fmtN(n5)}

📊 **Daily Total Nutrition:** 🔥 ${totCal} kcal | 🥩 Protein: ${totPro}g | 🍚 Carbs: ${totCarb}g | 🧈 Fat: ${totFat}g | 🌾 Fiber: ${totFib}g
💰 **Estimated Daily Cost:** ~₹${total} (aapke ₹${budget} budget ke andar)
⏳ **Timeline:** Kam se kam ${months} months tak consistent rahein aur roz 2.5–3L paani piyein.`;
  }

  const bfItem = isVeg
    ? 'Vegetable oats/poha (40g) or 2 whole-wheat rotis + 50g paneer/curd'
    : 'Vegetable poha/oats or 2 whole-wheat rotis + 1 boiled egg (or curd)';
  const lnProtein = isVeg ? '50g soya chunks/paneer' : isEgg ? '1–2 eggs or 50g soya chunks' : '1 piece fish/chicken or egg/soya';
  const dnProtein = isVeg ? '50g paneer or soya' : '1 egg or 50g paneer/soya';

  const intro = isFollowUp
    ? `Updated plan based on your customization/question ("${lastUserQuestion}") and **₹${budget}/day** budget (${months}-month plan):`
    : `Your **${months}-month** customized diet plan (Budget: **₹${budget}/day**, Type: ${isVeg ? 'Vegetarian' : isEgg ? 'Eggetarian' : 'Non-Veg'}, Goal: ${goal || 'Healthy'}${reason ? `, Reason: ${reason}` : ''}):`;
  const prefLine = customPrefs ? `\n✏️ *Your Preferences:* ${customPrefs}` : '';
  const pregNote = isPregnant
    ? '\n🤰 *Pregnancy note: Prioritize iron, calcium, and folate-rich foods like leafy greens, dal, dairy, and protein.*'
    : bmi !== null
    ? `\n📊 *Current BMI: ${bmi}*`
    : '';

  return `${intro}${prefLine}${pregNote}

• **7:30–8:30 AM (Breakfast) (~₹${b1}):** ${bfItem}
  ↳ ${fmtN(n1)}
• **10:30–11:00 AM (Mid-Morning) (~₹${b2}):** 1 seasonal fruit (banana/guava) + 30g soaked Bengal gram
  ↳ ${fmtN(n2)}
• **1:00–2:00 PM (Lunch) (~₹${b3}):** Rice (${isLose ? '1 cup' : '1.5 cups'}) + thick masoor/moong dal + leafy sabzi + ${lnProtein} + lemon salad
  ↳ ${fmtN(n3)}
• **4:30–5:30 PM (Evening Tiffin) (~₹${b4}):** Roasted chana / murmura (30g) or sattu drink + unsweetened tea
  ↳ ${fmtN(n4)}
• **8:00–9:00 PM (Dinner) (~₹${b5}):** 2 whole-wheat rotis + dal or mixed veg + ${dnProtein}
  ↳ ${fmtN(n5)}

📊 **Daily Total Nutrition:** 🔥 ${totCal} kcal | 🥩 Protein: ${totPro}g | 🍚 Carbs: ${totCarb}g | 🧈 Fat: ${totFat}g | 🌾 Fiber: ${totFib}g
💰 **Estimated Daily Cost:** ~₹${total} (within your ₹${budget} budget)
⏳ **Timeline:** Stay consistent for at least ${months} months with 2.5–3L daily water intake.`;
}

async function queryGeminiDietChat(params: {
  apiKey: string;
  lang: Language;
  profile?: UserProfile;
  goal: string;
  budget: number;
  reason: string;
  months: number;
  dietType: string;
  customPrefs: string;
  bmi: number | null;
  isPregnant: boolean;
  messages: ChatMessage[];
}): Promise<string | null> {
  const { apiKey, lang, profile, goal, budget, reason, months, dietType, customPrefs, bmi, isPregnant, messages } = params;

  const langInstruction =
    lang === 'bengali'
      ? 'Respond strictly in natural Bengali script (বাংলা). Use clear bullet points and ₹ for prices.'
      : lang === 'hinglish'
      ? 'Respond strictly in friendly Hinglish (Hindi words in English/Roman script mixed with simple English). Use clear bullet points and ₹ for prices.'
      : 'Respond strictly in clear, warm English. Use clear bullet points and ₹ for prices.';

  const systemInstruction = `You are BloomCare AI Nutritionist, a compassionate women's health & budget dietitian specializing in Indian & Bengali home-cooked food.
${langInstruction}

User Context:
- Name: ${profile?.name || 'User'}
- Age: ${profile?.age || 'Unknown'}, Weight: ${profile?.weight || 'Unknown'} kg, Height: ${profile?.height || 'Unknown'} cm, BMI: ${bmi ?? 'Unknown'}
- Pregnancy status: ${isPregnant ? `Pregnant (${profile?.weeks || '?'} weeks)` : profile?.pregnant || 'no'}
- Goal: ${goal || 'healthy'}
- Diet Type: ${dietType || 'nonveg'} (strictly respect veg / eggetarian / non-veg)
- Custom Preferences / Dislikes: ${customPrefs || 'None specified'}
- Daily Food Budget: ₹${budget} per day (CRITICAL: You MUST design the plan to fit ~₹${budget}/day, showing estimated ₹ cost per meal and total ~₹${budget}. Never default to ₹100 unless the user's budget is 100.)
- Reason: ${reason || 'General wellness'}
- Timeline: ${months} months (sustainable, minimum 2 months)

Rules:
1. Safety first: Never recommend crash diets, starvation, or unsafe weight loss, especially if pregnant or BMI < 18.5.
2. When generating or customizing a diet plan, always structure it into 5 timed meals:
   - Breakfast (7:30–8:30 AM)
   - Mid-Morning (10:30–11:00 AM)
   - Lunch (1:00–2:00 PM)
   - Evening Tiffin (4:30–5:30 PM)
   - Dinner (8:00–9:00 PM)
3. CRITICAL: For EVERY meal, you MUST show: exact food items & quantities, estimated ₹ cost, and exact nutrition breakdown: Calories (kcal), Protein (g), Carbs (g), Fat (g), and Fiber (g). At the end, show the **Daily Total** (Total kcal, Protein g, Carbs g, Fat g, Fiber g, and Total ₹).
4. If the user asks to customize any meal or swap foods in the chat, immediately regenerate the affected meal(s) or full plan with updated calories, protein, carbs, fat, fiber, and ₹ cost.`;

  const contents = messages
    .filter((m) => typeof (m?.content ?? m?.text) === 'string' && (m?.content ?? m?.text)!.trim() !== '')
    .slice(-12)
    .map((m) => ({
      role: m.role === 'assistant' || m.role === 'model' ? 'model' : 'user',
      parts: [{ text: String(m.content ?? m.text).trim().slice(0, 1500) }],
    }));

  if (contents.length === 0) {
    contents.push({
      role: 'user',
      parts: [
        {
          text: `Please create my ${months}-month personalized diet plan for my goal (${goal}) within my ₹${budget}/day budget. Reason: ${reason || 'better health'}.`,
        },
      ],
    });
  }

  const models = ['gemini-2.5-flash', 'gemini-2.0-flash'];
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
            systemInstruction: { parts: [{ text: systemInstruction }] },
            contents,
            generationConfig: {
              temperature: 0.6,
              maxOutputTokens: 1200,
            },
          }),
          signal: AbortSignal.timeout(15000),
        }
      );

      if (!res.ok) continue;
      const data = await res.json();
      const text: string | undefined = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (text && text.trim()) {
        return text.trim();
      }
    } catch {
      // Try next model or fall back
    }
  }

  return null;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as DietChatRequest | null;
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }

    const lang = normalizeLanguage(body.language);
    const profile = body.profile && typeof body.profile === 'object' ? body.profile : {};
    const goal = typeof body.goal === 'string' ? body.goal.trim().slice(0, 120) : 'healthy';
    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 300) : '';
    const parsedBudget = Number(body.budget);
    const budget = Number.isFinite(parsedBudget) && parsedBudget >= 20 ? Math.round(parsedBudget) : 120;
    const parsedMonths = Number(body.months);
    const months = Number.isFinite(parsedMonths) ? Math.max(2, Math.round(parsedMonths)) : 2;
    const dietType = typeof body.dietType === 'string' ? body.dietType.trim().toLowerCase().slice(0, 20) : 'nonveg';
    const customPrefs = typeof body.customPrefs === 'string' ? body.customPrefs.trim().slice(0, 300) : '';
    const messages = Array.isArray(body.messages) ? body.messages : [];

    const isPregnant = String(profile?.pregnant ?? '').toLowerCase() === 'yes';
    const bmi = computeBmi(profile);
    const loseGoal = isWeightLossGoal(goal, messages);

    // Safety guardrail: refuse crash weight loss if pregnant or BMI < 18.5
    if ((isPregnant || (bmi !== null && bmi < 18.5)) && loseGoal) {
      const reply = getSafetyRefusal(lang, isPregnant, bmi, budget);
      return NextResponse.json({
        reply,
        safetyBlocked: true,
        fallback: false,
      });
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (apiKey) {
      const aiReply = await queryGeminiDietChat({
        apiKey,
        lang,
        profile,
        goal,
        budget,
        reason,
        months,
        dietType,
        customPrefs,
        bmi,
        isPregnant,
        messages,
      });
      if (aiReply) {
        return NextResponse.json({
          reply: aiReply,
          safetyBlocked: false,
          fallback: false,
        });
      }
    }

    const lastUserMsg = [...messages].reverse().find((m) => (m?.role ?? 'user') === 'user');
    const lastUserQuestion =
      messages.length > 1 ? String(lastUserMsg?.content ?? lastUserMsg?.text ?? '').trim() : '';

    const fallbackReply = buildFallbackPlan({
      lang,
      budget,
      goal,
      reason,
      months,
      dietType,
      customPrefs,
      isPregnant,
      bmi,
      lastUserQuestion,
    });

    return NextResponse.json({
      reply: fallbackReply,
      safetyBlocked: false,
      fallback: true,
    });
  } catch {
    return NextResponse.json(
      { error: 'Unable to generate diet guidance right now' },
      { status: 500 }
    );
  }
}
