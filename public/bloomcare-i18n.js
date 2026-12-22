/* BloomCare Native i18n Module (en / bn / hi) */
(function () {
  'use strict';

  var STORAGE_KEY = 'bc_lang';
  var SUPPORTED = { en: true, bn: true, hi: true };

  var TABS = {
    profile:   { en: '👤 Profile',   bn: '👤 প্রোফাইল',   hi: '👤 प्रोफ़ाइल' },
    medical:   { en: '🏥 Medical',   bn: '🏥 মেডিকেল',    hi: '🏥 मेडिकल' },
    period:    { en: '🩸 Period',    bn: '🩸 পিরিয়ড',    hi: '🩸 पीरियड' },
    safe:      { en: '💛 Safe Days', bn: '💛 নিরাপদ দিন', hi: '💛 सुरक्षित दिन' },
    water:     { en: '💧 Water',     bn: '💧 জল',         hi: '💧 पानी' },
    medicine:  { en: '💊 Medicine',  bn: '💊 ওষুধ',       hi: '💊 दवाइयाँ' },
    nutrition: { en: '🍽️ Nutrition', bn: '🍽️ পুষ্টি',     hi: '🍽️ पोषण' }
  };

  var CARDS = {
    '👤 My Health Profile': {
      en: '👤 My Health Profile',
      bn: '👤 আমার স্বাস্থ্য প্রোফাইল',
      hi: '👤 मेरी स्वास्थ्य प्रोफ़ाइल'
    },
    '📊 BMI Analysis': {
      en: '📊 BMI Analysis',
      bn: '📊 বিএমআই বিশ্লেষণ',
      hi: '📊 बीएमआई विश्लेषण'
    },
    '🏥 Medical Conditions': {
      en: '🏥 Medical Conditions',
      bn: '🏥 স্বাস্থ্যগত সমস্যা',
      hi: '🏥 स्वास्थ्य समस्याएँ'
    },
    '👨‍⚕️ My Doctor': {
      en: '👨‍⚕️ My Doctor',
      bn: '👨‍⚕️ আমার ডাক্তার',
      hi: '👨‍⚕️ मेरे डॉक्टर'
    },
    '📋 Prescription / Lab Reports': {
      en: '📋 Prescription / Lab Reports',
      bn: '📋 প্রেসক্রিপশন / ল্যাব রিপোর্ট',
      hi: '📋 प्रिस्क्रिप्शन / लैब रिपोर्ट'
    },
    '🖨️ Doctor Visit Summary': {
      en: '🖨️ Doctor Visit Summary',
      bn: '🖨️ ডাক্তার দেখানোর সারাংশ',
      hi: '🖨️ डॉक्टर विज़िट सारांश'
    },
    '🗓️ Cycle Setup': {
      en: '🗓️ Cycle Setup',
      bn: '🗓️ সাইকেল সেটআপ',
      hi: '🗓️ साइकिल सेटअप'
    },
    '📅 Cycle Calendar': {
      en: '📅 Cycle Calendar',
      bn: '📅 সাইকেল ক্যালেন্ডার',
      hi: '📅 साइकिल कैलेंडर'
    },
    "💛 Today's Safety Check": {
      en: "💛 Today's Safety Check",
      bn: '💛 আজকের নিরাপত্তা যাচাই',
      hi: '💛 आज की सुरक्षा जाँच'
    },
    '📖 Cycle Phases Guide': {
      en: '📖 Cycle Phases Guide',
      bn: '📖 সাইকেল পর্যায় নির্দেশিকা',
      hi: '📖 साइकिल चरण मार्गदर्शिका'
    },
    '🎯 Set Daily Goal': {
      en: '🎯 Set Daily Goal',
      bn: '🎯 দৈনিক লক্ষ্য নির্ধারণ',
      hi: '🎯 दैनिक लक्ष्य सेट करें'
    },
    "💧 Today's Intake": {
      en: "💧 Today's Intake",
      bn: '💧 আজকের জল পান',
      hi: '💧 आज का पानी सेवन'
    },
    '➕ Add Medicine Reminder': {
      en: '➕ Add Medicine Reminder',
      bn: '➕ ওষুধের রিমাইন্ডার যোগ করুন',
      hi: '➕ दवा रिमाइंडर जोड़ें'
    },
    '📋 My Medicines': {
      en: '📋 My Medicines',
      bn: '📋 আমার ওষুধসমূহ',
      hi: '📋 मेरी दवाइयाँ'
    },
    '🔍 Add Food to Meal': {
      en: '🔍 Add Food to Meal',
      bn: '🔍 খাবারে আইটেম যোগ করুন',
      hi: '🔍 भोजन में खाना जोड़ें'
    },
    '📈 Daily Goal Progress': {
      en: '📈 Daily Goal Progress',
      bn: '📈 দৈনিক লক্ষ্যের অগ্রগতি',
      hi: '📈 दैनिक लक्ष्य प्रगति'
    },
    '🤖 AI Diet & Budget Planner': {
      en: '🤖 AI Diet & Budget Planner',
      bn: '🤖 এআই ডায়েট ও বাজেট প্ল্যানার',
      hi: '🤖 एआई डाइट और बजट प्लानर'
    },
    '📸 Scan Prescription / Lab Report': {
      en: '📸 Scan Prescription / Lab Report',
      bn: '📸 প্রেসক্রিপশন / ল্যাব রিপোর্ট স্ক্যান',
      hi: '📸 प्रिस्क्रिप्शन / लैब रिपोर्ट स्कैन'
    },
    '🩸 Period History': {
      en: '🩸 Period History',
      bn: '🩸 পিরিয়ডের ইতিহাস',
      hi: '🩸 पीरियड इतिहास'
    }
  };

  var BUTTONS = {
    'Sign In': { en: 'Sign In', bn: 'সাইন ইন', hi: 'साइन इन' },
    'Create Account': { en: 'Create Account', bn: 'অ্যাকাউন্ট তৈরি করুন', hi: 'खाता बनाएँ' },
    'Save': { en: 'Save', bn: 'সংরক্ষণ করুন', hi: 'सहेजें' },
    '🌸 Save Profile': { en: '🌸 Save Profile', bn: '🌸 প্রোফাইল সংরক্ষণ করুন', hi: '🌸 प्रोफ़ाइल सहेजें' },
    'Cancel': { en: 'Cancel', bn: 'বাতিল করুন', hi: 'रद्द करें' },
    '✏️ Edit Profile': { en: '✏️ Edit Profile', bn: '✏️ প্রোফাইল সম্পাদনা', hi: '✏️ प्रोफ़ाइल संपादित करें' },
    '🚪 Logout': { en: '🚪 Logout', bn: '🚪 লগআউট', hi: '🚪 लॉगआउट' },
    'Logout': { en: 'Logout', bn: 'লগআউট', hi: 'लॉगआउट' },
    '💾 Save Conditions': { en: '💾 Save Conditions', bn: '💾 সমস্যা সংরক্ষণ করুন', hi: '💾 समस्याएँ सहेजें' },
    '💾 Save Doctor Info': { en: '💾 Save Doctor Info', bn: '💾 ডাক্তারের তথ্য সংরক্ষণ করুন', hi: '💾 डॉक्टर जानकारी सहेजें' },
    '🖨️ Print / Save Doctor Report': {
      en: '🖨️ Print / Save Doctor Report',
      bn: '🖨️ ডাক্তার রিপোর্ট প্রিন্ট / সেভ',
      hi: '🖨️ डॉक्टर रिपोर्ट प्रिंट / सहेजें'
    },
    '📊 Calculate My Cycle': { en: '📊 Calculate My Cycle', bn: '📊 আমার সাইকেল হিসাব করুন', hi: '📊 मेरा साइकिल गणना करें' },
    '◀ Prev': { en: '◀ Prev', bn: '◀ আগে', hi: '◀ पिछला' },
    'Next ▶': { en: 'Next ▶', bn: 'পরে ▶', hi: 'अगला ▶' },
    "🔍 Check Today's Status": {
      en: "🔍 Check Today's Status",
      bn: '🔍 আজকের অবস্থা দেখুন',
      hi: '🔍 आज की स्थिति देखें'
    },
    '💧 Set My Water Goal': { en: '💧 Set My Water Goal', bn: '💧 জলের লক্ষ্য সেট করুন', hi: '💧 पानी का लक्ष्य सेट करें' },
    '🥛 +1 Glass (250ml)': { en: '🥛 +1 Glass (250ml)', bn: '🥛 +১ গ্লাস (২৫০মি.লি.)', hi: '🥛 +1 गिलास (250मि.ली.)' },
    '🍶 +2 Glasses (500ml)': { en: '🍶 +2 Glasses (500ml)', bn: '🍶 +২ গ্লাস (৫০০মি.লি.)', hi: '🍶 +2 गिलास (500मि.ली.)' },
    '+ Add': { en: '+ Add', bn: '+ যোগ করুন', hi: '+ जोड़ें' },
    '🔄 Reset Day': { en: '🔄 Reset Day', bn: '🔄 দিন রিসেট করুন', hi: '🔄 दिन रीसेट करें' },
    '💊 Add Medicine Reminder': { en: '💊 Add Medicine Reminder', bn: '💊 ওষুধের রিমাইন্ডার যোগ করুন', hi: '💊 दवा रिमाइंडर जोड़ें' },
    '🔥 Add to Meal Log': { en: '🔥 Add to Meal Log', bn: '🔥 খাবারের তালিকায় যোগ করুন', hi: '🔥 भोजन लॉग में जोड़ें' },
    "🔄 Clear Today's Food Log": {
      en: "🔄 Clear Today's Food Log",
      bn: '🔄 আজকের খাবারের তালিকা মুছুন',
      hi: '🔄 आज का भोजन लॉग साफ़ करें'
    },
    'Send': { en: 'Send', bn: 'পাঠান', hi: 'भेजें' },
    '🔄 New Chat': { en: '🔄 New Chat', bn: '🔄 নতুন চ্যাট', hi: '🔄 नई चैट' },
    '🗑️ Delete': { en: '🗑️ Delete', bn: '🗑️ মুছে ফেলুন', hi: '🗑️ हटाएँ' },
    '🗑️ Delete All My Data': {
      en: '🗑️ Delete All My Data',
      bn: '🗑️ আমার সব ডেটা মুছে ফেলুন',
      hi: '🗑️ मेरा सारा डेटा हटाएँ'
    },
    '+ Add to Meal': { en: '+ Add to Meal', bn: '+ খাবারে যোগ করুন', hi: '+ भोजन में जोड़ें' },
    'Add to Meal': { en: 'Add to Meal', bn: 'খাবারে যোগ করুন', hi: 'भोजन में जोड़ें' },
    'Save New Password': { en: 'Save New Password', bn: 'নতুন পাসওয়ার্ড সংরক্ষণ করুন', hi: 'नया पासवर्ड सहेजें' },
    '✅ OK, Add to My Daily Plan': {
      en: '✅ OK, Add to My Daily Plan',
      bn: '✅ ঠিক আছে, আমার দৈনিক পরিকল্পনায় যোগ করুন',
      hi: '✅ ठीक है, मेरी दैनिक योजना में जोड़ें'
    },
    '✏️ Ask Another Change': {
      en: '✏️ Ask Another Change',
      bn: '✏️ অন্য পরিবর্তন চান',
      hi: '✏️ दूसरा बदलाव पूछें'
    },
    "📥 Log Today's Meals to Tracker": {
      en: "📥 Log Today's Meals to Tracker",
      bn: '📥 আজকের খাবার ট্র্যাকারে যোগ করুন',
      hi: '📥 आज का भोजन ट्रैकर में जोड़ें'
    }
  };

  function normalizeText(str) {
    return String(str || '').replace(/\s+/g, ' ').trim();
  }

  function normalizeLang(lang) {
    var code = String(lang || '').toLowerCase().trim();
    return SUPPORTED[code] ? code : 'en';
  }

  function getLanguage() {
    try {
      return normalizeLang(window.localStorage.getItem(STORAGE_KEY));
    } catch (_err) {
      return 'en';
    }
  }

  function setStoredLanguage(lang) {
    try {
      window.localStorage.setItem(STORAGE_KEY, lang);
    } catch (_err) {
      /* ignore storage restrictions */
    }
  }

  function getFirstTextNode(el) {
    if (!el || !el.childNodes) return null;
    for (var i = 0; i < el.childNodes.length; i++) {
      var node = el.childNodes[i];
      if (node.nodeType === 3 && normalizeText(node.nodeValue)) {
        return node;
      }
    }
    return null;
  }

  function translateTabs(lang) {
    if (!document || !document.querySelectorAll) return;
    var tabs = document.querySelectorAll('nav .tab');
    for (var i = 0; i < tabs.length; i++) {
      var tab = tabs[i];
      var key = tab.getAttribute('data-bc-i18n-tab');
      if (!key) {
        var onclick = tab.getAttribute('onclick') || '';
        var match = onclick.match(/ST\(\s*['"]([^'"]+)['"]\s*\)/);
        if (match && TABS[match[1]]) {
          key = match[1];
          tab.setAttribute('data-bc-i18n-tab', key);
        }
      }
      if (key && TABS[key] && TABS[key][lang]) {
        tab.textContent = TABS[key][lang];
      }
    }
  }

  function translateCards(lang) {
    if (!document || !document.querySelectorAll) return;
    var titles = document.querySelectorAll('.ct');
    for (var i = 0; i < titles.length; i++) {
      var el = titles[i];
      var key = el.getAttribute('data-bc-i18n-card');
      var hasElements = el.children && el.children.length > 0;
      if (!key) {
        var raw = hasElements
          ? (function () {
              var tn = getFirstTextNode(el);
              return tn ? normalizeText(tn.nodeValue) : '';
            })()
          : normalizeText(el.textContent);
        if (CARDS[raw]) {
          key = raw;
          el.setAttribute('data-bc-i18n-card', key);
        }
      }
      if (key && CARDS[key] && CARDS[key][lang]) {
        if (hasElements) {
          var textNode = getFirstTextNode(el);
          if (textNode) {
            textNode.nodeValue = CARDS[key][lang] + ' ';
          }
        } else {
          el.textContent = CARDS[key][lang];
        }
      }
    }
  }

  function translateButtons(lang) {
    if (!document || !document.querySelectorAll) return;
    var btns = document.querySelectorAll('.btn, button');
    for (var i = 0; i < btns.length; i++) {
      var btn = btns[i];
      if (btn.children && btn.children.length > 0) continue;
      var key = btn.getAttribute('data-bc-i18n-btn');
      if (!key) {
        var raw = normalizeText(btn.textContent);
        if (BUTTONS[raw]) {
          key = raw;
          btn.setAttribute('data-bc-i18n-btn', key);
        }
      }
      if (key && BUTTONS[key] && BUTTONS[key][lang]) {
        btn.textContent = BUTTONS[key][lang];
      }
    }
  }

  function translateLinks(lang) {
    if (!document || !document.querySelector) return;
    var privacyLink = document.querySelector('a[href="/privacy.html"], a[href="privacy.html"]');
    if (privacyLink && (!privacyLink.children || privacyLink.children.length === 0)) {
      if (lang === 'bn') {
        privacyLink.textContent = '🔒 গোপনীয়তা নীতি ও চিকিৎসা সতর্কতা';
      } else if (lang === 'hi') {
        privacyLink.textContent = '🔒 गोपनीयता नीति और चिकित्सा अस्वीकरण';
      } else {
        privacyLink.textContent = '🔒 Privacy Policy & Medical Disclaimer';
      }
    }
  }

  function applyLanguage(lang) {
    var target = normalizeLang(lang);
    setStoredLanguage(target);

    if (typeof document === 'undefined' || !document) {
      return target;
    }

    try {
      if (document.documentElement) {
        document.documentElement.lang = target;
      }
      var sel = document.getElementById('langSel');
      if (sel && sel.value !== target) {
        sel.value = target;
      }
      translateTabs(target);
      translateCards(target);
      translateButtons(target);
      translateLinks(target);
    } catch (_err) {
      /* safe no-op if DOM is incomplete */
    }

    return target;
  }

  window.BloomCareI18n = {
    applyLanguage: applyLanguage,
    getLanguage: getLanguage
  };
})();
