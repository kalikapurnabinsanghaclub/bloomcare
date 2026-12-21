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
  isPregnant: boolean;
  bmi: number | null;
  lastUserQuestion: string;
}): string {
  const { lang, budget, goal, reason, months, isPregnant, bmi, lastUserQuestion } = params;
  const b1 = Math.round(budget * 0.22);
  const b2 = Math.round(budget * 0.1);
  const b3 = Math.round(budget * 0.35);
  const b4 = Math.round(budget * 0.11);
  const b5 = Math.max(10, budget - (b1 + b2 + b3 + b4));
  const total = b1 + b2 + b3 + b4 + b5;

  const isFollowUp = lastUserQuestion.length > 0;

  if (lang === 'bengali') {
    const intro = isFollowUp
      ? `আপনার প্রশ্ন ("${lastUserQuestion}") এবং **₹${budget}/দিন** বাজেট (${months} মাসের লক্ষ্য) অনুযায়ী পরামর্শ:`
      : `আপনার **${months} মাসের** পরিকল্পনার জন্য ব্যক্তিগত ডায়েট চার্ট (দৈনিক বাজেট: **₹${budget}**, লক্ষ্য: ${goal || 'সুস্থ জীবনযাপন'}${reason ? `, কারণ: ${reason}` : ''}):`;
    const pregNote = isPregnant
      ? '\n🤰 *গর্ভাবস্থার জন্য বিশেষ টিপস: আয়রন ও ফলিক অ্যাসিড সমৃদ্ধ শাকসবজি, ডাল এবং পর্যাপ্ত জল পান করুন।*'
      : bmi !== null
      ? `\n📊 *আপনার বর্তমান BMI: ${bmi}*`
      : '';

    return `${intro}${pregNote}

• **সকালের নাশতা (Breakfast) (~₹${b1}):** চিঁড়ে/ওটস বা ২টি আটার রুটি + ১টি সেদ্ধ ডিম বা ছানা/টক দই
• **মিড-মর্নিং (Mid-Morning) (~₹${b2}):** ১টি মৌসুমি ফল (কলা/পেয়ারা) + ভেজানো ছোলা
• **দুপুরের খাবার (Lunch) (~₹${b3}):** ভাত (১-১.৫ কাপ) + মসুর/মুগ ডাল + শাকসবজি + মাছ/ডিম/সয়াবিন + সালাদ ও লেবু
• **বিকেলের টিফিন (Evening Tiffin) (~₹${b4}):** মুড়ি/ছাতুর শরবত বা ভাজা ছোলা + চিনি ছাড়া চা
• **রাতের খাবার (Dinner) (~₹${b5}):** ২টি আটার রুটি + সবজি/ডাল + ১টি ডিম বা ৫০ গ্রাম পনির/সয়াবিন

💰 **মোট আনুমানিক দৈনিক খরচ:** ~₹${total} (আপনার ₹${budget} বাজেটের মধ্যে)
⏳ **সময়সীমা:** অন্তত ${months} মাস ধারাবাহিকভাবে মেনে চলুন এবং প্রতিদিন ২.৫–৩ লিটার জল পান করুন।`;
  }

  if (lang === 'hinglish') {
    const intro = isFollowUp
      ? `Aapke sawal ("${lastUserQuestion}") aur **₹${budget}/day** budget (${months} months plan) ke hisab se guidance:`
      : `Aapka **${months} mahine** ka personalized Indian/Bengali diet plan (Daily budget: **₹${budget}**, Goal: ${goal || 'Healthy'} ${reason ? `, Reason: ${reason}` : ''}):`;
    const pregNote = isPregnant
      ? '\n🤰 *Pregnancy tip: Iron, calcium aur folate ke liye hari sabzi, dal aur doodh/dahi zaroor lein.*'
      : bmi !== null
      ? `\n📊 *Aapka current BMI: ${bmi}*`
      : '';

    return `${intro}${pregNote}

• **Breakfast (~₹${b1}):** Poha/Chira ya 2 atta roti + 1 boiled egg ya dahi
• **Mid-Morning (~₹${b2}):** 1 seasonal fruit (kela/amrood) + bhige chane
• **Lunch (~₹${b3}):** Chawal + masoor/moong dal + hari sabzi + fish/egg/soya chunks + nimbu salad
• **Evening Tiffin (~₹${b4}):** Bhuna chana / murmura ya sattu + bina cheeni chai
• **Dinner (~₹${b5}):** 2 atta roti + dal/sabzi + 1 egg ya soya/paneer

💰 **Estimated Daily Cost:** ~₹${total} (aapke ₹${budget} budget ke andar)
⏳ **Timeline:** Kam se kam ${months} months tak consistent rahein aur roz 2.5–3L paani piyein.`;
  }

  const intro = isFollowUp
    ? `Based on your question ("${lastUserQuestion}") and **₹${budget}/day** budget (${months}-month plan):`
    : `Your **${months}-month** personalized Indian/Bengali diet plan (Daily budget: **₹${budget}**, Goal: ${goal || 'Healthy & Balanced'}${reason ? `, Reason: ${reason}` : ''}):`;
  const pregNote = isPregnant
    ? '\n🤰 *Pregnancy note: Prioritize iron, calcium, and folate-rich foods like leafy greens, dal, eggs/fish, and dairy.*'
    : bmi !== null
    ? `\n📊 *Current BMI: ${bmi}*`
    : '';

  return `${intro}${pregNote}

• **Breakfast (~₹${b1}):** Vegetable poha/chira or 2 whole-wheat rotis + 1 boiled egg or curd
• **Mid-Morning (~₹${b2}):** 1 seasonal fruit (banana/guava) + soaked Bengal gram
• **Lunch (~₹${b3}):** Rice + thick masoor/moong dal + seasonal leafy sabzi + fish/egg/soya chunks + lemon salad
• **Evening Tiffin (~₹${b4}):** Roasted chana / murmura or sattu drink + unsweetened tea
• **Dinner (~₹${b5}):** 2 whole-wheat rotis + dal or mixed veg + 1 egg or 50g paneer/soya

💰 **Estimated Daily Cost:** ~₹${total} (matching your ₹${budget} budget)
⏳ **Timeline:** Stay consistent for at least ${months} months alongside 2.5–3L daily water intake and light daily movement.`;
}

async function queryGeminiDietChat(params: {
  apiKey: string;
  lang: Language;
  profile?: UserProfile;
  goal: string;
  budget: number;
  reason: string;
  months: number;
  bmi: number | null;
  isPregnant: boolean;
  messages: ChatMessage[];
}): Promise<string | null> {
  const { apiKey, lang, profile, goal, budget, reason, months, bmi, isPregnant, messages } = params;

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
- Daily Food Budget: ₹${budget} per day (CRITICAL: You MUST design the plan to fit ~₹${budget}/day, showing estimated ₹ cost per meal and total ~₹${budget}. Never default to ₹100 unless the user's budget is 100.)
- Reason: ${reason || 'General wellness'}
- Timeline: ${months} months (sustainable, minimum 2 months)

Rules:
1. Safety first: Never recommend crash diets, starvation, or unsafe weight loss, especially if pregnant or BMI < 18.5.
2. When generating a diet plan, always structure it into 5 meals: Breakfast, Mid-Morning, Lunch, Evening Tiffin, Dinner, with practical affordable Indian/Bengali foods (rice, roti, dal, egg, fish, soya, seasonal sabzi, chana, curd, banana, etc.) and estimated ₹ cost per meal summing close to ₹${budget}.
3. If the user asks a follow-up question in the chat history, answer it directly and concisely while respecting their budget (₹${budget}/day), timeline (${months} months), and chosen language.`;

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
