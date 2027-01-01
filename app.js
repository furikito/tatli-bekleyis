/* =========================================================
   Tatlı Bekleyiş (EN: Sweet Bump) — Gebelikte Şeker Takibi
   Ortak uygulama çekirdeği (Android + iOS kabukları bunu yükler)
   İki dil (TR/EN), iki birim (mg/dL, mmol/L). Paylaşım ve eşitleme kapalıyken veriler yalnızca cihazda saklanır.
   ========================================================= */
'use strict';
(() => {

const APP_VERSION = '2.4.0'; // tek sürüm kaynağı: APK sürümü ve surum.json derlemede buradan üretilir
const BRAND = { tr: 'Tatlı Bekleyiş', en: 'Sweet Bump' };
const TAGLINE = { tr: 'Gebelikte Şeker Takibi', en: 'Gestational Diabetes Tracker' };

/* ---------------- Yardımcılar ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const dkey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const pkey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const today = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
const daysBetween = (a, b) => Math.round((a - b) / 86400000);
const nowTime = () => { const n = new Date(); return `${pad(n.getHours())}:${pad(n.getMinutes())}`; };
const uid = () => Math.random().toString(36).slice(2, 9);

/* ---------------- Platform ---------------- */
const qs = new URLSearchParams(location.search);
// Tanıtım sitesi için adres sonu: #android-demo, #ios-demo-en, #ios-fresh-tr
const hashTok = location.hash.slice(1).split('-');
const PLATFORM = qs.get('platform') || ['ios', 'android'].find(p => hashTok.includes(p)) || window.GDM_PLATFORM || (/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) ? 'ios' : 'android'); // iPadOS kendini Mac olarak tanıtır
const MODE = hashTok.includes('demo') ? 'demo' : hashTok.includes('fresh') ? 'fresh' : '';
const FORCE_LANG = qs.get('lang') || ['tr', 'en'].find(l => hashTok.includes(l)) || '';
document.documentElement.dataset.platform = PLATFORM;
const IOS = PLATFORM === 'ios';
const DEVICE_LANG = /^tr\b/i.test(navigator.language || '') ? 'tr' : 'en';

/* ---------------- Dil ve birim ---------------- */
const L = () => (state && state.settings && state.settings.lang) || DEVICE_LANG;
const EN = () => L() === 'en';
const tt = (tr, en) => EN() ? en : tr;
const brand = () => BRAND[L()];
const LOCALE = () => EN() ? 'en-GB' : 'tr-TR';
const fmt = (d, o) => d.toLocaleDateString(LOCALE(), o);
const fmtShort = d => EN() ? `${pad(d.getDate())}/${pad(d.getMonth() + 1)}` : `${pad(d.getDate())}.${pad(d.getMonth() + 1)}`;
const fmtFull = d => EN() ? `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}` : `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
const pct = x => EN() ? `${Math.round(x * 100)}%` : `%${Math.round(x * 100)}`;
const MMOL = 18; // 1 mmol/L glukoz ≈ 18 mg/dL
const isMmol = () => state.settings.unit === 'mmol';
const UL = () => isMmol() ? 'mmol/L' : 'mg/dL';
const dec = s => EN() ? s : s.replace('.', ',');
// Değerler içeride daima mg/dL tutulur; ekranda seçili birime çevrilir.
const G = v => v == null ? '—' : isMmol() ? dec((v / MMOL).toFixed(1)) : String(Math.round(v));
const PG = str => { const n = parseFloat(String(str).replace(',', '.')); if (!isFinite(n)) return NaN; return Math.round(isMmol() ? n * MMOL : n); };
const GU = v => `${G(v)} ${UL()}`;

/* ---------------- Yerel köprü (native bridge) ---------------- */
const Native = {
  get android() { return typeof window.AndroidBridge !== 'undefined'; },
  get ios() { return !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.gdm); },
  get available() { return this.android || this.ios; },
  post(type, payload) {
    const data = typeof payload === 'string' ? payload : JSON.stringify(payload ?? null);
    try {
      if (this.android) { window.AndroidBridge.postMessage(type, data); return true; }
      if (this.ios) { window.webkit.messageHandlers.gdm.postMessage({ type, payload: data }); return true; }
    } catch (e) { console.warn('Native post failed', e); }
    return false;
  },
  loadState() {
    try {
      if (this.android) return window.AndroidBridge.loadState() || null;
      if (typeof window.__GDM_NATIVE_STATE__ === 'string') return window.__GDM_NATIVE_STATE__ || null;
    } catch (e) { }
    return null;
  },
};
// Yerel taraftan gelen olaylar
/* ---------------- Site: telefona kurma ve sürüm denetimi ---------------- */
const SITE_URL = 'https://furikito.github.io/tatli-bekleyis/';
const APK_URL = SITE_URL + 'TatliBekleyis.apk';
const WEB = !Native.available && !MODE;                       // tarayıcıda açılan gerçek site
const STANDALONE = navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
const PHONE = IOS || /Android/i.test(navigator.userAgent);
const canInstall = () => WEB && !STANDALONE;
// Telefonda kayıt başlamadan önce sorulur: iPhone'da Safari ile ana ekran kısayolunun kayıtları ayrıdır
const installFirst = () => canInstall() && PHONE && !state.onboarded && !state.installSkip;
let newVersion = '';
const newer = (a, b) => { const x = String(a).split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
async function checkVersion() {
  if (MODE || Native.ios) return;
  try {
    const r = await fetch((Native.android ? SITE_URL : './') + 'surum.json?t=' + Date.now(), { cache: 'no-store' });
    const v = r.ok && (await r.json()).version;
    if (/^\d+\.\d+\.\d+$/.test(v || '') && newer(v, APP_VERSION) && v !== newVersion) { newVersion = v; rerender(); }
  } catch (e) { /* çevrimdışı: sonra yeniden bakılır */ }
}

window.GDM_onNative = (event, data) => {
  if (event === 'notificationsDenied') toast(tt('Bildirim izni verilmedi. Telefon ayarlarından açabilirsiniz.', 'Notifications are off. You can turn them on in your phone settings.'));
  if (event === 'notificationsGranted') toast(tt('Hatırlatıcılar etkin', 'Reminders are on'));
  if (event === 'copied') toast(tt('Panoya kopyalandı', 'Copied'));
  if (event === 'notificationTap' && data && isDoctor()) { const m = /^alert-/.test(data) ? 'alerts' : 'inbox'; ui.dPatient = null; go(m); }
};
// Android geri tuşu
window.GDM_onBack = () => {
  if (guide.open) { closeGuide(); return true; }
  if ($('#dialog-root').classList.contains('open')) { closeDialog(false); return true; }
  if ($('#sheet-root').classList.contains('open')) { closeSheet(); return true; }
  if (isDoctor() && ui.dPatient) { ui.dPatient = null; ui.chatLink = null; render(); return true; }
  if (ui.install) { ui.install = false; render(); return true; }
  if (isDoctor() && state.onboarded && ui.tab !== 'patients') { go('patients'); return true; }
  if (!state.onboarded && ui.ob > 0) { ui.ob--; render(); return true; }
  if (!isDoctor() && state.onboarded && ui.tab !== 'today') { go('today'); return true; }
  return false;
};

/* ---------------- Alan verileri ---------------- */
const SLOTS = [
  { id: 'fasting', tr: ['Açlık', 'Açl'], en: ['Fasting', 'Fast'], hint: ['Sabah, kahvaltıdan önce', 'Morning, before breakfast'], icon: 'sunrise' },
  { id: 'breakfast', tr: ['Kahvaltı sonrası', 'Kah'], en: ['After breakfast', 'Bkf'], pp: true, icon: 'coffee' },
  { id: 'lunch', tr: ['Öğle sonrası', 'Öğl'], en: ['After lunch', 'Lun'], pp: true, icon: 'sun' },
  { id: 'dinner', tr: ['Akşam sonrası', 'Akş'], en: ['After dinner', 'Din'], pp: true, icon: 'moon' },
];
const SLOT = Object.fromEntries(SLOTS.map(s => [s.id, s]));
const sLabel = s => (typeof s === 'string' ? SLOT[s] : s)[L()][0];
const sAbbr = s => (typeof s === 'string' ? SLOT[s] : s)[L()][1];

// Porsiyon başına yaklaşık besin değerleri (g): k = karbonhidrat, p = protein, y = yağ.
// USDA FoodData Central ve TÜRKOMP'taki tipik değerlerden yuvarlanmıştır; diyetisyen onayı gereklidir.
const FOODS = [
  { id: 'ekmek', e: '🍞', tr: ['Ekmek', '1 ince dilim (25 g)'], en: ['White bread', '1 thin slice (25 g)'], carb: 13, p: 2, f: 1 },
  { id: 'tamekmek', e: '🌾', tr: ['Tam buğday ekmeği', '1 ince dilim (25 g)'], en: ['Wholewheat bread', '1 thin slice (25 g)'], carb: 12, p: 3, f: 1 },
  { id: 'simit', e: '🥯', tr: ['Simit', '1 adet'], en: ['Simit (sesame bread ring)', '1 piece'], carb: 55, p: 10, f: 7 },
  { id: 'mercimek', e: '🥣', tr: ['Mercimek çorbası', '1 kepçe'], en: ['Lentil soup', '1 ladle'], carb: 15, p: 5, f: 3 },
  { id: 'bulgur', e: '🍚', tr: ['Bulgur pilavı', '4 yemek kaşığı'], en: ['Bulgur pilaf', '4 tablespoons'], carb: 15, p: 3, f: 3 },
  { id: 'pirinc', e: '🍚', tr: ['Pirinç pilavı', '3 yemek kaşığı'], en: ['Rice pilaf', '3 tablespoons'], carb: 15, p: 2, f: 3 },
  { id: 'makarna', e: '🍝', tr: ['Makarna', '4 yemek kaşığı, pişmiş'], en: ['Pasta', '4 tablespoons, cooked'], carb: 15, p: 3, f: 1 },
  { id: 'kurubaklagil', e: '🫘', tr: ['Kuru fasulye / nohut', '4 yemek kaşığı'], en: ['Beans / chickpeas', '4 tablespoons'], carb: 15, p: 6, f: 4 },
  { id: 'patates', e: '🥔', tr: ['Patates', '1 küçük, haşlanmış'], en: ['Potato', '1 small, boiled'], carb: 15, p: 2, f: 0 },
  { id: 'zeytinyagli', e: '🥘', tr: ['Zeytinyağlı sebze yemeği', '1 porsiyon'], en: ['Vegetables in olive oil', '1 serving'], carb: 8, p: 2, f: 10 },
  { id: 'salata', e: '🥗', tr: ['Salata', '1 kase, 1 tatlı kaşığı zeytinyağı ile'], en: ['Salad', '1 bowl, with 1 tsp olive oil'], carb: 3, p: 1, f: 5 },
  { id: 'yogurt', e: '🥛', tr: ['Yoğurt', '1 su bardağı'], en: ['Yogurt', '1 glass (200 ml)'], carb: 9, p: 7, f: 7 },
  { id: 'sut', e: '🥛', tr: ['Süt', '1 su bardağı'], en: ['Milk', '1 glass (200 ml)'], carb: 10, p: 6, f: 7 },
  { id: 'peynir', e: '🧀', tr: ['Beyaz peynir', '1 kibrit kutusu (30 g)'], en: ['White cheese (feta)', 'matchbox-sized piece (30 g)'], carb: 1, p: 5, f: 6 },
  { id: 'yumurta', e: '🥚', tr: ['Yumurta', '1 adet'], en: ['Egg', '1'], carb: 1, p: 6, f: 5 },
  { id: 'ceviz', e: '🌰', tr: ['Ceviz', '2 tam'], en: ['Walnuts', '2 whole'], carb: 1, p: 2, f: 7 },
  { id: 'elma', e: '🍎', tr: ['Elma', '1 küçük'], en: ['Apple', '1 small'], carb: 15, p: 0, f: 0 },
  { id: 'portakal', e: '🍊', tr: ['Portakal', '1 orta'], en: ['Orange', '1 medium'], carb: 15, p: 1, f: 0 },
  { id: 'muz', e: '🍌', tr: ['Muz', 'yarım orta'], en: ['Banana', 'half, medium'], carb: 13, p: 1, f: 0 },
  { id: 'kayisi', e: '🍑', tr: ['Kuru kayısı', '3 adet'], en: ['Dried apricots', '3 pieces'], carb: 15, p: 1, f: 0 },
  { id: 'meyvesuyu', e: '🧃', tr: ['Meyve suyu', '1 su bardağı'], en: ['Fruit juice', '1 glass (200 ml)'], carb: 25, p: 0, f: 0, warn: true },
];
const kcalOf = (k, p, f) => Math.round(k * 4 + p * 4 + f * 9);
const FOOD = Object.fromEntries(FOODS.map(f => [f.id, f]));
const MEALS = [
  { id: 'breakfast', tr: 'Kahvaltı', en: 'Breakfast', min: 15, max: 30 },
  { id: 'lunch', tr: 'Öğle', en: 'Lunch', min: 30, max: 45 },
  { id: 'dinner', tr: 'Akşam', en: 'Dinner', min: 30, max: 45 },
  { id: 'snack', tr: 'Ara öğün', en: 'Snack', min: 15, max: 20 },
];

/* ---------------- Durum (state) ---------------- */
let state = null;
const STORE_KEY = MODE ? `gdm_${MODE}_${PLATFORM}${FORCE_LANG ? "_" + FORCE_LANG : ""}` : "gdm_state_v1";
function defaultState(lang = FORCE_LANG || DEVICE_LANG) {
  return {
    v: 2,
    createdAt: dkey(today()),
    onboarded: false,
    guideSeen: false,
    aiGuideSeen: false,
    consent: null,
    profile: { name: '', dueDate: '', birthDate: '', doctor: '', height: '', preWeight: '', curWeight: '' },
    settings: {
      lang,
      unit: lang === 'en' ? 'mmol' : 'mgdl',
      ppMode: '1h',
      targets: { fasting: 95, pp1: 140, pp2: 120, hypo: 70 },
      alerts: { fastingHighCount: 2, ppHighRatio: 0.2, completeness: 0.75 },
    },
    readings: {},
    reminders: [
      { id: 'r1', slot: 'fasting', time: '07:30', on: true },
      { id: 'r2', slot: 'breakfast', time: '09:30', on: true },
      { id: 'r3', slot: 'lunch', time: '14:00', on: true },
      { id: 'r4', slot: 'dinner', time: '20:30', on: true },
    ],
    plate: { meal: 'breakfast', items: {}, custom: [] },
    postpartum: { ogttDate: '', ogttResult: '' },
    role: 'patient',
    meals: {},
  };
}
const OLD_REM = { 'Açlık ölçümü': 'fasting', 'Kahvaltı sonrası ölçüm': 'breakfast', 'Öğle sonrası ölçüm': 'lunch', 'Akşam sonrası ölçüm': 'dinner' };
function migrate(s) {
  const d = defaultState();
  if (!s || typeof s !== 'object') return d;
  const settings = { ...d.settings, ...(s.settings || {}), targets: { ...d.settings.targets, ...((s.settings || {}).targets || {}) }, alerts: { ...d.settings.alerts, ...((s.settings || {}).alerts || {}) } };
  if (!(s.settings || {}).lang) { settings.lang = 'tr'; settings.unit = 'mgdl'; } // 1.x sürümleri yalnızca Türkçeydi
  const reminders = (Array.isArray(s.reminders) ? s.reminders : d.reminders).map(r => (r.slot || r.label === undefined) ? r : (OLD_REM[r.label] ? { id: r.id, slot: OLD_REM[r.label], time: r.time, on: r.on } : r));
  return {
    ...d, ...s, v: 2, settings, reminders,
    profile: { ...d.profile, ...(s.profile || {}) },
    plate: { ...d.plate, ...(s.plate || {}) },
    postpartum: { ...d.postpartum, ...(s.postpartum || {}) },
    readings: s.readings || {},
    meals: s.meals || {},
    role: s.role === 'doctor' ? 'doctor' : 'patient',
  };
}
function loadState() {
  let raw = Native.loadState();
  if (!raw) { try { raw = localStorage.getItem(STORE_KEY); } catch (e) { } }
  let s = null;
  try { s = raw ? JSON.parse(raw) : null; } catch (e) { s = null; }
  return migrate(s);
}
state = loadState();
if (FORCE_LANG && state.settings.lang !== FORCE_LANG) { state.settings.lang = FORCE_LANG; if (MODE) state.settings.unit = FORCE_LANG === 'en' ? 'mmol' : 'mgdl'; }
document.documentElement.lang = L();
function save() {
  const raw = JSON.stringify(state);
  try { localStorage.setItem(STORE_KEY, raw); } catch (e) { }
  Native.post('saveState', raw);
}

const ui = { tab: state.role === 'doctor' ? 'patients' : 'today', day: dkey(today()), ob: 0, obConsent: [false, false], chartRange: 14, dSub: 'glucose' };

/* ---------------- Klinik mantık ---------------- */
const T = () => state.settings.targets;
const targetFor = (slot, mode) => SLOT[slot].pp ? ((mode || state.settings.ppMode) === '2h' ? T().pp2 : T().pp1) : T().fasting;
function statusOf(slot, r) {
  if (!r || r.v == null) return 'empty';
  if (r.v < T().hypo) return 'low';
  return r.v < targetFor(slot, r.mode) ? 'ok' : 'high';
}
const stLabel = st => ({ ok: tt('Hedefte', 'In target'), high: tt('Hedef üstü', 'Above target'), low: tt('Düşük', 'Low'), empty: tt('Bekleniyor', 'Not yet') })[st];
const modeLabel = m => m === '2h' ? tt('2. saat', '2 h') : tt('1. saat', '1 h');
const remLabel = r => r.slot ? tt(`${SLOT[r.slot].tr[0]} ölçümü`, `${SLOT[r.slot].en[0]} check`) : (r.label || tt('Ölçüm', 'Check'));
const emergencyNo = () => tt('112', 'your local emergency number (112 / 911)');
const hypoAdvice = () => tt(
  `15 g hızlı etkili karbonhidrat alın (ör. 3 küp şeker ya da ½ su bardağı meyve suyu), 15 dakika sonra tekrar ölçün. Belirtiler geçmezse 112'yi arayın ve hekiminize bildirin.`,
  `Take 15 g of fast-acting carbohydrate (e.g. 3 sugar cubes or ½ glass of fruit juice) and check again after 15 minutes. If symptoms do not improve, call ${emergencyNo()} and tell your doctor.`);

function gestation(atDate = today()) {
  const due = state.profile.dueDate;
  if (!due || state.profile.birthDate) return null;
  const ga = 280 - daysBetween(pkey(due), atDate);
  if (ga < 0 || ga > 301) return null;
  return { w: Math.floor(ga / 7), d: ga % 7, left: Math.max(0, 280 - ga) };
}
const gaText = ga => tt(`${ga.w}+${ga.d}. hafta`, `week ${ga.w}+${ga.d}`);

function stats(endDate, n) {
  const s = { total: 0, inT: 0, fCount: 0, fHigh: 0, fSum: 0, ppCount: 0, ppHigh: 0, ppSum: 0, lows: 0, days: n };
  const created = state.createdAt ? pkey(state.createdAt) : addDays(endDate, -(n - 1));
  let activeDays = 0;
  for (let i = 0; i < n; i++) {
    const d = addDays(endDate, -i);
    if (d >= created) activeDays++;
    const day = state.readings[dkey(d)] || {};
    for (const slot of SLOTS) {
      const r = day[slot.id]; if (!r) continue;
      const st = statusOf(slot.id, r);
      s.total++;
      if (st === 'ok') s.inT++;
      if (st === 'low') s.lows++;
      if (slot.pp) { s.ppCount++; s.ppSum += r.v; if (st === 'high') s.ppHigh++; }
      else { s.fCount++; s.fSum += r.v; if (st === 'high') s.fHigh++; }
    }
  }
  s.expected = Math.max(1, activeDays || n) * 4;
  s.completeness = Math.min(1, s.total / s.expected);
  s.inPct = s.total ? s.inT / s.total : 0;
  s.fAvg = s.fCount ? Math.round(s.fSum / s.fCount) : null;
  s.ppAvg = s.ppCount ? Math.round(s.ppSum / s.ppCount) : null;
  s.ppRatio = s.ppCount ? s.ppHigh / s.ppCount : 0;
  return s;
}

function alertsFor(s) {
  const a = state.settings.alerts, out = [];
  if (s.lows > 0) out.push({ level: 'low', icon: 'alert', title: tt(`${s.lows} kez düşük değer (<${GU(T().hypo)})`, `${s.lows} low reading${s.lows > 1 ? 's' : ''} (<${GU(T().hypo)})`), text: tt('Hipoglisemi atakları hekiminize mutlaka bildirilmelidir.', 'Always tell your doctor about low blood sugar episodes.') });
  if (s.fHigh >= a.fastingHighCount) out.push({ level: 'high', icon: 'alert', title: tt(`Açlık ${s.fHigh} kez hedef üstü`, `Fasting above target ${s.fHigh} times`), text: tt(`Son ${s.days} günde açlık değeri ≥${G(T().fasting)} ${UL()} (uyarı eşiği: ${a.fastingHighCount} kez).`, `Fasting ≥${G(T().fasting)} ${UL()} in the last ${s.days} days (alert threshold: ${a.fastingHighCount} times).`) });
  if (s.ppCount > 0 && s.ppRatio >= a.ppHighRatio) out.push({ level: 'high', icon: 'alert', title: tt(`Tokluk ölçümlerinin ${pct(s.ppRatio)}'i hedef üstü`, `${pct(s.ppRatio)} of after-meal readings above target`), text: tt(`${s.ppHigh}/${s.ppCount} tokluk ölçümü hedefin üzerinde (uyarı eşiği: ${pct(a.ppHighRatio)}).`, `${s.ppHigh}/${s.ppCount} after-meal readings above target (alert threshold: ${pct(a.ppHighRatio)}).`) });
  if (s.completeness < a.completeness) out.push({ level: 'info', icon: 'clock', title: tt(`Eksik ölçüm: ${s.total}/${s.expected}`, `Missing readings: ${s.total}/${s.expected}`), text: tt(`Ölçüm tamamlama ${pct(s.completeness)} (beklenen en az ${pct(a.completeness)}).`, `Completion ${pct(s.completeness)} (expected at least ${pct(a.completeness)}).`) });
  if (!out.length) out.push({ level: 'ok', icon: 'check', title: tt('Uyarı yok', 'No alerts'), text: tt(`Son ${s.days} günde belirlenen eşiklerin dışında bir durum görülmedi.`, `Nothing outside the set thresholds in the last ${s.days} days.`) });
  return out;
}

/* ---------------- İkonlar ---------------- */
const ICONS = {
  drop: '<path d="M12 3.2c3.2 4.1 6.2 7.6 6.2 11.1a6.2 6.2 0 0 1-12.4 0c0-3.5 3-7 6.2-11.1z"/>',
  chart: '<path d="M4 20h16"/><path d="M7 16v-4"/><path d="M12 16V7"/><path d="M17 16v-7"/>',
  food: '<path d="M7 3v7a2 2 0 0 0 2 2v9"/><path d="M5 3v5a2 2 0 0 0 2 2"/><path d="M11 3v5a2 2 0 0 1-2 2"/><path d="M18 21V3c-2.2 1.2-3.5 4-3.5 7.5 0 2 1.2 3 3.5 3"/>',
  report: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/><path d="M10 13h6"/><path d="M10 17h4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.4-3.8 4.4-6 8-6s6.6 2.2 8 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  left: '<path d="M15 5l-7 7 7 7"/>',
  right: '<path d="M9 5l7 7-7 7"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 21h4"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  alert: '<path d="M12 3l9.5 17h-19z"/><path d="M12 10v4.5"/><path d="M12 17.6v.1"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  share: '<path d="M12 15V3"/><path d="M7.5 7.5L12 3l4.5 4.5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>',
  trash: '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6.5 7l1 13h9l1-13"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  baby: '<circle cx="12" cy="7" r="3.5"/><path d="M6 21v-3a6 6 0 0 1 12 0v3"/><path d="M9.5 14.5h5"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><path d="M12 7.6v.1"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r=".6"/>',
  download: '<path d="M12 3v12"/><path d="M7.5 10.5L12 15l4.5-4.5"/><path d="M5 19h14"/>',
  sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
  sunrise: '<path d="M4 18h16"/><path d="M7 18a5 5 0 0 1 10 0"/><path d="M12 6v3"/><path d="M5.6 10.6l1.6 1.6"/><path d="M18.4 10.6l-1.6 1.6"/>',
  coffee: '<path d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M16 10h1.5a2.5 2.5 0 0 1 0 5H16"/><path d="M8 3.5v2M12 3.5v2"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  moon: '<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z"/>',
  calendar: '<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  stethoscope: '<path d="M6 3v6a4 4 0 0 0 8 0V3"/><path d="M10 13v2a5 5 0 0 0 10 0v-2"/><circle cx="20" cy="11" r="2"/>',
  play: '<path d="M8 5.5v13l11-6.5z"/>',
  pause: '<path d="M8.5 5.5v13M15.5 5.5v13" stroke-width="3.2"/>',
  replay: '<path d="M4.5 12a7.5 7.5 0 1 0 2.3-5.4"/><path d="M4.5 4.5v4h4"/>',
  heart: '<path d="M12 20s-7.5-4.5-7.5-10A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 7.5 3c0 5.5-7.5 10-7.5 10z"/>',
  chat: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4H6.5A2.5 2.5 0 0 1 4 13.5z"/><path d="M8 8.5h8M8 12h5"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1-3.3 3.4-5 6.5-5s5.5 1.7 6.5 5"/><circle cx="17" cy="9" r="2.8"/><path d="M16.5 14.2c2.5 0 4.3 1.6 5 4.3"/>',
  logout: '<path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4"/><path d="M15 16l4-4-4-4"/><path d="M19 12H9"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  send: '<path d="M4 12l16-8-6 16-2.5-6.5z"/><path d="M11.5 13.5L20 4"/>',
};
const icon = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`;

/* ---------------- Çizimler (illüstrasyonlar) ---------------- */
// Ölçüm rehberindeki animasyonlarla aynı düz çizim dili. Renkler sabit, çünkü çizimler her zaman açık zemin lekesi üzerinde durur.
const IC = { skin: '#F3C6A0', skinD: '#E0A57E', hair: '#4E342E', dress: '#26A69A', dressD: '#1C8579', shoe: '#37474F', blush: '#F48FB1', heart: '#EC407A', blob: '#FFE3D6', blob2: '#D3F1EC', white: '#FFFFFF', line: '#B0BEC5', ok: '#2E7D32', high: '#E65100', teal: '#00897B' };
const ILL = {};
ILL.mother = (blob = true) => `<svg class="ill" viewBox="0 0 150 190" aria-hidden="true">
  ${blob ? `<circle cx="84" cy="100" r="72" fill="${IC.blob}"/>` : ''}
  <ellipse cx="86" cy="184" rx="34" ry="4" fill="#000" opacity=".08"/>
  <rect x="72" y="156" width="8" height="22" fill="${IC.skin}"/><rect x="92" y="156" width="8" height="22" fill="${IC.skin}"/>
  <rect x="66" y="175" width="16" height="7" rx="3.5" fill="${IC.shoe}"/><rect x="90" y="175" width="16" height="7" rx="3.5" fill="${IC.shoe}"/>
  <circle cx="99" cy="33" r="10" fill="${IC.hair}"/>
  <rect x="78" y="54" width="9" height="12" fill="${IC.skin}"/>
  <path d="M72 64C70 66 69 72 69 80C58 86 46 98 46 116C46 132 58 140 66 140L60 160L110 160L104 128C102 108 100 90 98 72C97 66 94 63 88 63Z" fill="${IC.dress}"/>
  <path d="M77 63q5 6 11 0" stroke="${IC.dressD}" stroke-width="2.5" fill="none" stroke-linecap="round"/>
  <ellipse cx="58" cy="110" rx="8" ry="14" fill="#fff" opacity=".2"/>
  <circle cx="82" cy="42" r="17" fill="${IC.skin}"/>
  <circle cx="65.5" cy="46" r="2.6" fill="${IC.skin}"/>
  <path d="M65 40C64 22 80 16 92 22C101 27 102 40 98 52C96 44 92 40 88 38C80 34 72 34 65 40Z" fill="${IC.hair}"/>
  <circle cx="89.5" cy="45" r="3" fill="${IC.skinD}"/>
  <path d="M69 43q3-3 6 0" stroke="${IC.hair}" stroke-width="1.8" fill="none" stroke-linecap="round"/>
  <circle cx="75" cy="49" r="3.5" fill="${IC.blush}" opacity=".5"/>
  <path d="M67.5 51.5q3 2 6 0" stroke="#B5654A" stroke-width="1.5" fill="none" stroke-linecap="round"/>
  <path d="M92 70Q93 84 86 92" stroke="${IC.dressD}" stroke-width="12" fill="none" stroke-linecap="round"/>
  <path d="M86 92Q74 104 61 106" stroke="${IC.skin}" stroke-width="8" fill="none" stroke-linecap="round"/>
  <circle cx="59" cy="106" r="5.5" fill="${IC.skin}"/>
  <path class="ill-heart" d="M31 99c-6-4-9-7-9-10a4.5 4.5 0 0 1 9-2a4.5 4.5 0 0 1 9 2c0 3-3 6-9 10z" fill="${IC.heart}"/>
</svg>`;

ILL.privacy = () => `<svg class="ill" viewBox="0 0 220 150" aria-hidden="true">
  <circle cx="110" cy="78" r="66" fill="${IC.blob2}"/>
  <rect x="78" y="12" width="64" height="126" rx="12" fill="#263238"/><rect x="83" y="22" width="54" height="106" rx="7" fill="#fff"/>
  <path d="M110 44l20 7v15c0 13-9 21-20 24c-11-3-20-11-20-24V51z" fill="${IC.teal}"/>
  <path d="M101 66l6 6 12-13" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="92" y="100" width="36" height="5" rx="2.5" fill="#E0E6E5"/><rect x="98" y="110" width="24" height="5" rx="2.5" fill="#E0E6E5"/>
  <g class="ill-float"><circle cx="160" cy="40" r="15" fill="#fff" stroke="#DCE5E2"/><rect x="153" y="38" width="14" height="11" rx="2.5" fill="${IC.dressD}"/><path d="M156 38v-3a4 4 0 0 1 8 0v3" stroke="${IC.dressD}" stroke-width="2.4" fill="none"/></g>
</svg>`;

ILL.calendar = () => `<svg class="ill" viewBox="0 0 220 150" aria-hidden="true">
  <circle cx="110" cy="78" r="66" fill="${IC.blob}"/>
  <rect x="58" y="28" width="104" height="100" rx="14" fill="#fff" stroke="#DCE5E2"/>
  <path d="M58 42a14 14 0 0 1 14-14h76a14 14 0 0 1 14 14v8H58z" fill="${IC.teal}"/>
  <rect x="78" y="20" width="6" height="18" rx="3" fill="#455A64"/><rect x="136" y="20" width="6" height="18" rx="3" fill="#455A64"/>
  ${Array.from({ length: 15 }, (_, i) => { const x = 74 + (i % 5) * 18, y = 66 + Math.floor(i / 5) * 18; return i === 13 ? '' : `<circle cx="${x}" cy="${y}" r="4" fill="#E0E6E5"/>`; }).join('')}
  <circle cx="128" cy="102" r="11" fill="${IC.heart}"/><path d="M128 107c-4-2.6-6-4.6-6-6.6a3 3 0 0 1 6-1.3a3 3 0 0 1 6 1.3c0 2-2 4-6 6.6z" fill="#fff"/>
  <g class="ill-float"><circle cx="172" cy="44" r="14" fill="#fff" stroke="#DCE5E2"/><path d="M172 36c3.5 4.5 5.5 7.5 5.5 10a5.5 5.5 0 0 1-11 0c0-2.5 2-5.5 5.5-10z" fill="#D32F2F"/></g>
</svg>`;

ILL.bell = () => `<svg class="ill" viewBox="0 0 220 150" aria-hidden="true">
  <circle cx="110" cy="78" r="66" fill="${IC.blob2}"/>
  <g class="ill-ring"><path d="M110 30c-20 0-32 15-32 34v22l-9 14h82l-9-14V64c0-19-12-34-32-34z" fill="${IC.teal}"/>
  <circle cx="110" cy="27" r="6" fill="${IC.dressD}"/><path d="M99 104a11 11 0 0 0 22 0z" fill="${IC.dressD}"/>
  <ellipse cx="98" cy="58" rx="5" ry="11" fill="#fff" opacity=".25"/></g>
  <path d="M60 52q-10 14 0 28M48 44q-16 22 0 44M160 52q10 14 0 28M172 44q16 22 0 44" stroke="${IC.teal}" stroke-width="3.5" fill="none" stroke-linecap="round" opacity=".55"/>
  <g class="ill-float"><rect x="128" y="104" width="62" height="28" rx="14" fill="#fff" stroke="#DCE5E2"/><text x="159" y="123" font-size="13" font-weight="700" text-anchor="middle" fill="#12211F">07:30</text></g>
</svg>`;

ILL.baby = () => `<svg class="ill" viewBox="0 0 80 80" aria-hidden="true">
  <circle cx="40" cy="40" r="38" fill="${IC.blob}"/>
  <rect x="18" y="38" width="50" height="28" rx="14" fill="#80CBC4"/><path d="M32 40q10 14 30 4" stroke="#4DB6AC" stroke-width="2.4" fill="none" stroke-linecap="round"/>
  <circle cx="28" cy="38" r="13" fill="${IC.skin}"/>
  <path d="M15.5 35C16 22 38 20 41 33Z" fill="${IC.blush}"/><circle cx="40" cy="25" r="3.2" fill="${IC.heart}"/>
  <path d="M22 40q2 2 4 0M30 40q2 2 4 0" stroke="#5D4037" stroke-width="1.5" fill="none" stroke-linecap="round"/>
  <circle cx="21" cy="44" r="2.4" fill="${IC.blush}" opacity=".6"/><circle cx="35" cy="44" r="2.4" fill="${IC.blush}" opacity=".6"/>
  <path d="M26.5 46q1.5 1.2 3 0" stroke="#B5654A" stroke-width="1.3" fill="none" stroke-linecap="round"/>
</svg>`;

ILL.report = () => `<svg class="ill" viewBox="0 0 80 80" aria-hidden="true">
  <circle cx="40" cy="40" r="38" fill="${IC.blob2}"/>
  <rect x="18" y="13" width="44" height="56" rx="6" fill="#fff" stroke="${IC.line}" stroke-width="1.5"/>
  <rect x="30" y="8" width="20" height="10" rx="3" fill="#78909C"/>
  <rect x="24" y="24" width="26" height="3.5" rx="1.75" fill="#E0E6E5"/><rect x="24" y="31" width="18" height="3.5" rx="1.75" fill="#E0E6E5"/>
  <path d="M24 54l8-8 7 4 9-12 7 4" stroke="${IC.teal}" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="58" cy="60" r="9" fill="${IC.ok}"/><path d="M54 60l3 3 5.5-6" stroke="#fff" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

ILL.plate = () => `<svg class="ill plate" viewBox="0 0 306 150" role="img" aria-label="${tt('Tabak modeli: yarısı sebze, çeyreği protein, çeyreği tam tahıl veya baklagil', 'Plate model: half vegetables, a quarter protein, a quarter whole grains or legumes')}">
  <ellipse cx="74" cy="142" rx="56" ry="5" fill="#000" opacity=".08"/>
  <circle cx="74" cy="75" r="66" fill="#fff" stroke="#CFD8DC" stroke-width="2"/>
  <path d="M74 19A56 56 0 0 0 74 131Z" fill="#9CCC65"/>
  <path d="M74 75V19A56 56 0 0 1 130 75Z" fill="#FFAB91"/>
  <path d="M74 75H130A56 56 0 0 1 74 131Z" fill="#FFE082"/>
  <circle cx="44" cy="52" r="7" fill="#EF5350"/><circle cx="41" cy="50" r="2" fill="#fff" opacity=".5"/><circle cx="56" cy="40" r="5" fill="#EF5350"/>
  ${[[38, 92], [50, 104], [60, 88]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="7" fill="#C5E1A5" stroke="#7CB342" stroke-width="2"/>`).join('')}
  ${[[30, 72], [36, 66], [42, 72], [36, 76]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5" fill="#388E3C"/>`).join('')}
  <path d="M60 64q6-10 12 0" stroke="#558B2F" stroke-width="3" fill="none" stroke-linecap="round"/>
  <ellipse cx="102" cy="44" rx="11" ry="8.5" fill="#fff"/><circle cx="103" cy="44" r="4.5" fill="#FFCA28"/>
  <path d="M86 62q12-8 30 2q-12 9-30-2z" fill="#F4845F"/><path d="M116 64l7-5v10z" fill="#F4845F"/>
  ${[[86, 86], [96, 82], [106, 90], [92, 98], [102, 104], [114, 96], [84, 108], [96, 114], [110, 110]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.2" fill="#F9A825"/>`).join('')}
  <path d="M74 19V131M74 75H130" stroke="#fff" stroke-width="3"/>
  <g font-size="14" font-weight="700" fill="var(--text)">
    <circle cx="164" cy="34" r="7" fill="#9CCC65"/><text x="178" y="38">${tt('½ Sebze, salata', '½ Veg & salad')}</text>
    <circle cx="164" cy="76" r="7" fill="#FFAB91"/><text x="178" y="72">${tt('¼ Protein', '¼ Protein')}</text>
    <circle cx="164" cy="118" r="7" fill="#FFE082"/><text x="178" y="114">${tt('¼ Tam tahıl', '¼ Whole grains')}</text>
  </g>
  <g font-size="12" fill="var(--muted)">
    <text x="178" y="90">${tt('et, balık, yumurta', 'meat, fish, eggs')}</text>
    <text x="178" y="132">${tt('bulgur, baklagil', 'bulgur, legumes')}</text>
  </g>
</svg>`;

/* ---------------- Görsel bileşenler: gebelik çubuğu, mini grafikler, haftalık ızgara ---------------- */
function pregBar(ga) {
  const p = Math.min(100, (ga.w * 7 + ga.d) / 280 * 100);
  const tri = ga.w < 14 ? 1 : ga.w < 28 ? 2 : 3;
  const lb = EN() ? ['1st trimester', '2nd', '3rd', '40 wk'] : ['1. trimester', '2.', '3.', '40 hf'];
  return `<div class="preg" role="img" aria-label="${esc(tt(`${ga.w}. hafta, ${tri}. trimester`, `Week ${ga.w}, trimester ${tri}`))}">
    <div class="preg-track"><i style="width:${p.toFixed(1)}%"></i><span style="left:35%"></span><span style="left:70%"></span><b style="left:${p.toFixed(1)}%"></b></div>
    <div class="preg-lbl"><span class="${tri === 1 ? 'on' : ''}">${lb[0]}</span><span class="${tri === 2 ? 'on' : ''}">${lb[1]}</span><span class="${tri === 3 ? 'on' : ''}">${lb[2]}</span><span>${lb[3]}</span></div>
  </div>`;
}
function slotSpark(slotId) {
  const end = pkey(ui.day), lo = T().hypo - 10, hi = targetFor(slotId) * 1.3, Y = v => 28 - Math.max(2, Math.min(26, (v - lo) / (hi - lo) * 26));
  let marks = '';
  for (let i = 6; i >= 0; i--) {
    const r = (state.readings[dkey(addDays(end, -i))] || {})[slotId], x = (6 - i) * 14 + 2;
    if (!r) { marks += `<circle cx="${x + 4}" cy="27" r="1.8" fill="var(--outline)"/>`; continue; }
    const st = statusOf(slotId, r), y = Y(r.v);
    marks += `<rect x="${x}" y="${y.toFixed(1)}" width="8" height="${(28 - y).toFixed(1)}" rx="2.5" fill="var(--${st})"${i ? ' opacity=".5"' : ''}/>`;
  }
  const ty = Y(targetFor(slotId)).toFixed(1);
  return `<svg class="spark" viewBox="0 0 98 30" aria-hidden="true"><line x1="0" x2="98" y1="${ty}" y2="${ty}" stroke="var(--muted)" stroke-width="1" stroke-dasharray="2 3" opacity=".7"/>${marks}</svg>`;
}
const wgLegend = () => `<div class="wg-legend"><span><i class="c c-ok"></i>${stLabel('ok')}</span><span><i class="c c-high"></i>${stLabel('high')}</span><span><i class="c c-low"></i>${stLabel('low')}</span><span><i class="c c-empty"></i>${tt('Ölçülmedi', 'Not measured')}</span></div>`;
function weekGrid(n, interactive) {
  const end = today();
  let cols = '';
  for (let i = n - 1; i >= 0; i--) {
    const d = addDays(end, -i), k = dkey(d), r = state.readings[k] || {};
    const cells = SLOTS.map(s => `<span class="c c-${statusOf(s.id, r[s.id])}"></span>`).join('');
    const lbl = n <= 7 ? esc(fmt(d, { weekday: 'short' })).slice(0, 3) : (i % 2 === 0 ? d.getDate() : '');
    const tag = interactive ? 'button' : 'div';
    cols += `<${tag} class="wg-col${interactive && k === ui.day ? ' sel' : ''}"${interactive ? ` data-act="pickday" data-v="${k}" aria-label="${esc(fmt(d, { day: 'numeric', month: 'long' }))}"` : ''}>${cells}<span class="wg-d">${lbl}</span></${tag}>`;
  }
  return `<div class="wgrid${n > 7 ? ' dense' : ''}"><div class="wg-lbls">${SLOTS.map(s => `<span>${sAbbr(s)}</span>`).join('')}<span class="wg-d">&nbsp;</span></div><div class="wg-cols" style="--n:${n}">${cols}</div></div>`;
}
function weekCard() {
  const s7 = stats(today(), 7);
  const col = s7.inPct >= .8 ? 'var(--ok)' : s7.inPct >= .6 ? 'var(--high)' : 'var(--low)';
  return `<div class="card week">
    <div class="row between" style="align-items:flex-start"><div class="grow"><div class="card-title">${tt('Son 7 gün', 'Last 7 days')}</div><div class="muted small">${tt('Bir sütuna dokunarak o günü açın', 'Tap a column to open that day')}</div></div>${ring(s7.inPct, col, s7.total ? pct(s7.inPct) : '—', 48)}</div>
    ${weekGrid(7, true)}
    ${wgLegend()}
    <button class="btn text" style="margin:2px -8px -8px auto;display:flex" data-act="tab" data-v="chart">${tt('Grafikte gör', 'See chart')} ${icon('right', 'sm')}</button>
  </div>`;
}
function dailyBars(n) {
  const W = 340, H = 150, pl = 34, pr = 8, pt = 10, pb = 22, end = today();
  const iw = W - pl - pr, ih = H - pt - pb, step = iw / n, bw = Math.min(16, step * .62);
  const Y = p => pt + ih * (1 - p);
  let grid = '', bars = '', axis = '';
  [0, .5, 1].forEach(p => { grid += `<line x1="${pl}" x2="${W - pr}" y1="${Y(p)}" y2="${Y(p)}"/>`; axis += `<text x="${pl - 6}" y="${Y(p) + 3}" text-anchor="end">${pct(p)}</text>`; });
  for (let i = 0; i < n; i++) {
    const d = addDays(end, -(n - 1 - i)), r = state.readings[dkey(d)] || {};
    const got = SLOTS.filter(s => r[s.id]), ok = got.filter(s => statusOf(s.id, r[s.id]) === 'ok').length;
    const cx = pl + step * i + step / 2;
    if (!got.length) bars += `<rect x="${(cx - bw / 2).toFixed(1)}" y="${Y(0) - 3}" width="${bw.toFixed(1)}" height="3" rx="1.5" fill="var(--outline)"/>`;
    else {
      const p = ok / got.length, c = p >= .8 ? 'var(--ok)' : p >= .6 ? 'var(--high)' : 'var(--low)';
      bars += `<rect x="${(cx - bw / 2).toFixed(1)}" y="${Y(p).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(3, Y(0) - Y(p)).toFixed(1)}" rx="${Math.min(4, bw / 2).toFixed(1)}" fill="${c}"><title>${fmtShort(d)}: ${ok}/${got.length} ${tt('hedefte', 'in target')}</title></rect>`;
    }
    if (n <= 7 || i % 2 === (n - 1) % 2) axis += `<text x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle">${d.getDate()}</text>`;
  }
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${tt('Günlük hedefte kalma yüzdesi', 'Daily share of readings in target')}"><g class="grid">${grid}</g>${bars}<g class="axis">${axis}</g></svg>`;
}

/* ---------------- Ortak bileşenler ---------------- */
function ring(value, color, label, size = 56) {
  const r = 24, c = 2 * Math.PI * r, off = c * (1 - Math.max(0, Math.min(1, value)));
  return `<svg class="ring" viewBox="0 0 56 56" style="color:${color};width:${size}px;height:${size}px"><circle class="track" cx="28" cy="28" r="${r}"/><circle class="bar" cx="28" cy="28" r="${r}" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}"/><text x="28" y="33" text-anchor="middle">${esc(label)}</text></svg>`;
}
const sw = (act, on, extra = '') => `<label class="switch"><input type="checkbox" data-change="${act}" ${extra} ${on ? 'checked' : ''}><span class="track"></span><span class="thumb"></span></label>`;
const seg = (act, items, cur) => `<div class="seg">${items.map(([v, l]) => `<button data-act="${act}" data-v="${v}" class="${v === cur ? 'on' : ''}">${v === cur && !IOS ? icon('check', 'sm') : ''}${l}</button>`).join('')}</div>`;

let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

let sheetToken = 0;
function openSheet(html) {
  const root = $('#sheet-root'); sheetToken++;
  root.innerHTML = `<div class="scrim" data-act="close-sheet"></div><div class="sheet" role="dialog" aria-modal="true"><div class="grabber"></div>${html}</div>`;
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add('open')));
}
function closeSheet() {
  const root = $('#sheet-root'), tok = ++sheetToken;
  root.classList.remove('open');
  setTimeout(() => { if (tok === sheetToken) root.innerHTML = ''; }, 300);
}
const sheetHead = (title, sub = '') => `<div class="sheet-head"><div><h3>${esc(title)}</h3>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}</div><button class="icon-btn" data-act="close-sheet" aria-label="${tt('Kapat', 'Close')}">${icon('close')}</button></div>`;

let dialogResolve = null;
function confirmDialog(title, msg, ok, danger = false, cancel) {
  ok = ok || tt('Tamam', 'OK'); if (cancel === undefined) cancel = tt('Vazgeç', 'Cancel');
  const root = $('#dialog-root');
  root.innerHTML = `<div class="scrim" data-act="dlg-no"></div><div class="dialog" role="alertdialog"><h3>${esc(title)}</h3><p>${esc(msg)}</p><div class="d-actions">${cancel ? `<button class="btn text" data-act="dlg-no">${esc(cancel)}</button>` : ''}<button class="btn text ${danger ? 'danger' : ''}" data-act="dlg-yes" style="${IOS && !danger ? 'font-weight:600' : ''}">${esc(ok)}</button></div></div>`;
  root.classList.add('open');
  return new Promise(res => { dialogResolve = res; });
}
function closeDialog(v) { $('#dialog-root').classList.remove('open'); $('#dialog-root').innerHTML = ''; if (dialogResolve) { dialogResolve(v); dialogResolve = null; } }

function copyText(text) {
  if (Native.post('copy', text)) return;
  const fallback = () => {
    const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast(tt('Panoya kopyalandı', 'Copied')); } catch (e) { toast(tt('Kopyalanamadı', 'Could not copy')); }
    ta.remove();
  };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => toast(tt('Panoya kopyalandı', 'Copied')), fallback);
  else fallback();
}
function shareText(text, title = brand()) {
  if (Native.post('share', { title, text })) return;
  if (navigator.share) navigator.share({ title, text }).catch(() => { });
  else copyText(text);
}

/* ---------------- Hatırlatıcı senkronizasyonu ---------------- */
function syncReminders(requestPermission = false) {
  if (state.role === 'doctor') { Native.post('setReminders', { reminders: [], requestPermission, lang: L() }); return; }
  const list = state.reminders.filter(r => r.on).map(r => ({ id: r.id, title: brand(), body: tt(`${remLabel(r)} zamanı 🩸`, `Time for your ${remLabel(r).toLowerCase()} 🩸`), time: r.time }));
  const b = state.profile.birthDate;
  if (b && !state.postpartum.ogttDate) {
    const start = addDays(pkey(b), 28);
    if (start > today()) list.push({ id: 'pp_ogtt', title: tt('Doğum sonrası kontrol', 'Postpartum check'), body: tt('75 g OGTT testiniz için uygun dönem başladı. Hekiminizle randevu planlayın.', 'The window for your 75 g OGTT has started. Book an appointment with your doctor.'), time: '10:00', date: dkey(start) });
  }
  Native.post('setReminders', { reminders: list, requestPermission, lang: L() });
}

/* =========================================================
   GÖRÜNÜMLER
   ========================================================= */
const TABS = () => [
  { id: 'today', label: tt('Bugün', 'Today'), icon: 'drop' },
  { id: 'chart', label: tt('Grafik', 'Charts'), icon: 'chart' },
  { id: 'food', label: tt('Beslenme', 'Food'), icon: 'food' },
  { id: 'report', label: tt('Rapor', 'Report'), icon: 'report' },
  { id: 'profile', label: tt('Profil', 'Profile'), icon: 'user' },
];

function render() {
  document.documentElement.lang = L();
  const app = $('#app');
  if (ui.link) { drawLink(app); return; }
  if (ui.install || installFirst()) { app.dataset.tab = 'install'; app.innerHTML = viewInstall(); return; }
  if (isDoctor() && !state.onboarded) { app.dataset.tab = 'auth'; app.innerHTML = viewDoctorAuth(); return; }
  if (!state.onboarded) { app.innerHTML = viewOnboarding(); return; }
  const tabs = isDoctor() ? DTABS() : TABS(), views = isDoctor() ? DVIEWS : VIEWS;
  if (!views[ui.tab]) ui.tab = tabs[0].id;
  const v = views[ui.tab]();
  const page = ui.tab + (ui.dPatient ? ':' + ui.dPatient : '');
  const keepScroll = app.dataset.tab === page ? ($('#view') || {}).scrollTop || 0 : 0;
  app.dataset.tab = page;
  const chatBtn = !isDoctor() && care.session && activeLinks().some(l => l.allow_messages) ? `<button class="icon-btn badge-wrap" data-act="${activeLinks().filter(l => l.allow_messages).length === 1 ? 'c-chat' : 'tab'}" data-v="${activeLinks().filter(l => l.allow_messages).length === 1 ? activeLinks().find(l => l.allow_messages).id : 'profile'}" aria-label="${tt('Hekimime yaz', 'Message my doctor')}">${icon('chat')}<i class="nbadge" data-badge="unread" ${unreadTotal() ? '' : 'hidden'}>${unreadTotal()}</i></button>` : '';
  app.innerHTML = `
  <div class="shell${isDoctor() ? ' doctor' : ''}">
    <header class="appbar" id="appbar"><div class="appbar-inner">${v.back ? `<button class="icon-btn back" data-act="d-back" aria-label="${tt('Geri', 'Back')}">${icon('left')}</button>` : ''}<div class="appbar-title">${esc(v.title)}</div><div class="appbar-actions">${v.actions || ''}${chatBtn}</div></div></header>
    <main class="view" id="view"><h1 class="large-title">${esc(v.title)}</h1>${ui.tab === 'today' || ui.tab === 'patients' ? versionCard() : ''}${ui.tab === 'today' ? careBanner() + installCard() + syncCard() : ''}${v.html}</main>
    <nav class="tabbar" role="tablist">${tabs.map(t => `<button class="tab ${t.id === ui.tab ? 'active' : ''}" role="tab" aria-selected="${t.id === ui.tab}" data-act="tab" data-v="${t.id}"><span class="pill">${icon(t.icon)}${t.badge ? `<i class="nbadge" data-badge="${t.badge}" ${(t.badge === 'alerts' ? openAlertCount() : unreadTotal()) ? '' : 'hidden'}>${t.badge === 'alerts' ? openAlertCount() : unreadTotal()}</i>` : ''}</span><span>${t.label}</span></button>`).join('')}</nav>
  </div>`;
  const view = $('#view'), bar = $('#appbar');
  view.scrollTop = keepScroll;
  const onScroll = () => bar.classList.toggle('scrolled', view.scrollTop > (IOS ? 36 : 4));
  view.addEventListener('scroll', onScroll, { passive: true }); onScroll();
}
function go(tab) { ui.tab = tab; if (tab === 'patients') ui.dPatient = null; render(); $('#view') && ($('#view').scrollTop = 0); }

/* ---------------- Bugün ---------------- */
function viewToday() {
  const d = pkey(ui.day), isToday = ui.day === dkey(today());
  const day = state.readings[ui.day] || {};
  const done = SLOTS.filter(s => day[s.id]).length;
  const inT = SLOTS.filter(s => statusOf(s.id, day[s.id]) === 'ok').length;
  const ga = gestation(d);
  const name = state.profile.name.trim().split(' ')[0];
  const h = new Date().getHours();
  const greet = h < 6 ? tt('İyi geceler', 'Good night') : h < 12 ? tt('Günaydın', 'Good morning') : h < 18 ? tt('İyi günler', 'Good afternoon') : tt('İyi akşamlar', 'Good evening');
  const lows = SLOTS.filter(s => statusOf(s.id, day[s.id]) === 'low');
  const born = !!state.profile.birthDate;

  let pp = '';
  if (born) {
    const p = postpartumInfo();
    if (p.phase !== 'done') pp = `<button class="alert ${p.phase === 'now' || p.phase === 'late' ? 'high' : 'info'}" style="width:100%;text-align:left" data-act="tab" data-v="profile">${icon('baby')}<div class="alert-body"><b>${esc(p.title)}</b>${esc(p.text)}</div></button>`;
  }

  const slots = SLOTS.map(s => {
    const r = day[s.id], st = statusOf(s.id, r);
    const tgt = targetFor(s.id, r ? r.mode : undefined);
    return `<button class="slot s-${st}" data-act="entry" data-v="${s.id}">
      <div class="s-head">${icon(s.icon, 'sm')}<span>${sLabel(s)}</span></div>
      ${r ? `<div class="s-val">${G(r.v)}<small>${UL()}</small></div><div class="muted small" style="margin-top:-4px">${s.pp ? `${modeLabel(r.mode)} · ` : ''}${tt('hedef', 'target')} &lt;${G(tgt)}</div>` : `<div class="s-add">${icon('plus', 'sm')} ${tt('Ölçüm ekle', 'Add reading')}</div>`}
      ${slotSpark(s.id)}
      <div class="s-foot">${r ? `<span class="badge bg-${st}">${stLabel(st)}</span><span>${esc(r.t)}</span>` : `<span>${tt('Hedef', 'Target')} &lt;${G(tgt)}</span><span>${s.pp ? modeLabel(state.settings.ppMode) : esc(s.hint[EN() ? 1 : 0].split(',')[0])}</span>`}</div>
    </button>`;
  }).join('');

  const rem = state.reminders.slice().sort((a, b) => a.time.localeCompare(b.time));
  const remHtml = rem.map(r => `<div class="li"><div class="li-icon">${icon('bell', 'sm')}</div><div class="li-text"><div class="li-title">${esc(remLabel(r))}</div><div class="li-sub">${tt('Her gün', 'Every day')} ${esc(r.time)}</div></div>${sw('rem-toggle', r.on, `data-id="${r.id}"`)}</div>`).join('');

  return {
    title: tt('Bugün', 'Today'),
    html: `
    <div class="card hero${born ? '' : ' photo'}">
      ${born ? '' : '<img class="hero-img ph-img" src="img/gebe-kare.webp" alt="" aria-hidden="true">'}
      <div class="hero-text">
        <div class="hero-greet">${greet}${name ? ', ' + esc(name) : ''}</div>
        ${ga ? `<div class="hero-week"><b>${ga.w}<small>+${ga.d}</small></b><span>${tt('gebelik<br>haftası', 'weeks<br>pregnant')}</span></div>
        <div class="hero-sub">${tt(`Doğuma yaklaşık <b>${ga.left} gün</b>`, `About <b>${ga.left} days</b> to go`)}</div>${pregBar(ga)}`
        : born ? `<div class="hero-sub" style="margin-top:8px">${tt('Doğum sonrası takip dönemindesiniz', 'You are in the postpartum follow-up period')}</div>`
        : `<div class="hero-sub" style="margin-top:8px">${tt('Tahmini doğum tarihinizi <b>Profil</b> sekmesinden ekleyin', 'Add your due date in the <b>Profile</b> tab')}</div>`}
      </div>
      ${born ? `<div class="hero-art">${ILL.baby()}</div>` : ''}
    </div>
    ${pp}
    ${state.guideSeen ? '' : guideCta()}
    <div class="daynav">
      <button class="icon-btn" data-act="day" data-v="-1" aria-label="${tt('Önceki gün', 'Previous day')}">${icon('left')}</button>
      <div class="d-label"><b>${isToday ? tt('Bugün', 'Today') : esc(fmt(d, { weekday: 'long' }))}</b><span>${esc(fmt(d, { day: 'numeric', month: 'long', year: 'numeric' }))}</span></div>
      <button class="icon-btn" data-act="day" data-v="1" ${isToday ? 'disabled' : ''} aria-label="${tt('Sonraki gün', 'Next day')}">${icon('right')}</button>
    </div>
    <div class="card"><div class="progress-row">
      ${ring(done / 4, 'var(--primary)', `${done}/4`)}
      <div class="grow"><div class="card-title">${done === 4 ? tt('Günün ölçümleri tamam 🎉', 'All readings done today 🎉') : tt(`${4 - done} ölçüm kaldı`, `${4 - done} reading${4 - done > 1 ? 's' : ''} to go`)}</div>
      <div class="muted small">${done ? tt(`${inT} ölçüm hedefte · ${done - inT} hedef dışı`, `${inT} in target · ${done - inT} out of target`) : tt('Ölçüm yapmak için bir karta dokunun', 'Tap a card to add a reading')}</div></div>
    </div></div>
    ${lows.length ? `<div class="alert low">${icon('alert')}<div class="alert-body"><b style="color:var(--low)">${tt('Düşük şeker (hipoglisemi) kaydedildi', 'Low blood sugar (hypoglycaemia) recorded')}</b>${esc(hypoAdvice())}</div></div>` : ''}
    <div class="slots">${slots}</div>
    ${weekCard()}
    ${state.guideSeen ? guideCta() : ''}
    <div class="card">
      <div class="row between" style="margin-bottom:10px"><div><div class="card-title">${tt('Tokluk ölçüm zamanı', 'After-meal check time')}</div><div class="muted small">${tt('Hekiminizin önerdiği zamanı seçin', 'Choose the time your doctor recommends')}</div></div></div>
      ${seg('ppmode', [['1h', `${modeLabel('1h')} (<${G(T().pp1)})`], ['2h', `${modeLabel('2h')} (<${G(T().pp2)})`]], state.settings.ppMode)}
    </div>
    <div class="section-title">${tt('Hatırlatıcılar', 'Reminders')}</div>
    <div class="list">${remHtml}<button class="li" data-act="tab" data-v="profile"><div class="li-text"><div class="li-title" style="color:var(--primary)">${tt('Saatleri düzenle', 'Edit times')}</div></div><div class="li-end">${icon('right', 'sm')}</div></button></div>
    ${!Native.available ? `<div class="alert info">${icon('info')}<div class="alert-body">${webReminderNote()}</div></div>` : ''}
    <p class="disclaimer">${tt('Bu uygulama tanı veya tedavi önerisi vermez; insülin/ilaç dozu önermez. Değerlendirme için hekiminize danışın.', 'This app does not diagnose or recommend treatment, and never suggests insulin or medication doses. Ask your doctor to review your readings.')}</p>`,
  };
}

const entryRange = () => isMmol() ? [dec('1.1'), dec('33.3')] : ['20', '600'];
function entrySheet(slotId) {
  const s = SLOT[slotId], day = state.readings[ui.day] || {}, r = day[slotId];
  const mode = r ? (r.mode || state.settings.ppMode) : state.settings.ppMode;
  const isToday = ui.day === dkey(today());
  openSheet(`
    ${sheetHead(sLabel(s), fmt(pkey(ui.day), { day: 'numeric', month: 'long', weekday: 'long' }))}
    <form id="entry-form" data-slot="${slotId}" autocomplete="off">
      <div class="big-input-wrap"><input class="big-input" id="e-val" type="text" inputmode="${isMmol() ? 'decimal' : 'numeric'}" placeholder="—" value="${r ? G(r.v) : ''}" aria-label="${tt('Glukoz değeri', 'Glucose value')}"><span class="unit">${UL()}</span></div>
      <div class="live-status" id="e-status"></div>
      <button type="button" class="g-help" data-act="guide-open">${icon('play', 'sm fill')} ${tt('Nasıl ölçülür? 1 dakikada izleyin', 'How to check? Watch in 1 minute')}</button>
      ${s.pp ? `<label class="field"><span>${tt('Yemekten sonra', 'After the meal')}</span>${seg('e-mode', [['1h', modeLabel('1h')], ['2h', modeLabel('2h')]], mode)}</label>` : ''}
      <input type="hidden" id="e-mode" value="${mode}">
      <label class="field"><span>${tt('Saat', 'Time')}</span><input class="input" type="time" id="e-time" value="${r ? esc(r.t) : (isToday ? nowTime() : '')}"></label>
      <label class="field"><span>${tt('Not (isteğe bağlı)', 'Note (optional)')}</span><input class="input" id="e-note" maxlength="140" placeholder="${tt('ör. yemekte pilav vardı, yürüyüş yaptım', 'e.g. had rice, went for a walk')}" value="${r ? esc(r.note || '') : ''}"></label>
      <div class="btn-row">${r ? `<button type="button" class="btn danger" data-act="entry-del" data-v="${slotId}">${icon('trash', 'sm')} ${tt('Sil', 'Delete')}</button>` : ''}<button type="submit" class="btn">${icon('check', 'sm')} ${tt('Kaydet', 'Save')}</button></div>
    </form>`);
  updateLiveStatus();
  setTimeout(() => { const el = $('#e-val'); if (el && !r) el.focus(); }, 320);
}
function updateLiveStatus() {
  const form = $('#entry-form'); if (!form) return;
  const slot = form.dataset.slot, raw = $('#e-val').value.trim(), v = PG(raw), mode = $('#e-mode').value;
  const box = $('#e-status');
  if (!raw || !v) { box.innerHTML = `<span class="muted small">${tt('Hedef', 'Target')}: &lt;${GU(targetFor(slot, mode))}</span>`; return; }
  if (v < 20 || v > 600) { const [a, b] = entryRange(); box.innerHTML = `<span class="badge bg-empty">${tt(`${a}–${b} arasında bir değer girin`, `Enter a value between ${a} and ${b}`)}</span>`; return; }
  const st = statusOf(slot, { v, mode });
  box.innerHTML = `<span class="badge bg-${st}" style="font-size:14px;padding:6px 12px">${st === 'ok' ? icon('check', 'sm') : icon('alert', 'sm')} ${stLabel(st)} · ${st === 'low' ? `&lt;${GU(T().hypo)}` : `${tt('hedef', 'target')} &lt;${G(targetFor(slot, mode))}`}</span>`;
}
function saveEntry(form) {
  const slot = form.dataset.slot, v = PG($('#e-val').value);
  const [a, b] = entryRange();
  if (!v || v < 20 || v > 600) { toast(tt(`Lütfen ${a}–${b} ${UL()} arasında bir değer girin`, `Please enter a value between ${a} and ${b} ${UL()}`)); $('#e-val').focus(); return; }
  const rec = { v, t: $('#e-time').value || nowTime(), note: $('#e-note').value.trim() };
  if (SLOT[slot].pp) rec.mode = $('#e-mode').value;
  state.readings[ui.day] = { ...(state.readings[ui.day] || {}), [slot]: rec };
  save(); closeSheet(); render(); careMarkReading(ui.day, slot);
  const st = statusOf(slot, rec);
  if (st === 'low') setTimeout(() => confirmDialog(tt('Düşük şeker uyarısı', 'Low blood sugar'), `${GU(v)} — ${tt(`${GU(T().hypo)} altında.`, `below ${GU(T().hypo)}.`)} ${hypoAdvice()}`, tt('Anladım', 'Got it'), false, ''), 350);
  else toast((st === 'ok' ? tt('Kaydedildi · Hedefte 👍', 'Saved · In target 👍') : tt('Kaydedildi · Hedefin üzerinde', 'Saved · Above target')) + alertNote(v));
}

/* ---------------- Grafik ---------------- */
function viewChart() {
  const end = today(), s7 = stats(end, 7);
  const n = ui.chartRange;
  const pctColor = s7.inPct >= .8 ? 'var(--ok)' : s7.inPct >= .6 ? 'var(--high)' : 'var(--low)';
  const avgRows = SLOTS.map(s => {
    let sum = 0, c = 0, hi = 0;
    for (let i = 0; i < 7; i++) { const r = (state.readings[dkey(addDays(end, -i))] || {})[s.id]; if (r) { sum += r.v; c++; if (statusOf(s.id, r) !== 'ok') hi++; } }
    const avg = c ? Math.round(sum / c) : null;
    const st = avg == null ? 'empty' : statusOf(s.id, { v: avg });
    return `<div class="li"><div class="li-icon">${icon(s.icon, 'sm')}</div><div class="li-text"><div class="li-title">${sLabel(s)}</div><div class="li-sub">${tt(`${c} ölçüm${c ? ` · ${hi} hedef dışı` : ''}`, `${c} reading${c === 1 ? '' : 's'}${c ? ` · ${hi} out of target` : ''}`)}</div></div><div class="li-end"><span class="badge bg-${st}" style="font-size:14px">${avg == null ? '—' : `${G(avg)} ${tt('ort.', 'avg')}`}</span></div></div>`;
  }).join('');
  const msg = s7.total === 0 ? tt('Henüz ölçüm yok', 'No readings yet') : s7.inPct >= .8 ? tt('Harika gidiyorsunuz! 🌱', 'You are doing great! 🌱') : s7.inPct >= .6 ? tt('İyi yoldasınız, devam edin.', 'Good progress, keep going.') : tt('Hedef dışı değerler artmış, hekiminizle paylaşın.', 'More readings are out of target. Share them with your doctor.');
  return {
    title: tt('Grafik', 'Charts'),
    html: `
    <div class="card"><div class="big-stat">
      ${ring(s7.inPct, pctColor, s7.total ? pct(s7.inPct) : '—', 92)}
      <div class="grow"><div class="card-title">${tt('Hedefte kalma', 'Time in target')}</div><div class="muted small">${tt(`Son 7 gün · ${s7.inT}/${s7.total} ölçüm hedefte`, `Last 7 days · ${s7.inT}/${s7.total} readings in target`)}</div>
      <div class="muted small" style="margin-top:6px">${msg}</div></div>
    </div></div>
    <div class="stat-grid">
      <div class="stat"><div class="k">${tt('Açlık hedef üstü', 'Fasting above target')}</div><div class="v ${s7.fHigh ? 'st-high' : ''}">${s7.fHigh}<small> / ${s7.fCount}</small></div></div>
      <div class="stat"><div class="k">${tt('Tokluk hedef üstü', 'After-meal above target')}</div><div class="v ${s7.ppHigh ? 'st-high' : ''}">${s7.ppHigh}<small> / ${s7.ppCount}</small></div></div>
      <div class="stat"><div class="k">${tt('Düşük', 'Low')} (&lt;${G(T().hypo)})</div><div class="v ${s7.lows ? 'st-low' : ''}">${s7.lows}</div></div>
      <div class="stat"><div class="k">${tt('Ölçüm tamamlama', 'Readings completed')}</div><div class="v">${pct(s7.completeness)}<small> ${s7.total}/${s7.expected}</small></div></div>
    </div>
    <div class="card chart">
      <div class="row between" style="margin-bottom:8px"><div class="card-title">${tt('Seyir', 'Trend')}</div><div style="width:190px">${seg('range', [['7', tt('7 gün', '7 days')], ['14', tt('14 gün', '14 days')]], String(n))}</div></div>
      ${trendChart(n)}
      <div class="legend"><span><i style="background:var(--fast-line)"></i>${sLabel('fasting')}</span><span><i style="background:var(--pp-line)"></i>${tt('Tokluk', 'After meals')}</span><span style="color:var(--fast-line)"><i class="dash"></i><span class="muted">${tt('Açlık hedefi', 'Fasting target')} ${G(T().fasting)}</span></span><span style="color:var(--pp-line)"><i class="dash"></i><span class="muted">${tt('Tokluk hedefi', 'After-meal target')} ${G(state.settings.ppMode === '2h' ? T().pp2 : T().pp1)}</span></span></div>
    </div>
    <div class="card chart">
      <div class="card-title">${tt('Günlük hedefte kalma', 'Daily time in target')}</div><div class="muted small" style="margin-bottom:8px">${tt('Her gün, girilen ölçümlerin kaçta kaçı hedefteydi', 'Share of each day’s readings that were in target')}</div>
      ${dailyBars(n)}
    </div>
    <div class="card">
      <div class="card-title">${tt('Ölçüm haritası · 14 gün', 'Reading map · 14 days')}</div><div class="muted small" style="margin-bottom:10px">${tt('Her kare bir ölçüm; satırlar öğünleri gösterir', 'Each square is one reading; rows are meals')}</div>
      ${weekGrid(14, false)}${wgLegend()}
    </div>
    <div class="section-title">${tt('Son 7 gün ortalamaları', 'Last 7 days averages')}</div>
    <div class="list">${avgRows}</div>`,
  };
}
function trendChart(n) {
  const W = 340, H = 200, pl = 32, pr = 8, pt = 10, pb = 24, end = today();
  const days = [];
  for (let i = n - 1; i >= 0; i--) { const d = addDays(end, -i); days.push({ d, r: state.readings[dkey(d)] || {} }); }
  let maxV = 160;
  days.forEach(x => SLOTS.forEach(s => { if (x.r[s.id]) maxV = Math.max(maxV, x.r[s.id].v); }));
  const ymin = 50, ymax = Math.ceil((maxV + 10) / 50) * 50;
  const X = i => pl + (n === 1 ? 0 : i * (W - pl - pr) / (n - 1));
  const Y = v => pt + (ymax - v) * (H - pt - pb) / (ymax - ymin);
  // Eksen çizgileri seçili birimde yuvarlak değerlere oturur (mg/dL: 50'şer, mmol/L: 2'şer)
  const ticks = isMmol() ? [3, 5, 7, 9, 11, 13, 15, 17, 19].map(m => m * MMOL).filter(v => v >= ymin && v <= ymax) : Array.from({ length: (ymax - ymin) / 50 + 1 }, (_, i) => ymin + i * 50);
  let grid = '', axis = '';
  ticks.forEach(v => { grid += `<line x1="${pl}" x2="${W - pr}" y1="${Y(v)}" y2="${Y(v)}"/>`; axis += `<text x="${pl - 6}" y="${Y(v) + 3}" text-anchor="end">${isMmol() ? Math.round(v / MMOL) : v}</text>`; });
  days.forEach((x, i) => { if (n <= 7 || i % 2 === (n - 1) % 2) axis += `<text x="${X(i)}" y="${H - 6}" text-anchor="middle">${x.d.getDate()}</text>`; });
  const ppT = state.settings.ppMode === '2h' ? T().pp2 : T().pp1;
  const tline = (v, c) => `<line x1="${pl}" x2="${W - pr}" y1="${Y(v)}" y2="${Y(v)}" stroke="${c}" stroke-width="1.5" stroke-dasharray="5 4" opacity=".8"/>`;
  const hypoZone = `<rect x="${pl}" y="${Y(T().hypo)}" width="${W - pl - pr}" height="${Y(ymin) - Y(T().hypo)}" fill="var(--low)" opacity=".07"/>`;
  let fPath = '', pen = false, fDots = '';
  days.forEach((x, i) => {
    const r = x.r.fasting;
    if (r) { fPath += `${pen ? 'L' : 'M'}${X(i).toFixed(1)},${Y(r.v).toFixed(1)}`; pen = true; fDots += `<circle cx="${X(i)}" cy="${Y(r.v)}" r="3.5" fill="var(--fast-line)" stroke="var(--surface)" stroke-width="1.5"/>`; }
    else pen = false;
  });
  let pPath = '', ppen = false, pDots = '';
  days.forEach((x, i) => {
    const vals = SLOTS.filter(s => s.pp && x.r[s.id]).map(s => [s.id, x.r[s.id]]);
    vals.forEach(([sid, r], j) => {
      const st = statusOf(sid, r);
      pDots += `<circle cx="${(X(i) + (j - (vals.length - 1) / 2) * 3).toFixed(1)}" cy="${Y(r.v).toFixed(1)}" r="2.6" fill="${st === 'ok' ? 'var(--pp-line)' : st === 'low' ? 'var(--low)' : 'var(--high)'}" opacity=".9"/>`;
    });
    if (vals.length) { const m = vals.reduce((a, [, r]) => a + r.v, 0) / vals.length; pPath += `${ppen ? 'L' : 'M'}${X(i).toFixed(1)},${Y(m).toFixed(1)}`; ppen = true; }
    else ppen = false;
  });
  const area = (pts, id) => {
    let out = '', seg = [];
    const flush = () => { if (seg.length > 1) out += `<path d="M${seg.map(p => p.join(',')).join('L')}L${seg[seg.length - 1][0]},${Y(ymin).toFixed(1)}L${seg[0][0]},${Y(ymin).toFixed(1)}Z" fill="url(#${id})"/>`; seg = []; };
    pts.forEach(p => p ? seg.push(p) : flush()); flush(); return out;
  };
  const fPts = days.map((x, i) => x.r.fasting ? [X(i).toFixed(1), Y(x.r.fasting.v).toFixed(1)] : null);
  const gid = 'g' + uid();
  const defs = `<defs><linearGradient id="${gid}a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--fast-line)" stop-opacity=".3"/><stop offset="1" stop-color="var(--fast-line)" stop-opacity="0"/></linearGradient></defs>`;
  const empty = !fPath && !pPath;
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${tt(`${n} günlük glukoz seyri`, `${n}-day glucose trend`)} (${UL()})">
    ${defs}${hypoZone}<g class="grid">${grid}</g>${area(fPts, gid + 'a')}
    ${tline(T().fasting, 'var(--fast-line)')}${tline(ppT, 'var(--pp-line)')}
    <path d="${pPath}" fill="none" stroke="var(--pp-line)" stroke-width="2" opacity=".55"/>
    <path d="${fPath}" fill="none" stroke="var(--fast-line)" stroke-width="2.5" stroke-linejoin="round"/>
    ${pDots}${fDots}
    <g class="axis">${axis}<text x="2" y="${pt - 2}" text-anchor="start" font-size="8">${UL()}</text></g>
    ${empty ? `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" fill="var(--muted)" font-size="13">${tt('Henüz ölçüm yok', 'No readings yet')}</text>` : ''}
  </svg>`;
}

/* ---------------- Beslenme ---------------- */
/* ---------------- Kişisel günlük besin ihtiyacı ----------------
   Enerji: gebelik öncesi BKİ kategorisine göre kcal/kg (ACOG; Mirghani Dirar & Doupis 2017, doi:10.4239/wjd.v8.i12.489):
   zayıf 35, normal 30, fazla kilolu/obez 24 kcal/kg/gün; güncel kilo ile. Alt sınır 1800 kcal (ADA; Nutrients 2024, doi:10.3390/nu16081217).
   Karbonhidrat: enerjinin %45'i, en az 175 g (ADA, %35–50). Protein: enerjinin %20'si, en az 71 g (ADA). Yağ: %35 (IOM %20–35).
   Lif: 28 g (ADA). Karbonhidrat dağılımı: kahvaltı %10–15 (15–30 g), öğle %20–30, akşam %30–40, ara öğünler kalan
   (J Diabetes Res 2021, doi:10.1155/2021/5266919). */
const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : NaN; };
function nutritionNeeds() {
  const P = state.profile, h = num(P.height), pw = num(P.preWeight), cw0 = num(P.curWeight);
  if (!(h >= 120 && h <= 220 && pw >= 30 && pw <= 250)) return null;
  const cw = cw0 >= 30 && cw0 <= 250 ? cw0 : pw;
  const bmi = pw / ((h / 100) ** 2);
  const cat = bmi < 18.5 ? 'under' : bmi < 25 ? 'normal' : bmi < 30 ? 'over' : 'obese';
  const kpk = { under: 35, normal: 30, over: 24, obese: 24 }[cat];
  const raw = cw * kpk;
  const kcal = Math.max(1800, Math.round(raw / 10) * 10);
  const carb = Math.max(175, Math.round(kcal * 0.45 / 4));
  const prot = Math.max(71, Math.round(kcal * 0.20 / 4));
  const fat = Math.round(kcal * 0.35 / 9);
  const breakfast = Math.min(30, Math.max(15, Math.round(carb * 0.15)));
  const lunch = Math.round(carb * 0.25), dinner = Math.round(carb * 0.30);
  const snack = Math.round((carb - breakfast - lunch - dinner) / 3);
  return { h, pw, cw, bmi, cat, kpk, kcal, floored: raw < 1800, carb, prot, fat, fiber: 28, meals: { breakfast, lunch, dinner, snack } };
}
const catLabel = c => ({ under: tt('zayıf', 'underweight'), normal: tt('normal kilolu', 'normal weight'), over: tt('fazla kilolu', 'overweight'), obese: tt('obez', 'obese') })[c];
const fmt1 = x => dec(x.toFixed(1));
function mealRange(meal, nd) {
  if (!nd) return [meal.min, meal.max];
  const t = nd.meals[meal.id === 'snack' ? 'snack' : meal.id];
  let lo = Math.round(t * 0.85 / 5) * 5, hi = Math.round(t * 1.15 / 5) * 5;
  if (meal.id === 'breakfast') { lo = Math.max(15, lo); hi = Math.min(30, Math.max(hi, lo + 5)); }
  if (hi <= lo) hi = lo + 5;
  return [lo, hi];
}
function needsCard(nd) {
  if (!nd) return `<div class="card needs empty">
    <div class="row" style="align-items:flex-start"><div class="li-icon" style="width:44px;height:44px;border-radius:14px;display:grid;place-items:center;background:var(--primary-container);color:var(--on-primary-container);flex:none">${icon('target')}</div>
    <div class="grow"><div class="card-title">${tt('Size özel günlük ihtiyaç', 'Your daily needs')}</div><div class="muted small">${tt('Boyunuzu ve kilonuzu girin; kılavuzlara göre günlük enerji, karbonhidrat, protein ve yağ ihtiyacınızı hesaplayalım. Öğün aralıkları da buna göre ayarlanır.', 'Enter your height and weight and we will work out your daily energy, carbohydrate, protein and fat needs from the guidelines. Meal ranges will follow.')}</div></div></div>
    <button class="btn tonal block" style="margin-top:14px" data-act="body-edit">${icon('edit', 'sm')} ${tt('Boy ve kilomu gir', 'Enter height and weight')}</button></div>`;
  const kc = nd.carb * 4, kp = nd.prot * 4, kf = nd.fat * 9, tot = kc + kp + kf;
  const pc = Math.round(kc / tot * 100), pp = Math.round(kp / tot * 100), pf = 100 - pc - pp;
  const M = nd.meals;
  return `<div class="card needs">
    <div class="row between" style="align-items:flex-start"><div><div class="card-title">${tt('Günlük ihtiyacınız', 'Your daily needs')}</div>
      <div class="muted small">${tt(`Gebelik öncesi BKİ ${fmt1(nd.bmi)} (${catLabel(nd.cat)}) · ${nd.kpk} kcal/kg × ${fmt1(nd.cw)} kg`, `Pre-pregnancy BMI ${fmt1(nd.bmi)} (${catLabel(nd.cat)}) · ${nd.kpk} kcal/kg × ${fmt1(nd.cw)} kg`)}${nd.floored ? tt(' · en az 1800 kcal', ' · at least 1800 kcal') : ''}</div></div>
      <button class="icon-btn" data-act="body-edit" aria-label="${tt('Boy ve kiloyu düzenle', 'Edit height and weight')}">${icon('edit')}</button></div>
    <div class="kcal-big">${nd.kcal.toLocaleString(LOCALE())}<span> kcal / ${tt('gün', 'day')}</span></div>
    <div class="macro-bar" role="img" aria-label="${tt(`Karbonhidrat %${pc}, protein %${pp}, yağ %${pf}`, `Carbohydrate ${pc}%, protein ${pp}%, fat ${pf}%`)}"><i class="m-c" style="width:${pc}%"></i><i class="m-p" style="width:${pp}%"></i><i class="m-f" style="width:${pf}%"></i></div>
    <div class="macro-grid">
      <div><i class="dot m-c"></i><b>${nd.carb} g</b><span>${tt('Karbonhidrat', 'Carbohydrate')} · ${pct(pc / 100)}</span></div>
      <div><i class="dot m-p"></i><b>${nd.prot} g</b><span>${tt('Protein', 'Protein')} · ${pct(pp / 100)}</span></div>
      <div><i class="dot m-f"></i><b>${nd.fat} g</b><span>${tt('Yağ', 'Fat')} · ${pct(pf / 100)}</span></div>
      <div><i class="dot m-l"></i><b>${nd.fiber} g</b><span>${tt('Lif', 'Fibre')}</span></div>
    </div>
    <div class="section-title" style="margin:14px 0 6px">${tt('Karbonhidratın öğünlere dağılımı', 'Carbohydrate across the day')}</div>
    <div class="meal-split">
      <div><span>${tt('Kahvaltı', 'Breakfast')}</span><b>${M.breakfast} g</b></div>
      <div><span>${tt('Öğle', 'Lunch')}</span><b>${M.lunch} g</b></div>
      <div><span>${tt('Akşam', 'Dinner')}</span><b>${M.dinner} g</b></div>
      <div><span>${tt('3 ara öğün', '3 snacks')}</span><b>${tt(`her biri ${M.snack} g`, `${M.snack} g each`)}</b></div>
    </div>
    <p class="muted small" style="margin:10px 0 0">${tt('ADA ve ACOG önerilerine göre hesaplanmıştır: günde en az 175 g karbonhidrat, 71 g protein ve 28 g lif. Gebelikte kilo vermeye yönelik değildir. Hekiminiz ya da diyetisyeniniz farklı önerirse onu izleyin.', 'Based on ADA and ACOG guidance: at least 175 g carbohydrate, 71 g protein and 28 g fibre a day. Not a weight-loss plan; weight loss is not advised in pregnancy. Follow your doctor or dietitian if they advise differently.')}</p>
  </div>`;
}
function bodySheet() {
  const P = state.profile;
  openSheet(`${sheetHead(tt('Boy ve kilo', 'Height and weight'))}
    <p class="muted" style="margin-top:0">${tt('Günlük besin ihtiyacınızı hesaplamak için kullanılır. Gebelik öncesi kilonuz BKİ kategorinizi belirler.', 'Used to work out your daily nutrition needs. Your pre-pregnancy weight sets your BMI category.')}</p>
    <form id="body-form">
      <label class="field"><span>${tt('Boy (cm)', 'Height (cm)')}</span><input class="input" id="b-h" inputmode="numeric" placeholder="165" value="${esc(P.height)}"></label>
      <div class="row"><label class="field grow"><span>${tt('Gebelik öncesi kilo (kg)', 'Pre-pregnancy weight (kg)')}</span><input class="input" id="b-pw" inputmode="decimal" placeholder="62" value="${esc(P.preWeight)}"></label>
      <label class="field grow"><span>${tt('Şu anki kilo (kg)', 'Current weight (kg)')}</span><input class="input" id="b-cw" inputmode="decimal" placeholder="70" value="${esc(P.curWeight)}"></label></div>
      <button class="btn block" type="submit">${tt('Hesapla ve kaydet', 'Calculate and save')}</button>
    </form>`);
}


/* ---------------- Kendi yapay zekâ uygulamanla tabak hesabı ----------------
   Uygulama fotoğraf göndermez ve yapay zekâ ücreti ödemez. Gebe hazır komutu kopyalar, kendi yapay zekâ
   uygulamasına (ChatGPT, Gemini, Claude…) fotoğrafla birlikte yapıştırır, gelen kodu buraya geri yapıştırır.
   Sonuç her zaman kullanıcı onayından geçer. */
let aiResult = null;
function aiPrompt() {
  const list = FOODS.map(f => `${f.id}: ${f[L()][0]} — ${f[L()][1]}`).join('\n');
  if (EN()) return `The attached photo is a meal of a pregnant woman with gestational diabetes. Identify each food and estimate the portion shown.
Where possible, match foods to these standard portions (id: name — portion):
${list}

Rules:
- If a food matches the list, use its id and set "count" to how many of that portion are shown (whole number, at least 1).
- If it does not match, set "id" to null and estimate name, portion (with grams), and carbohydrate, protein and fat in grams.
- Ignore water, plates and cutlery. Do not give medical advice or insulin doses.

Reply with ONLY this code and nothing else, so I can paste it into my app:
{"items":[{"id":"ekmek","count":2},{"id":null,"name":"Shepherd's salad","portion":"1 bowl (150 g)","carb":6,"protein":1,"fat":5,"confidence":"medium"}],"note":"one short sentence"}`;
  return `Ekteki fotoğraf gebelik diyabeti olan birinin yemeği. Tabaktaki her besini tanı ve porsiyonunu tahmin et.
Mümkünse besinleri şu standart porsiyonlarla eşleştir (kod: ad — porsiyon):
${list}

Kurallar:
- Besin listede varsa kodunu yaz, "count" alanına o porsiyondan kaç tane olduğunu yaz (tam sayı, en az 1).
- Listede yoksa "id" alanını null yap; adını, porsiyonunu (gram ile) ve karbonhidrat, protein, yağ miktarını gram olarak tahmin et.
- Su, tabak ve çatal bıçağı sayma. Tıbbi öneri ya da insülin dozu verme.

Cevabı SADECE aşağıdaki biçimde, başka hiçbir şey yazmadan ver; uygulamama yapıştıracağım:
{"items":[{"id":"ekmek","count":2},{"id":null,"name":"Çoban salatası","portion":"1 kase (150 g)","carb":6,"protein":1,"fat":5,"confidence":"medium"}],"note":"kısa tek cümle"}`;
}
function aiParse(txt) {
  const t = String(txt || '');
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { const o = JSON.parse(t.slice(a, b + 1).replace(/[“”]/g, '"')); return o && Array.isArray(o.items) ? o : null; } catch (e) { return null; }
}
const clampG = v => Math.max(0, Math.min(400, Math.round(Number(v) || 0)));
function aiNormalize(res) {
  const items = Array.isArray(res && res.items) ? res.items : [];
  return {
    note: typeof res?.note === 'string' ? res.note.slice(0, 240) : '',
    items: items.slice(0, 15).map(it => {
      const f = it && it.id && FOOD[String(it.id)];
      if (f) return { kind: 'known', id: f.id, count: Math.max(1, Math.min(20, Math.round(Number(it.count) || 1))), conf: String(it.confidence || ''), on: true };
      return { kind: 'custom', name: String(it?.name || tt('Besin', 'Food')).slice(0, 60), portion: String(it?.portion || '').slice(0, 80), carb: clampG(it?.carb), p: clampG(it?.protein), f: clampG(it?.fat), conf: String(it?.confidence || ''), on: true };
    }),
  };
}
const aiVals = it => it.kind === 'known' ? { name: FOOD[it.id][L()][0], portion: `${it.count} × ${FOOD[it.id][L()][1]}`, carb: FOOD[it.id].carb * it.count, p: FOOD[it.id].p * it.count, f: FOOD[it.id].f * it.count } : it;
const confLbl = c => ({ high: tt('emin', 'confident'), medium: tt('orta', 'fairly sure'), low: tt('emin değil', 'unsure') })[c] || '';
function aiHelpSheet() {
  const n = AI_GUIDE_DATA.length, watch = state.aiGuideSeen
    ? `<button class="card g-cta compact ai-watch" data-act="guide-open" data-k="ai"><span class="g-thumb">${icon('play', 'sm fill')}</span><span class="grow"><span class="card-title" style="display:block;font-size:15px">${tt('Nasıl yapılır? İzleyin', 'How does it work? Watch')}</span><span class="muted small" style="display:block">${tt(`${n} adım · 40 saniye`, `${n} steps · 40 seconds`)}</span></span>${icon('right', 'sm')}</button>`
    : `<button class="card g-cta ai-watch" data-act="guide-open" data-k="ai"><span class="g-thumb">${icon('play', 'fill')}</span><span class="grow"><span class="card-title" style="display:block">${tt('Önce 40 saniyelik anlatımı izleyin', 'Watch the 40-second guide first')}</span><span class="muted small" style="display:block">${tt('Kopyala, yapıştır, fotoğraf ekle: adım adım gösteriyoruz', 'Copy, paste, add a photo: step by step')}</span></span></button>`;
  openSheet(`${sheetHead(tt('Yapay zekâ ile tabak hesabı', 'Estimate your plate with AI'), tt('Kendi yapay zekâ uygulamanızla, ücretsiz', 'With your own AI app, free'))}
    ${watch}
    <ol class="ai-steps">
      <li><b>${tt('Komutu kopyalayın', 'Copy the prompt')}</b><span>${tt('Komutta uygulamadaki standart porsiyonlar ve cevabın biçimi hazır.', 'It contains the app’s standard portions and the answer format.')}</span>
        <button class="btn tonal" data-act="ai-copy">${icon('copy', 'sm')} ${tt('Komutu kopyala', 'Copy prompt')}</button></li>
      <li><b>${tt('Yapay zekâ uygulamanızı açın', 'Open your AI app')}</b><span>${tt('ChatGPT, Gemini, Claude ya da kullandığınız başka bir uygulama. Komutu yapıştırın ve tabağınızın fotoğrafını ekleyip gönderin.', 'ChatGPT, Gemini, Claude or any other. Paste the prompt, attach a photo of your plate and send.')}</span></li>
      <li><b>${tt('Gelen cevabı buraya yapıştırın', 'Paste the answer here')}</b><span>${tt('Cevap { ile başlayan bir koddur. Tamamını kopyalayın.', 'The answer is a code starting with {. Copy all of it.')}</span>
        <textarea class="input ai-paste" id="ai-paste" rows="4" placeholder='{"items":[ ... ]}'></textarea>
        <button class="btn" data-act="ai-read">${icon('check', 'sm')} ${tt('Cevabı oku', 'Read the answer')}</button></li>
    </ol>
    <p class="muted small" style="margin:6px 2px 0">${tt('Fotoğrafınız bu uygulamaya gelmez; yalnızca kendi seçtiğiniz yapay zekâ uygulamasına gider ve o uygulamanın gizlilik kurallarına tabidir. Tahminler yanılabilir, eklemeden önce kontrol edin.', 'Your photo never comes to this app; it goes only to the AI app you choose and follows that app’s privacy rules. Estimates can be wrong, so check them before adding.')}</p>`);
}
function aiResultSheet() {
  const r = aiResult; if (!r) return;
  const on = r.items.filter(i => i.on).map(aiVals);
  const sum = k => on.reduce((a, v) => a + v[k], 0);
  const rows = r.items.map((it, i) => { const v = aiVals(it); return `<div class="ai-row${it.on ? '' : ' off'}">
      <label class="ai-check"><input type="checkbox" data-change="ai-inc" data-i="${i}" ${it.on ? 'checked' : ''}><span></span></label>
      <div class="grow"><div class="f-name">${esc(v.name)}${it.conf ? ` <span class="badge ${it.conf === 'low' ? 'bg-high' : 'bg-empty'}">${esc(confLbl(it.conf))}</span>` : ''}</div>
      <div class="f-sub">${esc(v.portion)}</div><div class="f-macros"><span class="mc">${v.carb} g ${tt('karbonhidrat', 'carbohydrate')}</span><span>${v.p} g protein · ${v.f} g ${tt('yağ', 'fat')}</span></div></div>
      ${it.kind === 'known' ? `<div class="stepper"><button data-act="ai-cnt" data-i="${i}" data-d="-1" ${it.count > 1 ? '' : 'disabled'} aria-label="${tt('Azalt', 'Less')}">${icon('minus', 'sm')}</button><span>${it.count}</span><button data-act="ai-cnt" data-i="${i}" data-d="1" aria-label="${tt('Arttır', 'More')}">${icon('plus', 'sm')}</button></div>` : ''}
    </div>`; }).join('');
  const body = r.items.length ? `${rows}
    <div class="plate-macros" style="margin-top:12px"><div><b>${sum('carb')} g</b><span>${tt('Karbonhidrat', 'Carbohydrate')}</span></div><div><b>${sum('p')} g</b><span>Protein</span></div><div><b>${kcalOf(sum('carb'), sum('p'), sum('f'))}</b><span>kcal</span></div></div>`
    : `<div class="alert info">${icon('info')}<div class="alert-body">${tt('Cevapta besin bulunamadı.', 'No foods were found in the answer.')}</div></div>`;
  openSheet(`${sheetHead(tt('Yapay zekânın tahmini', 'The AI estimate'), tt('Kontrol edin, gerekirse düzeltin', 'Check it and adjust if needed'))}
    ${r.note ? `<p class="muted small" style="margin:0 2px 10px">${esc(r.note)}</p>` : ''}
    ${body}
    <p class="disclaimer" style="margin:12px 4px">${tt('Porsiyon tahminleri yanılabilir; özellikle karbonhidratı kontrol edin.', 'Portion estimates can be wrong; check the carbohydrate especially.')}</p>
    <div class="btn-row"><button class="btn outline" data-act="ai-help">${icon('left', 'sm')} ${tt('Geri', 'Back')}</button>${r.items.length ? `<button class="btn" data-act="ai-add" ${on.length ? '' : 'disabled'}>${icon('plus', 'sm')} ${tt('Tabağa ekle', 'Add to plate')}</button>` : ''}</div>`);
}
function aiAdd() {
  if (!aiResult) return;
  const pl = state.plate; pl.custom = pl.custom || [];
  let n = 0;
  aiResult.items.filter(i => i.on).forEach(it => {
    n++;
    if (it.kind === 'known') pl.items[it.id] = Math.min(20, (pl.items[it.id] || 0) + it.count);
    else pl.custom.push({ id: 'c' + uid(), name: it.name, portion: it.portion, carb: it.carb, p: it.p, f: it.f });
  });
  aiResult = null;
  save(); closeSheet(); render(); toast(tt(`${n} besin tabağa eklendi`, `${n} food${n > 1 ? 's' : ''} added to your plate`));
}

function viewFood() {
  const p = state.plate, meal = MEALS.find(m => m.id === p.meal) || MEALS[0];
  const mealName = meal[L()];
  const nd = nutritionNeeds(), [mMin, mMax] = mealRange(meal, nd);
  const custom = p.custom || [];
  const sum = key => Object.entries(p.items).reduce((a, [id, c]) => a + (FOOD[id] ? FOOD[id][key] * c : 0), 0) + custom.reduce((a, c) => a + (c[key] || 0), 0);
  const total = sum('carb'), tP = sum('p'), tF = sum('f'), tK = kcalOf(total, tP, tF);
  const scaleMax = Math.max(mMax * 1.6, total + 5);
  const st = total === 0 ? 'empty' : total < mMin ? 'low-c' : total > mMax ? 'high' : 'ok';
  const msg = { empty: tt('Tabağınıza besin ekleyin', 'Add foods to your plate'), 'low-c': tt(`Önerilen aralığın altında (${mMin - total} g eksik)`, `Below the range (${mMin - total} g short)`), ok: tt('Önerilen aralıkta 👍', 'Within the suggested range 👍'), high: tt(`Önerilen aralığın ${total - mMax} g üzerinde`, `${total - mMax} g above the suggested range`) }[st];
  const badge = { empty: 'bg-empty', 'low-c': 'bg-empty', ok: 'bg-ok', high: 'bg-high' }[st];
  const selected = FOODS.filter(f => p.items[f.id]);
  const fN = f => f[L()][0], fP = f => f[L()][1];
  const foodRow = f => {
    const c = p.items[f.id] || 0;
    return `<div class="food ${c ? 'has' : ''}"><div class="emoji">${f.e}</div><div class="grow"><div class="f-name">${esc(fN(f))}${f.warn ? ` <span class="badge bg-high">${tt('önerilmez', 'not advised')}</span>` : ''}</div><div class="f-sub">${esc(fP(f))}</div><div class="f-macros"><span class="mc">${f.carb} g ${tt('karbonhidrat', 'carbohydrate')}</span><span>${f.p} g protein · ${f.f} g ${tt('yağ', 'fat')} · ${kcalOf(f.carb, f.p, f.f)} kcal</span></div></div>
    <div class="stepper"><button data-act="food" data-v="${f.id}" data-d="-1" ${c ? '' : 'disabled'} aria-label="${tt('Azalt', 'Less')}">${icon('minus', 'sm')}</button><span>${c}</span><button data-act="food" data-v="${f.id}" data-d="1" aria-label="${tt('Arttır', 'More')}">${icon('plus', 'sm')}</button></div></div>`;
  };
  return {
    title: tt('Beslenme', 'Food'),
    actions: total ? `<button class="icon-btn" data-act="plate-clear" aria-label="${tt('Tabağı temizle', 'Clear plate')}">${icon('trash')}</button>` : '',
    html: `
    <div class="card">
      ${seg('meal', MEALS.map(m => [m.id, m[L()]]), meal.id)}
      <button class="btn tonal block ai-btn" data-act="ai-help">${icon('sparkle', 'sm')} ${tt('Tabağı yapay zekâ ile hesapla', 'Estimate your plate with AI')}</button>
      <div class="row between" style="margin-top:16px;align-items:flex-end">
        <div><div class="muted small">${tt('Tabaktaki karbonhidrat', 'Carbohydrate on your plate')}</div><div class="total-big">${total}<span class="unit"> g</span></div></div>
        <div style="text-align:right"><div class="muted small">${nd ? tt(`${mealName} için size özel aralık`, `Your range for ${mealName.toLowerCase()}`) : tt(`${mealName} için örnek aralık`, `Example range for ${mealName.toLowerCase()}`)}</div><div style="font-size:20px;font-weight:700">${mMin}–${mMax} g</div></div>
      </div>
      <div class="gauge"><div class="zone" style="left:${mMin / scaleMax * 100}%;width:${(mMax - mMin) / scaleMax * 100}%"></div><div class="fill" style="width:calc(${Math.min(100, total / scaleMax * 100)}% - 6px);${st === 'high' ? 'background:var(--high)' : ''}"></div></div>
      <div class="gauge-scale"><span>0</span><span>${Math.round(scaleMax)} g</span></div>
      <div style="margin-top:10px"><span class="badge ${badge}" style="font-size:13px;padding:5px 10px">${msg}</span></div>
      <div class="plate-macros"><div><b>${tP} g</b><span>${tt('Protein', 'Protein')}</span></div><div><b>${tF} g</b><span>${tt('Yağ', 'Fat')}</span></div><div><b>${tK}</b><span>kcal</span></div></div>
      ${selected.length ? `<div class="muted small" style="margin-top:10px">${selected.map(f => `${p.items[f.id]}× ${esc(fN(f))}`).join(' · ')}</div>` : ''}
      ${custom.length ? `<div class="custom-list"><div class="muted small" style="margin:12px 0 4px">${tt('Fotoğraftan eklenenler', 'Added from photo')}</div>${custom.map(c => `<div class="custom-row"><div class="grow"><b>${esc(c.name)}</b><span>${esc(c.portion)} · ${c.carb} g ${tt('karbonhidrat', 'carbohydrate')} · ${c.p} g protein · ${c.f} g ${tt('yağ', 'fat')}</span></div><button class="icon-btn" data-act="custom-del" data-v="${esc(c.id)}" aria-label="${tt('Kaldır', 'Remove')}">${icon('close', 'sm')}</button></div>`).join('')}</div>` : ''}
      ${total ? `<button class="btn block" style="margin-top:14px" data-act="meal-save">${icon('check', 'sm')} ${tt(`${mealName} olarak kaydet`, `Save as ${mealName.toLowerCase()}`)}</button><div class="muted small" style="margin-top:6px;text-align:center">${sharing('share_food') ? tt('Kaydedilen öğünler hekiminizle paylaşılır', 'Saved meals are shared with your doctor') : tt('Günlük öğün listenize eklenir', 'Adds it to today’s meal list')}</div>` : ''}
    </div>
    ${todayMealsCard()}
    ${needsCard(nd)}
    <div class="card plate-card">
      <img class="plate-photo ph-img" src="img/tabak-genis.webp" alt="${tt('Yumurta, salata, domates ve avokadolu dengeli bir tabak', 'A balanced plate with eggs, salad, tomatoes and avocado')}">
      <div class="card-title">${tt('Tabak modeli', 'Plate model')}</div>
      ${ILL.plate()}
      <div class="muted small">${tt('Meyve suyu yerine bütün meyve tercih edin. Peynir ve yoğurt da protein tarafına sayılır.', 'Choose whole fruit instead of juice. Cheese and yogurt also count as protein.')}</div>
    </div>
    <div class="section-title">${tt('Besinler', 'Foods')}</div>
    <div class="list">${FOODS.map(foodRow).join('')}</div>
    <p class="disclaimer">${tt('Besin değerleri porsiyon başına yaklaşıktır (USDA ve TÜRKOMP ortalamaları). Diyetisyeninizin size özel planı esastır.', 'Nutrition values are approximate per portion (USDA and TÜRKOMP averages). Your dietitian’s personal plan always comes first.')}</p>`,
  };
}

/* ---------------- Hekim raporu ---------------- */
function reportData() {
  const end = today(), s7 = stats(end, 7), s14 = stats(end, 14);
  const rows = [];
  for (let i = 0; i < 14; i++) { const d = addDays(end, -i); rows.push({ d, r: state.readings[dkey(d)] || {} }); }
  return { end, s7, s14, rows, alerts: alertsFor(s7) };
}
function summaryText() {
  const { end, s7, s14, rows, alerts } = reportData(), P = state.profile, ga = gestation();
  const ppT = state.settings.ppMode === '2h' ? T().pp2 : T().pp1;
  const L_ = [];
  L_.push(tt(`${brand().toLocaleUpperCase('tr-TR')} — HEKİM ÖZETİ`, `${brand().toUpperCase()} — SUMMARY FOR YOUR DOCTOR`));
  L_.push(`${tt('Hasta', 'Patient')}: ${P.name || '-'}${ga ? ` | ${tt('Gebelik haftası', 'Gestational age')}: ${ga.w}+${ga.d}` : ''}${P.birthDate ? ` | ${tt('Doğum', 'Delivery')}: ${fmtFull(pkey(P.birthDate))}` : ''}`);
  const nd = nutritionNeeds();
  if (nd) L_.push(`${tt('Gebelik öncesi BKİ', 'Pre-pregnancy BMI')}: ${fmt1(nd.bmi)} (${catLabel(nd.cat)}) | ${tt('Günlük hedef', 'Daily target')}: ${nd.kcal} kcal, ${tt('karbonhidrat', 'carbohydrate')} ${nd.carb} g, protein ${nd.prot} g`);
  L_.push(`${tt('Dönem', 'Period')}: ${fmtFull(addDays(end, -13))} – ${fmtFull(end)} (${tt('14 gün', '14 days')})`);
  L_.push(`${tt('Hedefler', 'Targets')}: ${tt('Açlık', 'Fasting')} <${G(T().fasting)}, ${tt('Tokluk', 'After meals')} ${modeLabel(state.settings.ppMode)} <${G(ppT)}, ${tt('Hipoglisemi', 'Hypoglycaemia')} <${G(T().hypo)} ${UL()}`);
  L_.push('');
  L_.push(`${tt('SON 7 GÜN', 'LAST 7 DAYS')}: ${tt('Hedefte kalma', 'In target')} ${s7.total ? pct(s7.inPct) : '-'} | ${tt('Ölçüm', 'Readings')} ${s7.total}/${s7.expected}`);
  L_.push(`${tt('Açlık', 'Fasting')}: ${tt('ort.', 'mean')} ${s7.fAvg == null ? '-' : G(s7.fAvg)}, ${tt('hedef üstü', 'above target')} ${s7.fHigh}/${s7.fCount}`);
  L_.push(`${tt('Tokluk', 'After meals')}: ${tt('ort.', 'mean')} ${s7.ppAvg == null ? '-' : G(s7.ppAvg)}, ${tt('hedef üstü', 'above target')} ${s7.ppHigh}/${s7.ppCount}`);
  L_.push(`${tt('Düşük', 'Low')} (<${G(T().hypo)}): ${s7.lows}`);
  L_.push(`${tt('14 GÜN', '14 DAYS')}: ${tt('Hedefte kalma', 'In target')} ${s14.total ? pct(s14.inPct) : '-'} | ${tt('Ölçüm', 'Readings')} ${s14.total}/${s14.expected}`);
  L_.push('');
  L_.push(tt('UYARILAR:', 'ALERTS:'));
  alerts.forEach(a => L_.push(`- ${a.title}`));
  L_.push('');
  L_.push(tt(`GÜNLÜK DEĞERLER (${UL()}, * = hedef dışı):`, `DAILY VALUES (${UL()}, * = out of target):`));
  L_.push(`${tt('Tarih', 'Date ')}  | ${SLOTS.map(s => sAbbr(s).padEnd(4)).join('| ')}`);
  const w = isMmol() ? 4 : 3;
  rows.forEach(({ d, r }) => {
    const c = id => { const x = r[id]; if (!x) return ' -'.padEnd(w + 1); const st = statusOf(id, x); return G(x.v).padStart(w) + (st === 'ok' ? ' ' : '*'); };
    L_.push(`${fmtShort(d)}  |${SLOTS.map(s => c(s.id)).join('|')}`);
  });
  L_.push('');
  L_.push(tt('Not: Bu özet hastanın kendi girdiği ölçümlerden otomatik oluşturulmuştur.', 'Note: This summary is generated automatically from readings entered by the patient.'));
  return L_.join('\n');
}
function viewReport() {
  const { s7, rows, alerts } = reportData(), P = state.profile, ga = gestation();
  const cell = (id, r) => { const x = r[id], st = statusOf(id, x); return `<span class="cell bg-${st}">${x ? G(x.v) : '—'}</span>`; };
  return {
    title: tt('Hekim Raporu', 'Doctor Report'),
    actions: `<button class="icon-btn" data-act="rep-share" aria-label="${tt('Paylaş', 'Share')}">${icon('share')}</button>`,
    html: `
    <div class="card">
      <div class="row"><div class="rep-art">${ILL.report()}</div>
      <div class="grow"><div class="card-title">${esc(P.name || tt('Adınızı ekleyin', 'Add your name'))}</div><div class="muted small">${ga ? `${tt(`${ga.w}+${ga.d}. gebelik haftası`, `Week ${ga.w}+${ga.d} of pregnancy`)} · ` : ''}${tt('Son 14 gün', 'Last 14 days')}${P.doctor ? ' · ' + esc(P.doctor) : ''}</div></div></div>
      <div class="stat-grid" style="margin:14px 0 0">
        <div class="stat flat" style="background:var(--surface-2);box-shadow:none"><div class="k">${tt('Hedefte (7 gün)', 'In target (7 days)')}</div><div class="v">${s7.total ? pct(s7.inPct) : '—'}</div></div>
        <div class="stat flat" style="background:var(--surface-2);box-shadow:none"><div class="k">${tt('Ölçüm (7 gün)', 'Readings (7 days)')}</div><div class="v">${s7.total}<small>/${s7.expected}</small></div></div>
      </div>
    </div>
    <div class="section-title">${tt('Otomatik uyarılar · son 7 gün', 'Automatic alerts · last 7 days')}</div>
    ${alerts.map(a => `<div class="alert ${a.level}">${icon(a.icon)}<div class="alert-body"><b>${esc(a.title)}</b>${esc(a.text)}</div></div>`).join('')}
    <div class="btn-row" style="margin:16px 0 4px"><button class="btn tonal" data-act="rep-copy">${icon('copy', 'sm')} ${tt('Özeti kopyala', 'Copy summary')}</button><button class="btn" data-act="rep-share">${icon('share', 'sm')} ${tt('Paylaş', 'Share')}</button></div>
    <div class="card chart">
      <div class="card-title" style="margin-bottom:8px">${tt('Seyir · 14 gün', 'Trend · 14 days')}</div>
      ${trendChart(14)}
      <div class="legend"><span><i style="background:var(--fast-line)"></i>${sLabel('fasting')}</span><span><i style="background:var(--pp-line)"></i>${tt('Tokluk (günlük ort.)', 'After meals (daily mean)')}</span></div>
    </div>
    <div class="section-title">${tt('14 günlük tablo', '14-day table')} (${UL()})</div>
    <div class="card" style="padding:10px 12px"><div class="table-wrap"><table class="rep">
      <thead><tr><th>${tt('Tarih', 'Date')}</th>${SLOTS.map(s => `<th>${esc(EN() ? ['Fasting', 'Breakfast', 'Lunch', 'Dinner'][SLOTS.indexOf(s)] : s.tr[0].replace(' sonrası', ''))}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(({ d, r }) => `<tr><td><b>${fmtShort(d)}</b> <span class="muted small">${esc(fmt(d, { weekday: 'short' }))}</span></td>${SLOTS.map(s => `<td>${cell(s.id, r)}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div></div>
    <div class="section-title">${tt('Özet metni önizleme', 'Summary text preview')}</div>
    <div class="card"><pre class="summary">${esc(summaryText())}</pre></div>
    <p class="disclaimer">${tt('Uyarı eşikleri örnektir ve hekim onayıyla güncellenmelidir.', 'Alert thresholds are examples and should be confirmed by your doctor.')}</p>`,
  };
}

/* ---------------- Doğum sonrası ---------------- */
function postpartumInfo() {
  const b = pkey(state.profile.birthDate), t = today(), d = daysBetween(t, b);
  const start = addDays(b, 28), end = addDays(b, 84), pp = state.postpartum;
  if (pp.ogttDate) {
    const od = pkey(pp.ogttDate);
    if (pp.ogttResult === 'normal') return { phase: 'done', title: tt('OGTT normal ✔', 'OGTT normal ✔'), text: tt(`Sonraki tarama: ${fmtFull(new Date(od.getFullYear() + 1, od.getMonth(), od.getDate()))} – ${fmtFull(new Date(od.getFullYear() + 3, od.getMonth(), od.getDate()))} arasında (1–3 yılda bir, ömür boyu).`, `Next screening: between ${fmtFull(new Date(od.getFullYear() + 1, od.getMonth(), od.getDate()))} and ${fmtFull(new Date(od.getFullYear() + 3, od.getMonth(), od.getDate()))} (every 1–3 years, for life).`), start, end, d };
    if (pp.ogttResult === 'abnormal') return { phase: 'done', title: tt('OGTT sonucu normal dışı', 'OGTT result abnormal'), text: tt('Hekiminizle takip ve tedavi planı oluşturun.', 'Make a follow-up and treatment plan with your doctor.'), start, end, d };
    return { phase: 'done', title: tt('OGTT yapıldı', 'OGTT done'), text: tt('Sonucunu hekiminizle değerlendirin ve buraya kaydedin.', 'Review the result with your doctor and record it here.'), start, end, d };
  }
  if (d < 28) return { phase: 'before', title: tt(`OGTT için ${28 - d} gün var`, `${28 - d} days until your OGTT window`), text: tt(`Doğum sonrası 75 g OGTT: ${fmtFull(start)} – ${fmtFull(end)} arası.`, `Postpartum 75 g OGTT: between ${fmtFull(start)} and ${fmtFull(end)}.`), start, end, d };
  if (d <= 84) return { phase: 'now', title: tt('Şimdi OGTT zamanı', 'Time for your OGTT'), text: tt(`75 g OGTT için son tarih ${fmtFull(end)}. Hekiminizden randevu alın.`, `Last day for the 75 g OGTT: ${fmtFull(end)}. Book an appointment.`), start, end, d };
  return { phase: 'late', title: tt('OGTT dönemi geçti', 'OGTT window has passed'), text: tt('Henüz yapmadıysanız en kısa sürede hekiminize danışın.', 'If you have not had it yet, talk to your doctor soon.'), start, end, d };
}
function postpartumCard() {
  if (!state.profile.birthDate) {
    return `<div class="card"><div class="row"><div class="pp-art">${ILL.baby()}</div><div class="grow"><div class="card-title">${tt('Doğum sonrası takip', 'After the birth')}</div><div class="muted small">${tt('Doğumdan sonra 4–12. haftada 75 g OGTT yapılmalıdır. Doğum tarihinizi girdiğinizde size hatırlatırız.', 'A 75 g OGTT is needed 4–12 weeks after the birth. Enter your delivery date and we will remind you.')}</div></div></div>
    <button class="btn tonal block" style="margin-top:14px" data-act="birth">${icon('calendar', 'sm')} ${tt('Doğum tarihini gir', 'Enter delivery date')}</button></div>`;
  }
  const p = postpartumInfo(), b = pkey(state.profile.birthDate), pp = state.postpartum;
  const cls = (cond, now) => cond ? 'done' : now ? 'now' : '';
  return `<div class="card">
    <div class="row between"><div class="card-title">${tt('Doğum sonrası takip', 'After the birth')}</div><button class="btn text" data-act="birth">${tt('Düzenle', 'Edit')}</button></div>
    <div class="alert ${p.phase === 'now' || p.phase === 'late' ? 'high' : p.phase === 'done' ? 'ok' : 'info'}" style="margin:6px 0 10px">${icon(p.phase === 'done' ? 'check' : 'calendar')}<div class="alert-body"><b>${esc(p.title)}</b>${esc(p.text)}</div></div>
    <div class="timeline">
      <div class="tl done"><b>${tt('Doğum', 'Birth')}</b><span>${fmtFull(b)} · ${tt(`${p.d} gün önce`, `${p.d} days ago`)}</span></div>
      <div class="tl ${cls(p.d >= 28 || pp.ogttDate, p.phase === 'before')}"><b>${tt('4. hafta — OGTT penceresi açılır', 'Week 4 — OGTT window opens')}</b><span>${fmtFull(p.start)}</span></div>
      <div class="tl ${cls(!!pp.ogttDate, p.phase === 'now' || p.phase === 'late')}"><b>75 g OGTT ${pp.ogttDate ? '✔ ' + fmtFull(pkey(pp.ogttDate)) : ''}</b><span>${pp.ogttDate ? (pp.ogttResult === 'normal' ? tt('Normal', 'Normal') : pp.ogttResult === 'abnormal' ? tt('Normal dışı', 'Abnormal') : tt('Sonuç girilmedi', 'No result entered')) : tt(`Son tarih ${fmtFull(p.end)} (12. hafta)`, `Last day ${fmtFull(p.end)} (week 12)`)}</span></div>
      <div class="tl ${pp.ogttResult === 'normal' ? 'now' : ''}"><b>${tt('Düzenli tarama', 'Regular screening')}</b><span>${tt('OGTT normalse 1–3 yılda bir, ömür boyu', 'If the OGTT is normal: every 1–3 years, for life')}</span></div>
    </div>
    <button class="btn ${pp.ogttDate ? 'outline' : ''} block" data-act="ogtt">${icon(pp.ogttDate ? 'edit' : 'check', 'sm')} ${pp.ogttDate ? tt('OGTT kaydını düzenle', 'Edit OGTT record') : tt('OGTT yaptırdım', 'I had my OGTT')}</button>
  </div>`;
}

/* ---------------- Profil / Ayarlar ---------------- */
function viewProfile() {
  const P = state.profile, ga = gestation(), t = T();
  const rem = state.reminders.slice().sort((a, b) => a.time.localeCompare(b.time));
  return {
    title: tt('Profil', 'Profile'),
    html: `
    <div class="card"><div class="row">
      <div style="width:56px;height:56px;border-radius:50%;background:var(--primary);color:var(--on-primary);display:grid;place-items:center;font-size:22px;font-weight:700;flex:none">${esc((P.name || '?').trim().charAt(0).toLocaleUpperCase(LOCALE()) || '?')}</div>
      <div class="grow"><div class="card-title">${esc(P.name || tt('İsimsiz', 'No name'))}</div><div class="muted small">${P.dueDate ? `${tt('Tahmini doğum', 'Due date')}: ${fmtFull(pkey(P.dueDate))}` : tt('Tahmini doğum tarihi girilmedi', 'No due date yet')}${ga ? ` · ${gaText(ga)}` : ''}</div>${P.doctor ? `<div class="muted small">${tt('Hekim', 'Doctor')}: ${esc(P.doctor)}</div>` : ''}${(() => { const n = nutritionNeeds(); return n ? `<div class="muted small">${tt(`Boy ${n.h} cm · Gebelik öncesi ${fmt1(n.pw)} kg · BKİ ${fmt1(n.bmi)}`, `Height ${n.h} cm · Pre-pregnancy ${fmt1(n.pw)} kg · BMI ${fmt1(n.bmi)}`)}</div>` : ''; })()}</div>
      <button class="icon-btn" data-act="profile-edit" aria-label="${tt('Profili düzenle', 'Edit profile')}">${icon('edit')}</button>
    </div></div>

    ${postpartumCard()}

    ${careProfileSection()}

    <div class="section-title">${tt('Dil ve birim', 'Language and units')}</div>
    <div class="card">
      <div class="field" style="margin-bottom:12px"><span>${tt('Dil / Language', 'Language / Dil')}</span>${seg('lang', [['tr', 'Türkçe'], ['en', 'English']], L())}</div>
      <div class="field" style="margin:0"><span>${tt('Kan şekeri birimi', 'Blood sugar unit')}</span>${seg('unit', [['mgdl', 'mg/dL'], ['mmol', 'mmol/L']], state.settings.unit)}</div>
      <div class="muted small" style="margin-top:8px">${tt('Cihazınızın ekranında hangi birim yazıyorsa onu seçin. Türkiye ve ABD’de genellikle mg/dL kullanılır.', 'Pick the unit shown on your meter. The UK, most of Europe, Canada and Australia use mmol/L; the US uses mg/dL.')}</div>
    </div>

    <div class="section-title">${tt('Anlatımlar', 'Guides')}</div>
    <div class="list">
      <button class="li" data-act="guide-open"><div class="li-icon">${icon('play', 'sm fill')}</div><div class="li-text"><div class="li-title">${tt('Kan şekeri nasıl ölçülür?', 'How to check your blood sugar')}</div><div class="li-sub">${tt('Animasyon · 8 adım · yaklaşık 1 dakika', 'Animation · 8 steps · about 1 minute')}</div></div><div class="li-end">${icon('right', 'sm')}</div></button>
      <button class="li" data-act="guide-open" data-m="text"><div class="li-icon">${icon('report', 'sm')}</div><div class="li-text"><div class="li-title">${tt('Ölçüm: yazılı anlatım', 'Checking: written guide')}</div><div class="li-sub">${tt('Adımlar ve sık yapılan hatalar', 'Steps and common mistakes')}</div></div><div class="li-end">${icon('right', 'sm')}</div></button>
      <button class="li" data-act="guide-open" data-k="ai"><div class="li-icon">${icon('sparkle', 'sm')}</div><div class="li-text"><div class="li-title">${tt('Yapay zekâ ile tabak hesabı', 'Plate estimate with AI')}</div><div class="li-sub">${tt('6 adım · yaklaşık 40 saniye', '6 steps · about 40 seconds')}</div></div><div class="li-end">${icon('right', 'sm')}</div></button>
    </div>

    <div class="section-title">${tt('Hatırlatıcılar', 'Reminders')}</div>
    <div class="list">
      ${rem.map(r => `<div class="li"><button class="li-text" style="text-align:left" data-act="rem-edit" data-v="${r.id}"><div class="li-title">${esc(r.time)} · ${esc(remLabel(r))}</div><div class="li-sub">${tt('Her gün · düzenlemek için dokunun', 'Every day · tap to edit')}</div></button>${sw('rem-toggle', r.on, `data-id="${r.id}"`)}</div>`).join('')}
      <button class="li" data-act="rem-edit" data-v=""><div class="li-icon">${icon('plus', 'sm')}</div><div class="li-text"><div class="li-title" style="color:var(--primary)">${tt('Hatırlatıcı ekle', 'Add reminder')}</div></div></button>
    </div>

    <div class="section-title">${tt('Ölçüm hedefleri', 'Targets')}</div>
    <div class="list">
      <div class="li"><div class="li-icon">${icon('sunrise', 'sm')}</div><div class="li-text"><div class="li-title">${sLabel('fasting')}</div></div><div class="li-end">&lt; ${GU(t.fasting)}</div></div>
      <div class="li"><div class="li-icon">${icon('clock', 'sm')}</div><div class="li-text"><div class="li-title">${tt('Tokluk 1. saat', '1 h after meals')}</div></div><div class="li-end">&lt; ${GU(t.pp1)}</div></div>
      <div class="li"><div class="li-icon">${icon('clock', 'sm')}</div><div class="li-text"><div class="li-title">${tt('Tokluk 2. saat', '2 h after meals')}</div></div><div class="li-end">&lt; ${GU(t.pp2)}</div></div>
      <div class="li"><div class="li-icon danger">${icon('alert', 'sm')}</div><div class="li-text"><div class="li-title">${tt('Düşük uyarısı', 'Low alert')}</div></div><div class="li-end">&lt; ${GU(t.hypo)}</div></div>
      <button class="li" data-act="targets"><div class="li-text"><div class="li-title" style="color:var(--primary)">${tt('Hekimimin önerdiği hedefleri gir', 'Enter targets from my doctor')}</div><div class="li-sub">${tt('Varsayılan: ADA/ACOG hedefleri', 'Default: ADA/ACOG targets')}</div></div><div class="li-end">${icon('right', 'sm')}</div></button>
    </div>

    <div class="section-title">${tt('Verilerim', 'My data')}</div>
    <div class="list">
      <button class="li" data-act="export"><div class="li-icon">${icon('download', 'sm')}</div><div class="li-text"><div class="li-title">${tt('Verileri dışa aktar', 'Export data')}</div><div class="li-sub">${tt('Yedek almak için tüm kayıtları paylaşın', 'Share all records as a backup')}</div></div></button>
      <button class="li" data-act="demo"><div class="li-icon">${icon('sparkle', 'sm')}</div><div class="li-text"><div class="li-title">${tt('Örnek verilerle dene', 'Try with sample data')}</div><div class="li-sub">${tt('Son 14 gün için deneme ölçümleri ekler', 'Adds sample readings for the last 14 days')}</div></div></button>
      <button class="li" data-act="wipe"><div class="li-icon danger">${icon('trash', 'sm')}</div><div class="li-text"><div class="li-title" style="color:var(--low)">${tt('Tüm verileri sil', 'Delete all data')}</div><div class="li-sub">${tt('Bu işlem geri alınamaz', 'This cannot be undone')}</div></div></button>
    </div>

    <div class="section-title">${tt('Yasal ve hakkında', 'Legal and about')}</div>
    <div class="list">
      ${canInstall() ? `<button class="li" data-act="install"><div class="li-icon">${icon(IOS ? 'share' : 'download', 'sm')}</div><div class="li-text"><div class="li-title">${tt('Telefona kur', 'Install on a phone')}</div><div class="li-sub">${tt('Android uygulaması · iPhone ana ekran kısayolu', 'Android app · iPhone Home Screen shortcut')}</div></div><div class="li-end">${icon('right', 'sm')}</div></button>` : ''}
      <button class="li" data-act="legal" data-v="kvkk"><div class="li-icon">${icon('shield', 'sm')}</div><div class="li-text"><div class="li-title">${tt('KVKK aydınlatma metni', 'Privacy notice')}</div></div><div class="li-end">${icon('right', 'sm')}</div></button>
      <button class="li" data-act="legal" data-v="consent"><div class="li-icon">${icon('check', 'sm')}</div><div class="li-text"><div class="li-title">${tt('Açık rıza', 'Consent')}</div><div class="li-sub">${state.consent ? tt('Onay tarihi: ', 'Given on: ') + esc(state.consent.date) : ''}</div></div><div class="li-end">${icon('right', 'sm')}</div></button>
      <button class="li" data-act="to-doctor"><div class="li-icon">${icon('stethoscope', 'sm')}</div><div class="li-text"><div class="li-title">${tt('Hekim misiniz?', 'Are you a clinician?')}</div><div class="li-sub">${tt('Hekim girişine geç', 'Switch to clinician sign-in')}</div></div><div class="li-end">${icon('right', 'sm')}</div></button>
      <button class="li" data-act="legal" data-v="about"><div class="li-icon">${icon('info', 'sm')}</div><div class="li-text"><div class="li-title">${tt('Uygulama hakkında', 'About the app')}</div><div class="li-sub">${tt('Sürüm', 'Version')} ${APP_VERSION} · ${Native.available ? (IOS ? 'iOS' : 'Android') : STANDALONE ? tt('Ana ekran', 'Home screen') : 'Web'}</div></div><div class="li-end">${icon('right', 'sm')}</div></button>
    </div>
    <p class="disclaimer">${syncOn() ? tt('Kayıtlarınız cihazlarınız arasında eşitlenmek üzere sunucuda da saklanır; hekiminiz yalnızca izin verdiklerinizi görür.', 'Your records are also kept on the server to sync your devices; your doctor sees only what you allow.') : care.session && activeLinks().length ? tt('Verileriniz bu telefonda saklanır; yalnızca izin verdiğiniz veriler seçtiğiniz hekimle paylaşılır.', 'Your data is stored on this phone; only what you allow is shared with the doctor you chose.') : tt('Verileriniz yalnızca bu telefonda saklanır; herhangi bir sunucuya gönderilmez.', 'Your data stays on this phone and is never sent to a server.')}${CL.mode === 'demo' && care.session ? tt(' (Deneme modu: sunucu bağlı değil.)', ' (Demo mode: no server connected.)') : ''}</p>`,
  };
}

const LEGAL = {
  kvkk: () => [tt('KVKK Aydınlatma Metni', 'Privacy Notice'), tt(`
    <h4>Veri sorumlusu</h4><p>[Veri sorumlusunun adı / kurum adı ve iletişim bilgileri buraya yazılacaktır.]</p>
    <h4>İşlenen veriler</h4><p>Ad-soyad, tahmini doğum tarihi, doğum tarihi, kan şekeri ölçüm değerleri ve notlarınız (özel nitelikli kişisel veri — sağlık verisi).</p>
    <h4>İşleme amacı</h4><p>Gebelik diyabeti sürecinde kan şekeri değerlerinizi takip etmeniz, hatırlatıcı almanız ve hekiminizle paylaşabileceğiniz özet oluşturmanız.</p>
    <h4>Saklama ve aktarım</h4><p>Verileriniz cihazınızda saklanır. Profil → Hekimim bölümünden bir hekimi seçip paylaşımı açarsanız, yalnızca izin verdiğiniz veriler (şeker ölçümleri, öğünler, mesajlar ve ad, tahmini doğum tarihi, boy-kilo, hedefler) şifreli bağlantıyla uygulamanın sunucusuna aktarılır ve yalnızca seçtiğiniz hekim tarafından görülebilir. “Cihazlarımı eşitle” seçeneğini açarsanız ölçüm, öğün ve profil bilgileriniz, aynı hesapla girdiğiniz cihazlarda görünmesi için sunucuda saklanır. Eşik dışı bir ölçümde hekiminize otomatik uyarı oluşturulur. Sunucu Supabase altyapısında, Londra'da (Birleşik Krallık) bulunur; yurt dışına aktarım KVKK m.9 kapsamında açık rızanıza dayanır. Paylaşımı ve her izni istediğiniz an kapatabilir, hesabınızı ve sunucudaki tüm verilerinizi uygulamadan silebilirsiniz. Paylaş/kopyala özelliğini kullandığınızda veriyi kime göndereceğinize siz karar verirsiniz.</p>
    <h4>Hukuki sebep</h4><p>6698 sayılı KVKK m.6 uyarınca açık rızanız.</p>
    <h4>Haklarınız</h4><p>KVKK m.11 kapsamında verilerinize erişme, düzeltme, silme ve itiraz haklarına sahipsiniz. Uygulamadaki "Tüm verileri sil" ile verilerinizi dilediğiniz an silebilirsiniz.</p>`, `
    <h4>Data controller</h4><p>[Name and contact details of the data controller will be added here.]</p>
    <h4>What we process</h4><p>Your name, due date, delivery date, blood sugar readings and notes. These are health data, a special category of personal data.</p>
    <h4>Why</h4><p>To let you track your blood sugar during gestational diabetes, receive reminders and create a summary you can share with your doctor.</p>
    <h4>Storage and transfer</h4><p>Your data is stored on your device. If you choose a doctor under Profile → My doctor and turn on sharing, only the data you allow (readings, meals, messages, and your name, due date, height/weight and targets) is sent over an encrypted connection to the app’s server, where only the doctor you chose can see it. If you turn on “Sync my devices”, your readings, meals and profile are stored on the server so they appear on every device signed in to your account. An out-of-range reading creates an automatic alert for your doctor. The server is hosted on Supabase in London (United Kingdom); this transfer outside Türkiye relies on your explicit consent. You can switch sharing and each permission off at any time and delete your account and all server data from within the app. When you use share or copy, you decide who receives the data.</p>
    <h4>Legal basis</h4><p>Your explicit consent, under Turkish Personal Data Protection Law No. 6698 (KVKK) Art. 6 and, where it applies, Art. 9(2)(a) of the EU GDPR.</p>
    <h4>Your rights</h4><p>You can access, correct, delete and object to the processing of your data. "Delete all data" in the app erases everything at any time.</p>`)],
  consent: () => [tt('Açık Rıza Metni', 'Consent'), tt(`<p>Aydınlatma metnini okudum. Kan şekeri ölçümlerim ve gebelik bilgilerim gibi sağlık verilerimin, cihazımda saklanmak ve gebelik diyabeti takibimin yapılması amacıyla işlenmesine özgür irademle açık rıza veriyorum. Hekimimle paylaşım için ayrıca, paylaşımı açtığım anda ayrı bir onay vereceğimi biliyorum.</p><p>Rızamı dilediğim zaman "Tüm verileri sil" seçeneğiyle geri alabileceğimi biliyorum.</p>`,
    `<p>I have read the privacy notice. I freely give my explicit consent for my health data, such as my blood sugar readings and pregnancy details, to be stored on my device and processed for tracking my gestational diabetes. I know that sharing with a doctor needs a separate consent that I give when I turn sharing on.</p><p>I know I can withdraw my consent at any time with "Delete all data".</p>`)],
  about: () => [tt('Uygulama hakkında', 'About the app'), tt(`<p><b>${BRAND.tr}</b> gebelik diyabeti (gestasyonel diabetes mellitus) olan gebelerin kan şekeri takibini kolaylaştırmak için geliştirilmiştir.</p>
    <h4>Önemli</h4><p>Uygulama tanı koymaz, tedavi veya ilaç/insülin dozu önermez. Gösterilen hedefler ADA/ACOG önerileridir; uyarı eşikleri örnektir ve hekiminizin önerisi her zaman önceliklidir.</p>
    <h4>Acil durum</h4><p>Bilinç bulanıklığı, bayılma, şiddetli baş ağrısı, görme bozukluğu ya da bebek hareketlerinde azalma varsa 112'yi arayın.</p>
    <h4>Fotoğraflar</h4><p class="muted small">Unsplash Lisansı ile: Suhyeon Choi (gebe), Jane Korsak (ölçüm cihazı), Brooke Lark (tabak). Ölçüm cihazı ekranı marka ve birim içermesin diye bulanıklaştırılmıştır.</p>`,
    `<p><b>${BRAND.en}</b> helps people with gestational diabetes keep track of their blood sugar during pregnancy.</p>
    <h4>Important</h4><p>The app does not diagnose and never recommends treatment or medication/insulin doses. The default targets follow ADA/ACOG guidance; alert thresholds are examples, and your doctor’s advice always comes first.</p>
    <h4>Emergency</h4><p>If you feel confused or faint, or have a severe headache, blurred vision or fewer baby movements, call ${emergencyNo()}.</p>
    <h4>Photos</h4><p class="muted small">Under the Unsplash License: Suhyeon Choi (pregnancy), Jane Korsak (glucose meter), Brooke Lark (plate). The meter display is blurred so it shows no brand or unit.</p>`) + `<p class="muted small">${tt('Sürüm', 'Version')} ${APP_VERSION}</p>`],
};

/* ---------------- Telefona kurma ekranı ve kartları ---------------- */
function webReminderNote() {
  return IOS ? tt('iPhone kısayolunda hatırlatma bildirimi gelmez. Ölçüm saatlerinizi iPhone’un Saat uygulamasına alarm olarak ekleyin.', 'The iPhone shortcut cannot send reminders. Add your check times as alarms in the iPhone Clock app.')
    : tt('Sitede hatırlatma bildirimi gelmez. Bildirimler Android uygulamasında çalışır.', 'The website cannot send reminders. Notifications work in the Android app.');
}
function viewInstall() {
  const steps = list => `<ol class="ins-steps">${list.map(([ic, h, t]) => `<li><div class="li-icon">${icon(ic)}</div><div><b>${h}</b><span>${t}</span></div></li>`).join('')}</ol>`;
  const ios = `<div class="card"><div class="card-title">${tt('iPhone ve iPad', 'iPhone and iPad')}</div>${steps([
    ['share', tt('Paylaş simgesine dokunun', 'Tap the Share icon'), tt('Safari’de ekranın altındadır. Görünmüyorsa önce ••• simgesine dokunun.', 'It is at the bottom of Safari. If you cannot see it, tap ••• first.')],
    ['plus', tt('“Ana Ekrana Ekle”yi seçin', 'Choose “Add to Home Screen”'), tt('Listede yoksa aşağı kaydırın. “Web Uygulaması Olarak Aç” seçeneği çıkarsa açık kalsın.', 'Scroll down if you do not see it. If “Open as Web App” appears, leave it on.')],
    ['check', tt('“Ekle”ye dokunun', 'Tap “Add”'), tt('Bundan sonra uygulamayı ana ekrandaki simgeden açın ve kayda orada başlayın.', 'From now on, open the app from its Home Screen icon and start logging there.')],
  ])}<div class="alert info" style="margin:12px 0 0">${icon('info')}<div class="alert-body">${tt('Instagram, WhatsApp gibi bir uygulamanın içinden açtıysanız önce sayfayı Safari’de açın.', 'If you opened this inside an app such as Instagram or WhatsApp, open the page in Safari first.')}</div></div></div>`;
  const and = `<div class="card"><div class="card-title">${tt('Android telefon', 'Android phone')}</div>${steps([
    ['download', tt('Uygulamayı indirin', 'Download the app'), tt('Tarayıcı uyarı gösterirse indirmeyi onaylayın.', 'If the browser shows a warning, confirm the download.')],
    ['check', tt('İnen dosyayı açıp kurun', 'Open the file and install it'), tt('Telefon sorarsa tarayıcınıza “Bilinmeyen uygulamaları yükle” izni verin; kurulumdan sonra bu izni kapatabilirsiniz.', 'If asked, allow your browser to “Install unknown apps”; you can turn this off again afterwards.')],
  ])}<a class="btn block" style="margin-top:12px" href="${APK_URL}">${icon('download', 'sm')} ${tt('Android uygulamasını indir (APK)', 'Download the Android app (APK)')}</a></div>`;
  return `<div class="ob"><div class="ob-body">
    <div class="ob-top"><span class="ob-brand">${icon('drop', 'sm')} ${brand()}</span><div class="ob-lang">${seg('lang', [['tr', 'TR'], ['en', 'EN']], L())}</div></div>
    <h1>${tt('Telefonunuza kurun', 'Install it on your phone')}</h1>
    <p class="lead">${PHONE ? tt('Simgesinden tek dokunuşla açılır, tam ekran çalışır.', 'Opens full screen with one tap on its icon.') : `${tt('Telefonunuzun tarayıcısında şu adresi açın:', 'Open this address in your phone’s browser:')} <b>${SITE_URL.replace('https://', '').replace(/\/$/, '')}</b>`}</p>
    ${PHONE ? (IOS ? ios : and) : and + ios}
    ${IOS && state.onboarded && !syncOn() ? `<div class="alert low">${icon('alert')}<div class="alert-body">${tt('Bu tarayıcıdaki kayıtlar kısayola kendiliğinden geçmez. Önce Profil → Cihazlarımı eşitle bölümünden eşitlemeyi açın, sonra kısayolda aynı hesapla girin.', 'Records in this browser do not move to the shortcut by themselves. First turn on sync in Profile → Sync my devices, then sign in with the same account in the shortcut.')}</div></div>` : ''}
    </div><button class="btn text block" data-act="install-skip">${state.onboarded ? tt('Geri dön', 'Go back') : tt('Tarayıcıda devam et', 'Continue in the browser')}</button></div>`;
}
const hintCard = (ic, title, text, btn, hide) => `<div class="card"><div class="row" style="align-items:flex-start"><div class="li-icon big">${icon(ic)}</div><div class="grow"><div class="card-title">${title}</div><div class="muted small">${text}</div></div></div><div class="btn-row" style="margin-top:12px">${hide ? `<button class="btn text" data-act="hint-hide" data-v="${hide}">${tt('Gizle', 'Hide')}</button>` : ''}${btn}</div></div>`;
function installCard() {
  if (!canInstall() || !PHONE || (state.hintsOff || {}).install) return '';
  return hintCard(IOS ? 'share' : 'download', tt('Telefona kur', 'Install on your phone'), IOS ? tt('Ana ekranınıza ekleyin. Safari, uzun süre açılmayan sitelerin kayıtlarını silebilir.', 'Add it to your Home Screen. Safari may delete records of sites you have not opened for a while.') : tt('Hatırlatma bildirimleri için Android uygulamasını kurun.', 'Install the Android app to get reminders.'),
    `<button class="btn tonal" data-act="install">${tt('Nasıl kurulur?', 'Show me how')}</button>`, 'install');
}
function syncCard() {
  if (MODE || CL.mode !== 'server' || !care.ready || care.session || syncOn() || (state.hintsOff || {}).sync) return '';
  return hintCard('chart', tt('Site ve telefon aynı kayıtları göstersin', 'Show the same records on website and phone'), tt('İkisinde de aynı hesapla girin; birine yazdığınız ölçüm diğerinde de görünür.', 'Sign in to the same account on both; a reading entered on one also appears on the other.'),
    `<button class="btn tonal" data-act="c-sync">${tt('Eşitlemeyi aç', 'Turn on sync')}</button>`, 'sync');
}
function versionCard() {
  if (!newVersion) return '';
  return hintCard('download', tt(`Yeni sürüm hazır: ${newVersion}`, `New version available: ${newVersion}`), Native.android ? tt('İndirip üzerine kurun; kayıtlarınız silinmez.', 'Download and install over this one; your records are kept.') : tt('Yenileyince site güncellenir; kayıtlarınız silinmez.', 'Refresh to update; your records are kept.'),
    Native.android ? `<a class="btn tonal" href="${APK_URL}">${tt('İndir', 'Download')}</a>` : `<button class="btn tonal" data-act="reload">${tt('Yenile', 'Refresh')}</button>`, '');
}

/* ---------------- Karşılama (onboarding) ---------------- */
function viewOnboarding() {
  const step = ui.ob, dots = `<div class="dots">${[0, 1, 2, 3].map(i => `<i class="${i === step ? 'on' : ''}"></i>`).join('')}</div>`;
  if (step === 0) return `<div class="ob"><div class="ob-body">
    <div class="ob-top"><span class="ob-brand">${icon('drop', 'sm')} ${brand()}</span><div class="ob-lang">${seg('lang', [['tr', 'TR'], ['en', 'EN']], L())}</div></div>
    <div class="ob-photo"><img class="ph-img" src="img/gebe-genis.webp" alt="${tt('Elleriyle karnında kalp yapan gebe', 'A pregnant woman making a heart shape with her hands on her bump')}">
      <div class="ob-chip c1"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5c3.4 4.4 5.6 7.4 5.6 10.2a5.6 5.6 0 0 1-11.2 0c0-2.8 2.2-5.8 5.6-10.2z" fill="#D32F2F"/></svg><b>${G(92)}</b><small>${UL()}</small><span class="badge bg-ok">${stLabel('ok')}</span></div>
      <div class="ob-chip c2">${[22, 30, 18, 34, 26, 30, 24].map((h, i) => `<i style="height:${h}px;background:${i === 3 ? 'var(--high)' : 'var(--primary)'}"></i>`).join('')}</div>
    </div>
    <h1>${tt('Gebelik diyabetini birlikte takip edelim', 'Let’s keep gestational diabetes on track, together')}</h1>
    <p class="lead">${tt('Ölçümlerinizi kaydedin, hedefte kalın ve hekiminizle kolayca paylaşın.', 'Log your readings, stay in target and share them with your doctor in one tap.')}</p>
    <div class="ob-feat"><div class="li-icon">${icon('drop')}</div><div><b>${tt('Kolay ölçüm girişi', 'Quick logging')}</b><span>${tt('Açlık ve 3 tokluk ölçümü, hedefe göre renkli', 'Fasting and 3 after-meal readings, colour-coded by target')}</span></div></div>
    <div class="ob-feat"><div class="li-icon">${icon('play', 'fill')}</div><div><b>${tt('Animasyonlu ölçüm rehberi', 'Animated how-to guide')}</b><span>${tt('Kan şekeri nasıl ölçülür, adım adım', 'How to check your blood sugar, step by step')}</span></div></div>
    <div class="ob-feat"><div class="li-icon">${icon('bell')}</div><div><b>${tt('Hatırlatıcılar', 'Reminders')}</b><span>${Native.available ? tt('Ölçüm saatlerinde bildirim', 'Notifications at your check times') : tt('Ölçüm saatleriniz tek listede', 'Your check times in one list')}</span></div></div>
    <div class="ob-feat"><div class="li-icon">${icon('food')}</div><div><b>${tt('Türk mutfağıyla tabak hesabı', 'Plate builder with Turkish dishes')}</b><span>${tt('Öğün başına karbonhidrat', 'Carbohydrates per meal')}</span></div></div>
    <div class="ob-feat"><div class="li-icon">${icon('report')}</div><div><b>${tt('Hekim raporu', 'Doctor report')}</b><span>${tt('14 günlük özet, tek dokunuşla paylaş', '14-day summary, shared in one tap')}</span></div></div>
    </div>${dots}<button class="btn block" data-act="ob-next">${tt('Başlayalım', 'Get started')}</button>${canInstall() ? `<button class="btn text block" data-act="install">${icon('download', 'sm')} ${tt('Telefona kur', 'Install on a phone')}</button>` : ''}<button class="btn text block ob-doc" data-act="ob-doctor">${icon('stethoscope', 'sm')} ${tt('Hekim misiniz? Hekim girişi', 'Are you a clinician? Sign in here')}</button></div>`;
  if (step === 1) return `<div class="ob"><div class="ob-body">
    <div class="ob-art">${ILL.privacy()}</div>
    <h1>${tt('Gizliliğiniz önemli', 'Your privacy matters')}</h1>
    <p class="lead">${tt('Sağlık verileriniz telefonunuzda saklanır. Hekiminizle paylaşmayı siz açmadıkça hiçbir yere gönderilmez.', 'Your health data is stored on your phone. Nothing is sent anywhere unless you choose to share it with your doctor.')}</p>
    <div class="legal-box">${LEGAL.kvkk()[1]}</div>
    <label class="check"><input type="checkbox" data-change="ob-consent" data-i="0" ${ui.obConsent[0] ? 'checked' : ''}><span>${tt('KVKK aydınlatma metnini okudum ve anladım.', 'I have read and understood the privacy notice.')}</span></label>
    <label class="check"><input type="checkbox" data-change="ob-consent" data-i="1" ${ui.obConsent[1] ? 'checked' : ''}><span>${tt('Sağlık verilerimin bu amaçla işlenmesine <b>açık rıza</b> veriyorum.', 'I give my <b>explicit consent</b> for my health data to be processed for this purpose.')}</span></label>
    </div>${dots}<div class="btn-row"><button class="btn text" data-act="ob-back">${tt('Geri', 'Back')}</button><button class="btn" data-act="ob-next" ${ui.obConsent[0] && ui.obConsent[1] ? '' : 'disabled'}>${tt('Kabul et ve devam', 'Accept and continue')}</button></div></div>`;
  if (step === 2) return `<div class="ob"><div class="ob-body">
    <div class="ob-art">${ILL.calendar()}</div>
    <h1>${tt('Sizi tanıyalım', 'About you')}</h1>
    <p class="lead">${tt('Bu bilgiler gebelik haftanızı ve raporunuzu hazırlamak için kullanılır.', 'We use this to work out your week of pregnancy and prepare your report.')}</p>
    <label class="field"><span>${tt('Adınız', 'Your name')}</span><input class="input" id="ob-name" placeholder="${tt('ör. Ayşe Yılmaz', 'e.g. Emma Smith')}" value="${esc(state.profile.name)}" autocomplete="name"></label>
    <label class="field"><span>${tt('Tahmini doğum tarihi', 'Due date')}</span><input class="input" type="date" id="ob-due" value="${esc(state.profile.dueDate)}"></label>
    <div class="row"><label class="field grow"><span>${tt('Boy (cm)', 'Height (cm)')}</span><input class="input" id="ob-h" inputmode="numeric" placeholder="165" value="${esc(state.profile.height)}"></label>
    <label class="field grow"><span>${tt('Gebelik öncesi kilo', 'Pre-pregnancy weight')}</span><input class="input" id="ob-pw" inputmode="decimal" placeholder="62" value="${esc(state.profile.preWeight)}"></label>
    <label class="field grow"><span>${tt('Şu anki kilo', 'Current weight')}</span><input class="input" id="ob-cw" inputmode="decimal" placeholder="70" value="${esc(state.profile.curWeight)}"></label></div>
    <label class="field"><span>${tt('Cihazınızdaki birim', 'Unit on your meter')}</span>${seg('ob-unit', [['mgdl', 'mg/dL'], ['mmol', 'mmol/L']], state.settings.unit)}</label>
    <label class="field"><span>${tt('Tokluk ölçüm zamanı (hekiminizin önerisi)', 'After-meal check time (as advised by your doctor)')}</span>${seg('ob-ppmode', [['1h', tt('Yemekten 1 saat sonra', '1 h after eating')], ['2h', tt('2 saat sonra', '2 h after')]], state.settings.ppMode)}</label>
    <label class="field"><span>${tt('Hekiminizin adı (isteğe bağlı)', 'Your doctor’s name (optional)')}</span><input class="input" id="ob-doc" placeholder="${tt('ör. Dr. Mehmet Kaya', 'e.g. Dr Sarah Jones')}" value="${esc(state.profile.doctor)}"></label>
    </div>${dots}<div class="btn-row"><button class="btn text" data-act="ob-back">${tt('Geri', 'Back')}</button><button class="btn" data-act="ob-next">${tt('Devam', 'Continue')}</button></div></div>`;
  return `<div class="ob"><div class="ob-body">
    <div class="ob-art">${ILL.bell()}</div>
    <h1>${tt('Hatırlatıcılar', 'Reminders')}</h1>
    <p class="lead">${!Native.available && !MODE ? webReminderNote() : tt('Ölçüm saatlerinde size bildirim gönderelim. Saatleri daha sonra Profil\'den değiştirebilirsiniz.', 'We will remind you at your check times. You can change them later in Profile.')}</p>
    <div class="list">${state.reminders.map(r => `<div class="li"><div class="li-icon">${icon('bell', 'sm')}</div><div class="li-text"><div class="li-title">${esc(remLabel(r))}</div></div><input class="input" style="width:110px;min-height:40px;padding:6px 10px" type="time" data-change="ob-rem-time" data-id="${r.id}" value="${esc(r.time)}">${sw('rem-toggle-ob', r.on, `data-id="${r.id}"`)}</div>`).join('')}</div>
    </div>${dots}<div class="btn-row"><button class="btn text" data-act="ob-back">${tt('Geri', 'Back')}</button><button class="btn" data-act="ob-finish">${!Native.available && !MODE ? tt('Bitir', 'Finish') : `${icon('bell', 'sm')} ${tt('Bildirimlere izin ver', 'Allow notifications')}`}</button></div></div>`;
}

/* ---------------- Ölçüm rehberi (animasyonlu + yazılı) ---------------- */
const GC = { skin: '#F3C6A0', skinD: '#D99A72', meter: '#3E525C', meterD: '#24343B', btn: '#5C717B', screen: '#E4F6F1', scr: '#0B3D36', stripL: '#90A4AE', blood: '#D32F2F', water: '#4FB3E8', pen: '#5C6BC0', penD: '#3949AB', ok: '#2E7D32', bad: '#C62828', towel: '#FFB74D', towelD: '#F57C00', teal: '#00897B' };
const gMeter = (screen = '', strip = '') => `${strip}<rect x="34" y="-5" width="22" height="9" rx="2" fill="${GC.meterD}"/><rect width="90" height="130" rx="18" fill="${GC.meter}"/><rect x="11" y="14" width="68" height="56" rx="7" fill="${GC.screen}"/><circle cx="30" cy="98" r="9" fill="${GC.btn}"/><circle cx="60" cy="98" r="9" fill="${GC.btn}"/>${screen}`;
const gStrip = (extra = '') => `<rect x="37" y="-56" width="16" height="66" rx="2" fill="#fff" stroke="${GC.stripL}" stroke-width="1.5"/><rect x="38.5" y="-54.5" width="13" height="9" rx="1.5" fill="#CFD8DC"/>${extra}<path d="M41.5 -8v14M45 -8v14M48.5 -8v14" stroke="#C9A227" stroke-width="1.4"/>`;
const gDrop = (cx, cy, r = 9, fill = GC.blood) => `<path d="M${cx} ${cy - r * 1.6}C${cx + r * .7} ${cy - r * .7} ${cx + r} ${cy - r * .2} ${cx + r} ${cy + r * .2}A${r} ${r} 0 0 1 ${cx - r} ${cy + r * .2}C${cx - r} ${cy - r * .2} ${cx - r * .7} ${cy - r * .7} ${cx} ${cy - r * 1.6}Z" fill="${fill}"/>`;
const gFingerV = `<rect width="56" height="210" rx="28" fill="${GC.skin}"/><ellipse cx="28" cy="38" rx="15" ry="20" fill="${GC.skinD}" opacity=".16"/><path d="M15 84Q28 90 41 84M15 156Q28 162 41 156" stroke="${GC.skinD}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
const gFingerH = `<rect width="240" height="54" rx="27" fill="${GC.skin}"/><path d="M84 13Q90 27 84 41M158 13Q164 27 158 41" stroke="${GC.skinD}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
const gHand = `<g fill="${GC.skin}"><rect x="2" y="12" width="14" height="46" rx="7"/><rect x="18" y="0" width="14" height="56" rx="7"/><rect x="34" y="3" width="14" height="52" rx="7"/><rect x="50" y="14" width="13" height="42" rx="6.5"/><rect x="0" y="40" width="64" height="62" rx="18"/><rect x="10" y="96" width="44" height="34" rx="8"/></g><rect x="-16" y="50" width="15" height="40" rx="7.5" fill="${GC.skin}" transform="rotate(-28 -8 70)"/>`;
const gTxt = (x, y, size, txt, extra = '') => `<text x="${x}" y="${y}" font-size="${size}" ${extra}>${txt}</text>`;
const at = s => `style="--at:${s}s"`;

const SCENES = [
  // 1 · Malzemeler
  () => `
  <rect x="12" y="168" width="296" height="4" rx="2" fill="var(--text)" opacity=".14"/>
  <g transform="translate(20,64) scale(.8)"><g class="ap" ${at(.1)}>${gMeter(gTxt(45, 50, 22, '– –', `text-anchor="middle" fill="${GC.scr}"`))}</g></g>
  <g class="ap" ${at(.6)}><rect x="112" y="96" width="36" height="72" rx="6" fill="#ECEFF1" stroke="#90A4AE" stroke-width="1.5"/><rect x="117" y="114" width="26" height="30" rx="3" fill="#B2DFDB"/><rect x="109" y="86" width="42" height="14" rx="4" fill="${GC.teal}"/></g>
  <g class="ap" ${at(1.1)}><rect x="172" y="64" width="14" height="12" rx="3" fill="${GC.penD}"/><rect x="168" y="74" width="22" height="94" rx="11" fill="${GC.pen}"/><rect x="183" y="90" width="3" height="40" rx="1.5" fill="#fff" opacity=".35"/></g>
  <g class="ap" ${at(1.6)}><circle cx="216" cy="156" r="12" fill="#fff" stroke="#CFD8DC" stroke-width="1.5"/><circle cx="238" cy="158" r="11" fill="#fff" stroke="#CFD8DC" stroke-width="1.5"/></g>
  <g class="ap" ${at(2.1)}><rect x="262" y="80" width="44" height="88" rx="8" fill="#263238"/><rect x="266" y="88" width="36" height="72" rx="4" fill="#fff"/><rect x="274" y="108" width="20" height="20" rx="6" fill="${GC.teal}"/><path d="M284 111c3 4 5 6.5 5 9a5 5 0 0 1-10 0c0-2.5 2-5 5-9z" fill="#fff"/></g>
  <g font-size="11" text-anchor="middle">
    <text class="fd" ${at(.4)} x="56" y="190">${tt('Cihaz', 'Meter')}</text><text class="fd" ${at(.9)} x="130" y="190">${tt('Strip', 'Strips')}</text><text class="fd" ${at(1.4)} x="179" y="190">${tt('Lanset', 'Lancet')}</text><text class="fd" ${at(1.9)} x="227" y="190">${tt('Pamuk', 'Cotton')}</text><text class="fd" ${at(2.4)} x="284" y="190">${tt('Uygulama', 'App')}</text>
  </g>
  <g class="ap" ${at(3.1)}><rect x="88" y="52" width="68" height="24" rx="12" fill="#fff" stroke="${GC.ok}" stroke-width="2"/>${gTxt(122, 69, 12, tt('SKT ✓', 'Expiry ✓'), `text-anchor="middle" fill="${GC.ok}"`)}</g>
  <g class="ap" ${at(3.8)}><rect x="162" y="28" width="86" height="24" rx="12" fill="#fff" stroke="${GC.pen}" stroke-width="2"/>${gTxt(205, 45, 12, tt('Yeni lanset', 'New lancet'), `text-anchor="middle" fill="${GC.penD}"`)}</g>`,

  // 2 · El yıkama ve kurulama
  () => `
  <rect x="102" y="2" width="22" height="10" rx="3" fill="#90A4AE"/><rect x="96" y="10" width="72" height="14" rx="7" fill="#B0BEC5"/><rect x="152" y="10" width="16" height="32" rx="5" fill="#B0BEC5"/>
  <g transform="translate(92,86)"><g class="g2-rubL">${gHand}</g></g>
  <g transform="translate(228,86) scale(-1,1)"><g class="g2-rubR">${gHand}</g></g>
  <g class="hd" ${at(3.4)}>
    <line class="g2-stream" x1="160" y1="44" x2="160" y2="116" stroke="${GC.water}" stroke-width="7" stroke-linecap="round" stroke-dasharray="12 7"/>
    ${[[118, 128, 5, 0], [204, 122, 6, .3], [150, 150, 4, .6], [176, 140, 5, .9], [132, 172, 4, .2], [196, 166, 5, .5], [160, 124, 4, 1]].map(([x, y, r, d]) => `<circle class="g2-bub" style="animation-delay:${d}s" cx="${x}" cy="${y}" r="${r}" fill="#fff" fill-opacity=".9" stroke="#9ED4F0" stroke-width="1.5"/>`).join('')}
  </g>
  <g class="g2-towel"><rect x="70" y="96" width="180" height="96" rx="14" fill="${GC.towel}"/><rect x="70" y="110" width="180" height="7" fill="${GC.towelD}" opacity=".5"/><rect x="70" y="170" width="180" height="7" fill="${GC.towelD}" opacity=".5"/></g>
  <g class="ap" ${at(5.6)}><circle cx="160" cy="144" r="22" fill="${GC.ok}"/><path d="M149 144l8 8 15-16" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>
  <text class="hd" ${at(3.3)} x="306" y="34" font-size="14" text-anchor="end">${tt('Sabun + ılık su', 'Soap + warm water')}</text>
  <text class="fd" ${at(3.8)} x="306" y="34" font-size="14" text-anchor="end">${tt('İyice kurulayın', 'Dry well')}</text>`,

  // 3 · Stribi tak
  () => `
  <g transform="translate(30,92)">
    <rect x="0" y="20" width="40" height="76" rx="6" fill="#ECEFF1" stroke="#90A4AE" stroke-width="1.5"/><rect x="6" y="40" width="28" height="30" rx="3" fill="#B2DFDB"/>${gTxt(20, 59, 8, tt('SKT', 'EXP'), `text-anchor="middle" fill="#00695C"`)}
    <rect class="g3-lid" x="-3" y="8" width="46" height="14" rx="4" fill="${GC.teal}"/>
  </g>
  <text class="fd" ${at(4)} x="50" y="210" font-size="11" text-anchor="middle">${tt('Kapağı kapatın', 'Close the lid')}</text>
  <g transform="translate(160,70)">${gMeter(`
    <text class="hd" ${at(2.6)} x="45" y="48" font-size="16" text-anchor="middle" fill="${GC.scr}">– – –</text>
    <g class="fd" ${at(2.7)}><g class="g-blink">${gDrop(45, 40, 8)}${gTxt(45, 64, 10, tt('Hazır', 'Ready'), `text-anchor="middle" fill="${GC.scr}"`)}</g></g>`, `<g class="g3-strip">${gStrip()}</g>`)}</g>
  <text class="fd" ${at(3.1)} x="205" y="214" font-size="11" text-anchor="middle">${tt('Ekranda damla = hazır', 'Drop on screen = ready')}</text>`,

  // 4 · Parmağın yanından del
  () => `
  <g transform="translate(170,26)">${gFingerV}</g>
  <circle class="g-pulse" cx="173" cy="74" r="10" fill="none" stroke="${GC.ok}" stroke-width="3"/><circle cx="173" cy="74" r="4" fill="${GC.ok}"/>
  <g class="fd" ${at(.5)}><circle cx="198" cy="62" r="11" fill="none" stroke="${GC.bad}" stroke-width="2" stroke-dasharray="3 3"/><path d="M193 57l10 10M203 57l-10 10" stroke="${GC.bad}" stroke-width="2.5" stroke-linecap="round"/></g>
  <text class="fd" ${at(.2)} x="164" y="36" font-size="13" text-anchor="end" fill="${GC.ok}">${tt('Yan taraf ✓', 'Side ✓')}</text>
  <text class="fd" ${at(.5)} x="232" y="58" font-size="13" fill="${GC.bad}">${tt('Ortası', 'Not the')}</text>
  <text class="fd" ${at(.5)} x="232" y="74" font-size="13" fill="${GC.bad}">${tt('değil', 'middle')}</text>
  <g transform="translate(0,65)"><g class="g4-pen"><rect x="0" y="2" width="12" height="14" rx="3" fill="${GC.penD}"/><rect x="10" y="0" width="104" height="18" rx="9" fill="${GC.pen}"/><rect x="112" y="5" width="14" height="8" rx="3" fill="#C5CAE9"/></g></g>
  <g class="g4-flash"><path d="M166 60v-8M166 88v8M152 74h-8M156 64l-6-6M156 84l-6 6M176 64l6-6M176 84l6 6" stroke="#FFB300" stroke-width="3" stroke-linecap="round"/>${gTxt(122, 116, 15, tt('tık!', 'click!'), `fill="${GC.towelD}"`)}</g>
  <circle class="ap" ${at(4)} cx="171" cy="75" r="4" fill="${GC.blood}"/>
  <text class="fd" ${at(4.4)} x="16" y="208" font-size="12">${tt('Her ölçümde başka parmak', 'A different finger each time')}</text>`,

  // 5 · Damlayı bekle, sağma
  () => `
  <g transform="translate(150,26)">${gFingerV}</g>
  <g class="g5-drop"><circle cx="143" cy="76" r="10" fill="${GC.blood}"/><circle cx="140" cy="72" r="2.5" fill="#fff" opacity=".7"/></g>
  ${[52, 76, 100].map((y, i) => `<path class="g-chev" style="animation-delay:${i * .2}s" d="M48 ${y}l14 14 14-14" stroke="var(--primary)" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`).join('')}
  <text x="62" y="146" font-size="13" text-anchor="middle">${tt('Elinizi', 'Let your hand')}</text>
  <text x="62" y="162" font-size="13" text-anchor="middle">${tt('aşağı sarkıtın', 'hang down')}</text>
  <g class="ap" ${at(2.6)}><rect x="222" y="150" width="88" height="30" rx="15" fill="#FFEBEE" stroke="${GC.bad}" stroke-width="1.5"/>${gTxt(266, 170, 12, tt('✗ Sıkmayın', '✗ No squeezing'), `text-anchor="middle" fill="${GC.bad}"`)}</g>`,

  // 6 · Stribe değdir
  () => `
  <g transform="translate(40,96) scale(.9)">${gMeter(`
    <g class="hd" ${at(3)}>${gDrop(45, 40, 8)}</g>
    ${[5, 4, 3, 2, 1].map((n, i) => `<text class="g6-n" style="animation-delay:${(3.2 + i * .5).toFixed(1)}s" x="45" y="52" font-size="28" text-anchor="middle" fill="${GC.scr}">${n}</text>`).join('')}
    <text class="fd" ${at(5.7)} x="45" y="54" font-size="30" text-anchor="middle" fill="${GC.ok}">✓</text>`,
    gStrip(`<rect class="fd" ${at(2.8)} x="38.5" y="-54.5" width="13" height="9" rx="1.5" fill="${GC.blood}"/>`))}</g>
  <g transform="translate(44,-20)"><g class="g6-finger">${gFingerH}<g class="g6-drop"><circle cx="36" cy="58" r="8" fill="${GC.blood}"/><circle cx="33" cy="55" r="2" fill="#fff" opacity=".7"/></g></g></g>
  <text class="fd" ${at(3)} x="306" y="196" font-size="12" text-anchor="end">${tt('Strip kanı kendisi çeker', 'The strip draws the blood in')}</text>`,

  // 7 · Sonucu kaydet
  () => `
  <g transform="translate(28,60) scale(.95)">${gMeter(`${gTxt(45, 50, isMmol() ? 24 : 28, G(92), `text-anchor="middle" fill="${GC.scr}"`)}${gTxt(45, 64, 10, UL(), `text-anchor="middle" fill="${GC.scr}"`)}`)}</g>
  <g class="fd" ${at(1.6)}><line class="g7-dash" x1="124" y1="122" x2="178" y2="122" stroke="var(--primary)" stroke-width="3" stroke-dasharray="6 6"/><path d="M174 115l8 7-8 7" stroke="var(--primary)" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>
  <g transform="translate(196,18)"><g class="g7-phone">
    <rect width="104" height="190" rx="16" fill="#263238"/><rect x="6" y="10" width="92" height="170" rx="10" fill="#fff"/>
    <rect x="6" y="10" width="92" height="24" rx="10" fill="${GC.teal}"/><rect x="6" y="22" width="92" height="12" fill="${GC.teal}"/>${gTxt(16, 27, 10, tt('Bugün', 'Today'), 'fill="#fff"')}
    <rect x="14" y="46" width="76" height="66" rx="8" fill="#F1F8F6" stroke="#CFE3DE"/>${gTxt(22, 62, 9, sLabel('fasting'), 'fill="#455A64"')}
    <g class="fd" ${at(2.6)}>${gTxt(22, 88, isMmol() ? 18 : 22, G(92), 'fill="#12211F"')}${gTxt(isMmol() ? 50 : 52, 88, 8, UL(), 'fill="#607D8B"')}</g>
    <g class="ap" ${at(3.2)}><rect x="22" y="94" width="50" height="13" rx="6.5" fill="#E8F5E9"/>${gTxt(47, 103.5, 8, stLabel('ok'), `text-anchor="middle" fill="${GC.ok}"`)}</g>
    <rect x="14" y="120" width="76" height="48" rx="8" fill="#F5F7F7"/><rect x="22" y="134" width="34" height="6" rx="3" fill="#E0E6E5"/><rect x="22" y="148" width="52" height="8" rx="4" fill="#E0E6E5"/>
  </g></g>
  <g class="ap" ${at(3.8)}><circle cx="292" cy="58" r="15" fill="${GC.ok}"/><path d="M285 58l5 5 9-10" stroke="#fff" stroke-width="3.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>
  <text class="fd" ${at(4.2)} x="16" y="208" font-size="12">${tt('Değeri ve saati hemen girin', 'Log it right away')}</text>`,

  // 8 · Tokluk zamanı
  () => {
    const h2 = state.settings.ppMode === '2h', tx = h2 ? 250 : 125, tgt = 40 + tx;
    const ticks = Array.from({ length: 12 }, (_, i) => { const a = i * Math.PI / 6, c = Math.cos(a), s = Math.sin(a); return `M${(160 + 29 * s).toFixed(1)} ${(72 - 29 * c).toFixed(1)}L${(160 + 33 * s).toFixed(1)} ${(72 - 33 * c).toFixed(1)}`; }).join('');
    return `
  <text x="14" y="20" font-size="11" opacity=".8">${tt('Açlık: sabah, kahvaltıdan önce', 'Fasting: morning, before breakfast')}</text>
  <circle cx="160" cy="72" r="36" fill="#fff" stroke="var(--primary)" stroke-width="4"/>
  <path d="${ticks}" stroke="#90A4AE" stroke-width="2" stroke-linecap="round"/>
  <line x1="160" y1="72" x2="147" y2="63" stroke="${GC.scr}" stroke-width="4" stroke-linecap="round"/>
  <g transform="translate(160,72)"><g class="g8-hand" style="--rot:${h2 ? 720 : 360}deg"><rect x="-2" y="-28" width="4" height="30" rx="2" fill="${GC.blood}"/><rect x="-2" y="-2" width="4" height="30" fill="none"/></g></g>
  <circle cx="160" cy="72" r="4" fill="${GC.scr}"/>
  <text class="fd" ${at(5)} x="204" y="66" font-size="14" fill="var(--primary)">${h2 ? '120' : '60'} ${tt('dk', 'min')}</text>
  <circle cx="44" cy="120" r="14" fill="#fff" stroke="#B0BEC5" stroke-width="2"/><circle cx="44" cy="120" r="8" fill="none" stroke="#CFD8DC" stroke-width="1.5"/>
  <path d="M22 108v24M18 108v8q4 5 8 0v-8" stroke="#78909C" stroke-width="2" fill="none" stroke-linecap="round"/>
  <rect x="40" y="150" width="250" height="8" rx="4" fill="var(--surface)"/>
  <rect class="g8-fill" style="--sx:${tx / 250}" x="40" y="150" width="250" height="8" rx="4" fill="var(--primary)"/>
  ${[40, 165, 290].map(x => `<circle cx="${x}" cy="154" r="7" fill="var(--surface)" stroke="var(--primary)" stroke-width="3"/>`).join('')}
  <circle class="g8-dot" style="--tx:${tx}px" cx="40" cy="154" r="9" fill="var(--primary)" stroke="var(--surface)" stroke-width="3"/>
  <text x="26" y="182" font-size="11" fill="var(--primary)">${tt('İlk lokma', 'First bite')}</text>
  <text x="165" y="182" font-size="11" text-anchor="middle" ${h2 ? 'opacity=".55"' : 'fill="var(--primary)"'}>${modeLabel('1h')}</text>
  <text x="302" y="182" font-size="11" text-anchor="end" ${h2 ? 'fill="var(--primary)"' : 'opacity=".55"'}>${modeLabel('2h')}</text>
  <g transform="translate(${tgt},124)"><g class="ap" ${at(5)}>${gDrop(0, 0, 9)}${gTxt(h2 ? -14 : 14, 6, 12, tt('Ölçün!', 'Check now!'), `fill="${GC.blood}" ${h2 ? 'text-anchor="end"' : ''}`)}</g></g>`;
  },
];

const GUIDE_DATA = [
  { tr: { t: 'Malzemeleri hazırlayın', s: 'Cihaz, strip, lanset ve pamuk elinizin altında olsun.', d: ['Strip kutusundaki son kullanma tarihine bakın. Kutu açıldıktan sonra ne kadar kullanılabileceği de kutuda yazar.', 'Lanseti her ölçümde yenileyin. Kullanılmış lanset körleşir, daha çok acıtır.'] },
    en: { t: 'Get your kit ready', s: 'Keep your meter, strips, lancet and cotton within reach.', d: ['Check the expiry date on the strip pot. It also shows how long the strips last once opened.', 'Use a new lancet every time. A used lancet gets blunt and hurts more.'] } },
  { tr: { t: 'Ellerinizi yıkayın ve kurulayın', s: 'Sabun ve ılık suyla yıkayın, sonra iyice kurulayın.', d: ['Parmakta meyve ya da şeker kalıntısı kalırsa değer yalancı yüksek çıkar.', 'Islak parmak kanı sulandırır, değer düşük çıkabilir.', 'Ilık su ve elleri ovuşturmak kan akışını artırır, kan daha kolay gelir.', 'Alkollü mendil şart değil. Kullanırsanız alkolün tamamen kurumasını bekleyin.', 'Elinizi yıkayamadığınız bir yerdeyseniz ilk damlayı pamukla silin, ikinci damlayı kullanın.'] },
    en: { t: 'Wash and dry your hands', s: 'Wash with soap and warm water, then dry them well.', d: ['Traces of fruit or sugar on your finger give a falsely high reading.', 'A wet finger dilutes the blood and can give a low reading.', 'Warm water and rubbing your hands improve blood flow, so blood comes more easily.', 'You do not need an alcohol wipe. If you use one, let it dry completely.', 'If you cannot wash your hands, wipe away the first drop with cotton and use the second.'] } },
  { tr: { t: 'Stribi cihaza takın', s: 'Ekranda damla işareti yanıp sönünce cihaz hazırdır.', d: ['Stribi kutudan alır almaz kapağı kapatın. Nem stripleri bozar.', 'Stribin kan değdirilen ucuna parmağınızla dokunmayın.'] },
    en: { t: 'Insert a strip', s: 'The meter is ready when a blinking drop appears.', d: ['Close the pot straight after taking a strip out. Moisture damages strips.', 'Do not touch the end of the strip where the blood goes.'] } },
  { tr: { t: 'Parmak ucunun yanından delin', s: 'Parmağın ortasından değil, yan tarafından delin.', d: ['Parmağın yanı daha az acır.', 'Orta, yüzük ve serçe parmaklarını sırayla kullanın. Her ölçümde başka bir parmak seçin.', 'Lanset cihazını düşük derinlik ayarıyla başlatın. Kan gelmezse bir kademe artırın.'] },
    en: { t: 'Prick the side of your fingertip', s: 'Use the side of the fingertip, not the middle.', d: ['The side hurts less.', 'Take turns with your middle, ring and little fingers. Use a different finger each time.', 'Start with a low depth setting on the lancing device. If no blood comes, go up one step.'] } },
  { tr: { t: 'Damlanın oluşmasını bekleyin', s: 'Elinizi aşağı sarkıtın. Parmağınızı sıkıp sağmayın.', d: ['Parmağı sıkmak kana doku sıvısı karıştırır ve sonuç yanlış çıkar.', 'Kan gelmiyorsa elinizi aşağı sarkıtın, parmağı kökünden ucuna doğru hafifçe sıvazlayın.'] },
    en: { t: 'Let a drop form', s: 'Let your hand hang down. Do not squeeze or milk the finger.', d: ['Squeezing mixes tissue fluid into the blood and gives a wrong result.', 'If no blood comes, hang your hand down and gently stroke the finger from base to tip.'] } },
  { tr: { t: 'Damlayı stribin ucuna değdirin', s: 'Strip kanı kendisi çeker. Kanı stribe sürmeyin.', d: ['Stribin penceresi tamamen dolmalı. Kan az gelirse cihaz hata verir.', 'Kan yetmezse aynı stribe ikinci damla eklemeyin, yeni bir striple tekrarlayın.'] },
    en: { t: 'Touch the drop to the strip', s: 'The strip draws the blood in. Do not smear it.', d: ['The strip window must fill completely. Too little blood gives an error.', 'If there is not enough blood, do not add a second drop. Repeat with a new strip.'] } },
  { tr: { t: 'Sonucu hemen uygulamaya girin', s: 'Değeri ve saati Bugün ekranındaki ilgili karta yazın.', d: [() => `Değer ${GU(T().hypo)} altındaysa uygulamadaki düşük şeker uyarısını izleyin.`, 'Beklemediğiniz bir değer çıkarsa ellerinizi yıkayıp tekrar ölçün.', 'Kullanılmış lanseti kapaklı, sert bir kutuya atın.'] },
    en: { t: 'Log the result right away', s: 'Enter the value and time on the matching card in Today.', d: [() => `If it is below ${GU(T().hypo)}, follow the low blood sugar advice in the app.`, 'If a value surprises you, wash your hands and check again.', 'Put used lancets in a hard container with a lid.'] } },
  { tr: { t: 'Doğru zamanda ölçün', s: () => `Tokluk süresi ilk lokmadan başlar. Sizin ölçümünüz: ilk lokmadan ${state.settings.ppMode === '2h' ? '2 saat' : '1 saat'} sonra.`, d: ['Açlık ölçümü sabah kalkınca, bir şey yiyip içmeden önce yapılır.', 'Tokluk süresini yemeğin bitişinden değil, yemeğe başladığınız andan sayın.', 'Tokluk ölçümünden önce ara öğün yemeyin. Yürüyüş yaptıysanız ölçümün not alanına yazın.'] },
    en: { t: 'Check at the right time', s: () => `After-meal timing starts at the first bite. Your check: ${state.settings.ppMode === '2h' ? '2 hours' : '1 hour'} after the first bite.`, d: ['Check fasting in the morning when you wake up, before eating or drinking.', 'Count after-meal time from when you start eating, not when you finish.', 'Do not snack before the after-meal check. If you went for a walk, add it to the note.'] } },
];

/* ---------------- Yapay zekâ ile tabak hesabı: animasyonlu anlatım ---------------- */
const AC = { frame: '#2F3E46', ink: '#263238', mute: '#90A4AE', line: '#CFD8DC', chat: '#F4F5FA', ai: '#5C6BC0', aiL: '#E8EAF6', toast: '#323232', code: '#22303A', codeT: '#A5D6A7' };
const aT = (x, y, size, txt, extra = '') => `<text x="${x}" y="${y}" font-size="${size}" ${/\bfill=/.test(extra) ? '' : `fill="${AC.ink}"`} ${extra}>${txt}</text>`;
// Telefon gövdesi: ekran içeriği 86..234 × 12..220 aralığında çizilir
const aPhone = inner => `<rect x="79" y="5" width="162" height="250" rx="24" fill="${AC.frame}" stroke="#fff" stroke-opacity=".14" stroke-width="1.5"/><rect x="140" y="9" width="40" height="5" rx="2.5" fill="#000" opacity=".35"/>
  <clipPath id="ai-scr"><rect x="86" y="16" width="148" height="210" rx="16"/></clipPath><g clip-path="url(#ai-scr)"><rect x="86" y="16" width="148" height="210" fill="#fff"/>${inner}</g>`;
const aFinger = (r = -24) => `<g transform="rotate(${r})"><rect x="-7.5" y="-1" width="15" height="40" rx="7.5" fill="${GC.skin}"/><rect x="-13" y="26" width="36" height="36" rx="13" fill="${GC.skin}"/><ellipse cx="0" cy="6" rx="4.5" ry="5.5" fill="#fff" opacity=".45"/></g>`;
const aTap = (x, y, t, hold = false, rot = -24) => `<g transform="translate(${x},${y})"><circle class="a-rip${hold ? ' hold' : ''}" ${at(t)} r="13" fill="none" stroke="#FFB300" stroke-width="3"/><g class="a-tap${hold ? ' hold' : ''}" ${at(t)}>${aFinger(rot)}</g></g>`;
const aBar = (title, fill = GC.teal) => `<rect x="86" y="16" width="148" height="30" fill="${fill}"/>${aT(96, 36, 11, title, 'fill="#fff"')}`;
const aToast = (txt, tIn, tOut, y = 192) => `<g class="hd" ${at(tOut)}><g class="ap" ${at(tIn)}><rect x="100" y="${y}" width="120" height="22" rx="11" fill="${AC.toast}"/>${aT(160, y + 15, 9.5, txt, 'fill="#fff" text-anchor="middle"')}</g></g>`;
const aPop = (x, y, txt, tIn, tOut) => `<g class="hd" ${at(tOut)}><g class="ap" ${at(tIn)}><rect x="${x}" y="${y}" width="70" height="24" rx="6" fill="${AC.toast}"/><path d="M${x + 30} ${y + 24}l5 6 5-6z" fill="${AC.toast}"/>${aT(x + 35, y + 16, 10, txt, 'fill="#fff" text-anchor="middle"')}</g></g>`;
const aDoc = (x, y, s = 1) => `<g transform="translate(${x},${y}) scale(${s})"><rect width="22" height="28" rx="3" fill="#fff" stroke="${AC.mute}" stroke-width="1.5"/><path d="M5 8h12M5 13h12M5 18h8" stroke="${AC.mute}" stroke-width="2" stroke-linecap="round"/></g>`;
const aClip = (x, y) => `<g transform="translate(${x},${y})"><rect width="40" height="50" rx="6" fill="#A1887F"/><rect x="5" y="8" width="30" height="38" rx="3" fill="#fff"/><rect x="12" y="-4" width="16" height="10" rx="3" fill="#78909C"/></g>`;
const aClipDoc = (x, y) => `<path d="M${x + 11} ${y + 18}h18M${x + 11} ${y + 24}h18M${x + 11} ${y + 30}h12" stroke="${AC.mute}" stroke-width="2.4" stroke-linecap="round"/>`;
const aPlate = (cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#fff" stroke="${AC.line}" stroke-width="${Math.max(1, r / 10)}"/><circle cx="${cx}" cy="${cy}" r="${r * .78}" fill="#FAFAFA"/>
  <path d="M${cx} ${cy}L${cx} ${cy - r * .7}A${r * .7} ${r * .7} 0 0 0 ${cx} ${cy + r * .7}Z" fill="#9CCC65"/><path d="M${cx} ${cy}L${cx} ${cy - r * .7}A${r * .7} ${r * .7} 0 0 1 ${cx + r * .7} ${cy}Z" fill="#FFE082"/><path d="M${cx} ${cy}L${cx + r * .7} ${cy}A${r * .7} ${r * .7} 0 0 1 ${cx} ${cy + r * .7}Z" fill="#BCAAA4"/>
  <circle cx="${cx - r * .35}" cy="${cy - r * .2}" r="${r * .1}" fill="#E53935"/><circle cx="${cx - r * .3}" cy="${cy + r * .25}" r="${r * .09}" fill="#E53935"/>`;
const aSpark = (x, y, s = 1, fill = '#fff') => `<path transform="translate(${x},${y}) scale(${s})" d="M0 -7C1 -2 2 -1 7 0C2 1 1 2 0 7C-1 2 -2 1 -7 0C-2 -1 -1 -2 0 -7Z" fill="${fill}"/>`;
const aChatHead = () => `<rect x="86" y="16" width="148" height="30" fill="#fff"/><line x1="86" y1="46" x2="234" y2="46" stroke="${AC.line}"/><circle cx="102" cy="31" r="9" fill="${AC.ai}"/>${aSpark(102, 31, .85)}${aT(116, 35, 10.5, tt('Yapay zekâ', 'AI assistant'))}`;
const aInput = (inner = '') => `<rect x="86" y="190" width="148" height="36" fill="#fff"/><line x1="86" y1="190" x2="234" y2="190" stroke="${AC.line}"/><circle cx="101" cy="205" r="9" fill="${AC.aiL}"/><path d="M101 200v10M96 205h10" stroke="${AC.ai}" stroke-width="2" stroke-linecap="round"/>
  <rect x="114" y="195" width="98" height="20" rx="10" fill="${AC.chat}"/><circle cx="222" cy="205" r="9" fill="${AC.ai}"/><path d="M222 210v-9M218 204l4-4 4 4" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>${inner}`;
const aPromptTxt = tt('Fotoğraftaki yemekleri…', 'Identify each food…');
const aApp = () => `${aBar(BRAND[L()])}${aT(96, 62, 9.5, tt('Yapay zekâ ile tabak hesabı', 'Estimate your plate with AI'), 'font-weight="700"')}`;
const aStepLbl = (n, y, txt, dim = false) => `<circle cx="100" cy="${y - 3.5}" r="7" fill="${dim ? AC.line : '#B2DFDB'}"/>${aT(100, y, 8, n, `text-anchor="middle" fill="${dim ? '#78909C' : '#00695C'}"`)}${aT(112, y, 8.5, txt, dim ? `fill="${AC.mute}"` : '')}`;
const aCode = (x, y, t0, step = .3) => {
  const L5 = ['{ "items": [', '  {"id":"mercimek",', '   "count":1},', '  {"id":"ekmek",', '   "count":2} ] }'];
  return L5.map((s, i) => `<text class="fd" ${at(t0 + i * step)} x="${x}" y="${y + i * 11}" font-size="8" fill="${AC.codeT}" style="font-family:ui-monospace,Menlo,monospace;font-weight:500" xml:space="preserve">${esc(s)}</text>`).join('');
};

const AI_SCENES = [
  // 1 · Komutu kopyala
  () => aPhone(`${aApp()}
    ${aStepLbl('1', 84, tt('Komutu kopyalayın', 'Copy the prompt'))}
    <rect x="100" y="92" width="120" height="26" rx="13" fill="#B2DFDB"/><path d="M110 102h7v9h-7zM113 99h7v9" fill="none" stroke="#00695C" stroke-width="1.6" stroke-linejoin="round"/>${aT(166, 109, 10, tt('Komutu kopyala', 'Copy prompt'), 'text-anchor="middle" fill="#00695C" font-weight="700"')}
    ${aStepLbl('2', 140, tt('Yapay zekâyı açın', 'Open your AI app'), true)}
    ${aStepLbl('3', 162, tt('Cevabı yapıştırın', 'Paste the answer'), true)}
    ${aToast(tt('Komut kopyalandı', 'Prompt copied'), 2.1, 5.4)}`)
    + aTap(170, 108, 1) + aClip(262, 70) + `<g class="fd" ${at(2.9)}>${aClipDoc(262, 70)}</g>`
    + `<g class="a-fly" style="--at:2.2s;--fx:-112px;--fy:22px">${aDoc(271, 80)}</g>`
    + `<text class="fd" ${at(3)} x="282" y="142" font-size="12" text-anchor="middle">${tt('Panoda', 'Copied')}</text>`
    + `<g class="ap" ${at(.3)}>${aPlate(40, 110, 26)}</g><text class="fd" ${at(.5)} x="40" y="156" font-size="12" text-anchor="middle">${tt('Tabağınız', 'Your plate')}</text>`,

  // 2 · Yapay zekâ uygulamasını aç, komutu yapıştır
  () => aPhone(`${aApp()}
    <g class="a-in" ${at(.5)}><rect x="86" y="16" width="148" height="210" fill="${AC.chat}"/>${aChatHead()}
      <g class="ap" ${at(1)}><circle cx="160" cy="100" r="20" fill="${AC.aiL}"/>${aSpark(160, 100, 1.6, AC.ai)}</g>
      <text class="hd" ${at(3.6)} x="160" y="140" font-size="9.5" fill="${AC.mute}" text-anchor="middle">${tt('Size nasıl yardımcı olabilirim?', 'How can I help?')}</text>
      ${aInput(`<text class="hd" ${at(3.4)} x="120" y="208" font-size="8.5" fill="${AC.mute}">${tt('Mesaj yazın…', 'Message…')}</text><text class="fd" ${at(3.5)} x="120" y="208" font-size="8.5" fill="${AC.ink}">${aPromptTxt}</text>`)}
      ${aPop(120, 160, tt('Yapıştır', 'Paste'), 2.3, 3.4)}</g>`)
    + aTap(160, 205, 1.3, true, -62) + aTap(152, 172, 2.8)
    + aClip(262, 70) + aClipDoc(262, 70)
    + `<g class="a-fly rev" style="--at:3.1s;--fx:-112px;--fy:118px">${aDoc(271, 80)}</g>`
    + `<g class="fd" ${at(.2)}><text x="40" y="96" font-size="12" text-anchor="middle">ChatGPT</text><text x="40" y="114" font-size="12" text-anchor="middle">Gemini</text><text x="40" y="132" font-size="12" text-anchor="middle">Claude</text><text x="40" y="152" font-size="11" text-anchor="middle" opacity=".6">${tt('ya da başka', 'or another')}</text></g>`,

  // 3 · Fotoğraf ekle ve gönder
  () => aPhone(`<rect x="86" y="16" width="148" height="210" fill="${AC.chat}"/>${aChatHead()}
    <g class="hd" ${at(3.2)}><g class="ap" ${at(1.9)}><rect x="114" y="150" width="36" height="36" rx="7" fill="#fff" stroke="${AC.line}"/>${aPlate(132, 168, 14)}</g></g>
    ${aInput(`<text class="hd" ${at(3.2)} x="120" y="208" font-size="8.5" fill="${AC.ink}">${aPromptTxt}</text>`)}
    <g class="ap" style="--at:3.4s;transform-origin:100% 100%"><rect x="150" y="54" width="78" height="80" rx="12" fill="${AC.ai}"/><rect x="156" y="60" width="66" height="44" rx="7" fill="#fff"/>${aPlate(189, 82, 18)}<rect x="157" y="112" width="58" height="5" rx="2.5" fill="#fff" opacity=".75"/><rect x="157" y="122" width="40" height="5" rx="2.5" fill="#fff" opacity=".75"/></g>
    <g class="ap" style="--at:4.2s;transform-origin:0 100%"><rect x="94" y="144" width="46" height="22" rx="11" fill="#fff" stroke="${AC.line}"/>${[0, 1, 2].map(i => `<circle class="a-dot" style="animation-delay:${i * .18}s" cx="${108 + i * 9}" cy="155" r="3" fill="${AC.mute}"/>`).join('')}</g>`)
    + aTap(101, 205, .9, false, -62) + aTap(222, 205, 2.6, false, -62)
    + `<g class="ap" ${at(.2)}>${aPlate(40, 106, 28)}</g><g fill="none" stroke="var(--text)" stroke-width="3" stroke-linecap="round" class="fd" ${at(.2)}><path d="M6 80v-8h8M74 80v-8h-8M6 132v8h8M74 132v8h-8"/></g>
    <rect class="a-flash" ${at(1.3)} x="2" y="66" width="76" height="80" rx="8" fill="#fff"/>
    <g class="a-fly" style="--at:1.5s;--fx:-92px;--fy:-62px">${aPlate(132, 168, 14)}</g>
    <text class="fd" ${at(.4)} x="40" y="162" font-size="12" text-anchor="middle">${tt('Yukarıdan', 'Shoot from')}</text><text class="fd" ${at(.4)} x="40" y="178" font-size="12" text-anchor="middle">${tt('çekin', 'above')}</text>
    <text class="fd" ${at(2.6)} x="282" y="196" font-size="12" text-anchor="middle">${tt('Gönder', 'Send')}</text>`,

  // 4 · Cevabı kopyala
  () => aPhone(`<rect x="86" y="16" width="148" height="210" fill="${AC.chat}"/>${aChatHead()}
    <rect x="170" y="52" width="56" height="20" rx="10" fill="${AC.ai}"/>${aPlate(184, 62, 7)}<rect x="196" y="60" width="22" height="4" rx="2" fill="#fff" opacity=".75"/>
    <g class="ap" style="--at:.3s;transform-origin:0 0"><rect x="92" y="80" width="138" height="104" rx="10" fill="#fff" stroke="${AC.line}"/>
      <rect x="98" y="88" width="126" height="84" rx="6" fill="${AC.code}"/><rect x="98" y="88" width="126" height="16" rx="6" fill="#000" opacity=".25"/>
      ${aT(104, 99, 7.5, 'json', `fill="${AC.mute}"`)}<g transform="translate(180,91)"><path d="M3 3h6v7H3zM6 0h6v7" fill="none" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/>${aT(15, 8, 7, tt('Kopyala', 'Copy'), 'fill="#fff"')}</g>
      ${aCode(104, 116, .7)}</g>
    ${aInput()}
    ${aToast(tt('Kopyalandı', 'Copied'), 3.3, 5.6, 160)}`)
    + aTap(190, 96, 2.4)
    + aClip(262, 70) + `<g class="fd" ${at(3.9)}>${aClipDoc(262, 70)}</g>`
    + `<g class="a-fly" style="--at:3.4s;--fx:-62px;--fy:30px">${aDoc(271, 80)}</g>`
    + `<text class="fd" ${at(3.9)} x="282" y="142" font-size="12" text-anchor="middle">${tt('Panoda', 'Copied')}</text>`
    + `<text class="fd" ${at(1)} x="40" y="104" font-size="12" text-anchor="middle">${tt('Cevap', 'The answer')}</text><text class="fd" ${at(1)} x="40" y="120" font-size="12" text-anchor="middle">${tt('{ ile başlar', 'starts with {')}</text>`,

  // 5 · Uygulamaya dönüp yapıştır, oku
  () => aPhone(`<rect x="86" y="16" width="148" height="210" fill="${AC.chat}"/>${aChatHead()}
    <g class="a-in l" ${at(.3)}><rect x="86" y="16" width="148" height="210" fill="#fff"/>${aApp()}
      ${aStepLbl('3', 82, tt('Cevabı yapıştırın', 'Paste the answer'))}
      <rect x="96" y="90" width="128" height="62" rx="8" fill="#fff" stroke="${AC.mute}" stroke-width="1.5"/>
      <text class="hd" ${at(3)} x="104" y="106" font-size="8" fill="${AC.mute}">{"items":[ ... ]}</text>${aCode(104, 104, 3, .12)}
      <rect x="100" y="162" width="120" height="26" rx="13" fill="${GC.teal}"/>${aT(160, 179, 10, tt('Cevabı oku', 'Read the answer'), 'text-anchor="middle" fill="#fff" font-weight="700"')}
      ${aPop(116, 96, tt('Yapıştır', 'Paste'), 2, 2.9)}</g>`)
    + aTap(160, 128, 1, true) + aTap(152, 108, 2.4) + aTap(170, 176, 4.1)
    + aClip(262, 70) + aClipDoc(262, 70)
    + `<g class="a-fly rev" style="--at:2.7s;--fx:-108px;--fy:40px">${aDoc(271, 80)}</g>`
    + `<g class="ap" ${at(.6)}>${aPlate(40, 110, 26)}</g><text class="fd" ${at(.6)} x="40" y="156" font-size="12" text-anchor="middle">${tt('Uygulamaya', 'Back to')}</text><text class="fd" ${at(.6)} x="40" y="172" font-size="12" text-anchor="middle">${tt('geri dönün', 'the app')}</text>`,

  // 6 · Kontrol et, tabağa ekle
  () => {
    const rows = [[tt('Mercimek çorbası', 'Lentil soup'), tt('1 kepçe', '1 ladle'), 15], [tt('Ekmek', 'White bread'), tt('2 ince dilim', '2 thin slices'), 26], [tt('Çoban salatası', 'Shepherd’s salad'), tt('1 kase', '1 bowl'), 6]];
    return aPhone(`${aBar(tt('Yapay zekânın tahmini', 'The AI estimate'))}
      ${rows.map(([n, p, c], i) => `<g class="ap" style="--at:${.4 + i * .35}s;transform-origin:0 50%"><rect x="94" y="${54 + i * 32}" width="14" height="14" rx="3" fill="${GC.teal}"/><path d="M97.5 ${61 + i * 32}l3 3 5-6" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"/>
        ${aT(114, 62 + i * 32, 8.5, n, 'font-weight="700"')}${aT(114, 73 + i * 32, 7.5, p, `fill="#78909C"`)}${aT(226, 66 + i * 32, 9, `${c} g`, 'text-anchor="end" fill="#E65100" font-weight="700"')}</g>`).join('')}
      <g class="fd" ${at(1.7)}><line x1="94" y1="150" x2="226" y2="150" stroke="${AC.line}"/>${aT(94, 166, 9, tt('Karbonhidrat', 'Carbohydrate'))}${aT(226, 167, 12, '47 g', 'text-anchor="end" fill="#E65100" font-weight="800"')}</g>
      <rect x="100" y="180" width="120" height="26" rx="13" fill="${GC.teal}"/>${aT(160, 197, 10, tt('Tabağa ekle', 'Add to plate'), 'text-anchor="middle" fill="#fff" font-weight="700"')}
      <g class="fd" ${at(3.5)}><rect x="86" y="16" width="148" height="210" fill="#fff" opacity=".92"/></g>
      <g class="ap" ${at(3.7)}><circle cx="160" cy="104" r="26" fill="${GC.ok}"/><path d="M147 104l9 9 17-18" stroke="#fff" stroke-width="5.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>
      <g class="fd" ${at(4)}>${aT(160, 152, 11, tt('Tabağa eklendi', 'Added to plate'), 'text-anchor="middle" font-weight="800"')}</g>`)
      + aTap(166, 194, 2.6)
      + `<g class="fd" ${at(1)}><circle cx="40" cy="96" r="18" fill="none" stroke="var(--text)" stroke-width="3.5"/><path d="M53 109l12 12" stroke="var(--text)" stroke-width="5" stroke-linecap="round"/></g>`
      + `<text class="fd" ${at(1.2)} x="40" y="150" font-size="12" text-anchor="middle">${tt('Kontrol edin', 'Check it')}</text>`
      + `<g class="ap" ${at(4.4)}>${aPlate(282, 100, 26)}</g><g class="ap" ${at(4.8)}><rect x="256" y="134" width="52" height="22" rx="11" fill="#E65100"/><text x="282" y="149" font-size="11" text-anchor="middle" fill="#fff">47 g</text></g>`;
  },
];

const AI_GUIDE_DATA = [
  { tr: { t: 'Komutu kopyalayın', s: '“Komutu kopyala” düğmesine bir kez basın. Komut telefonunuzun hafızasına (panoya) alınır.', d: ['Komutta uygulamadaki porsiyonlar ve cevabın biçimi hazırdır; kendiniz bir şey yazmanız gerekmez.', 'Ekranın altında “Komut kopyalandı” yazısını görmelisiniz.'] },
    en: { t: 'Copy the prompt', s: 'Tap “Copy prompt” once. The prompt is saved to your phone’s clipboard.', d: ['The prompt already contains the app’s portions and the answer format; you do not need to type anything.', 'You should see “Prompt copied” at the bottom of the screen.'] } },
  { tr: { t: 'Yapay zekâ uygulamanızı açın, yapıştırın', s: 'ChatGPT, Gemini, Claude ya da kullandığınız herhangi bir uygulamayı açın. Mesaj kutusuna basılı tutun ve “Yapıştır”a dokunun.', d: ['Yeni bir sohbet başlatmanız daha iyi olur.', 'Ücretsiz sürümler yeterlidir; fotoğraf ekleyebilen bir uygulama olması yeterli.', 'Komut uzundur; yapıştırınca kutuda yalnızca başı görünebilir, sorun değil.'] },
    en: { t: 'Open your AI app and paste', s: 'Open ChatGPT, Gemini, Claude or any app you use. Press and hold the message box and tap “Paste”.', d: ['Starting a new chat works best.', 'Free versions are enough, as long as the app accepts photos.', 'The prompt is long; you may only see its beginning in the box, which is fine.'] } },
  { tr: { t: 'Tabağın fotoğrafını ekleyip gönderin', s: '+ ya da kamera simgesine dokunun, tabağınızı yukarıdan çekin ve gönder okuna basın.', d: ['Tabağın tamamı ve kenarları görünsün; çatal ya da kaşık boyut için yardımcı olur.', 'Ekmek, içecek ya da tatlı tabağın dışındaysa onları da kareye alın.', 'Aydınlık bir yerde, flaş kullanmadan çekin.'] },
    en: { t: 'Add a photo of your plate and send', s: 'Tap + or the camera icon, take the photo from above and tap the send arrow.', d: ['Show the whole plate and its edges; a fork or spoon helps with size.', 'If bread, drinks or dessert are off the plate, include them in the photo too.', 'Use good light and no flash.'] } },
  { tr: { t: 'Gelen cevabı kopyalayın', s: 'Cevap { ile başlayan kısa bir koddur. Kod kutusunun üstündeki “Kopyala” düğmesine basın.', d: ['Düğme yoksa cevaba basılı tutun ve “Kopyala”yı seçin; kodun tamamı alınmalı.', 'Yapay zekâ kod yerine açıklama yazdıysa “Sadece kodu yaz” diye cevap verin.'] },
    en: { t: 'Copy the answer', s: 'The answer is a short code that starts with {. Tap the “Copy” button above the code box.', d: ['If there is no button, press and hold the answer and choose “Copy”; copy all of the code.', 'If the AI wrote an explanation instead of code, reply “Only the code, please”.'] } },
  { tr: { t: `${BRAND.tr}’e dönüp yapıştırın`, s: 'Uygulamaya geri dönün. Kutuya basılı tutun, “Yapıştır”a dokunun ve “Cevabı oku”ya basın.', d: ['Uygulamalar arasında geçmek için telefonunuzun son uygulamalar düğmesini kullanabilirsiniz.', 'Cevap okunamazsa kodun tamamını, { ve } dahil, kopyaladığınızdan emin olun.'] },
    en: { t: `Go back to ${BRAND.en} and paste`, s: 'Return to the app. Press and hold the box, tap “Paste”, then tap “Read the answer”.', d: ['Use your phone’s recent apps button to switch between apps.', 'If the answer cannot be read, make sure you copied all of the code, including { and }.'] } },
  { tr: { t: 'Kontrol edin ve tabağa ekleyin', s: 'Listeyi kontrol edin, gerekirse porsiyonu değiştirin ya da yanlış olanın işaretini kaldırın. Sonra “Tabağa ekle”ye basın.', d: ['Yapay zekâ porsiyonu yanlış tahmin edebilir; en çok karbonhidrata dikkat edin.', 'Eklenen besinler Beslenme sayfasındaki tabağınızda görünür; oradan silebilirsiniz.'] },
    en: { t: 'Check and add to your plate', s: 'Check the list, change portions or untick anything wrong. Then tap “Add to plate”.', d: ['AI can misjudge portions; pay most attention to the carbohydrate.', 'Added foods appear on your plate in the Food tab, where you can remove them.'] } },
];
const AI_TIPS = () => tt(['Tabağı yukarıdan, tamamı görünecek şekilde çekin', 'Tabak dışındaki ekmek, içecek ve tatlıyı da kareye alın', 'Sosu, yağı ve şekeri fotoğraf göstermez; gerekirse mesaja ekleyin (ör. “2 kaşık şeker var”)', 'Tahmin yanılabilir; eklemeden önce porsiyonu kontrol edin'],
  ['Shoot the plate from above, showing all of it', 'Include bread, drinks and dessert that are off the plate', 'Photos cannot show sauce, oil or sugar; add them to the message if needed (e.g. “2 spoons of sugar”)', 'Estimates can be wrong; check portions before adding']);

const GUIDES = {
  measure: { scenes: SCENES, data: GUIDE_DATA, title: () => tt('Nasıl ölçerim?', 'How to check'), aria: () => tt('Kan şekeri nasıl ölçülür', 'How to check your blood sugar'),
    tips: () => [tt('Sonucu bozan 5 hata', '5 mistakes that spoil the result'), GUIDE_MISTAKES(), 'high'],
    end: () => `<button class="btn" data-act="guide-entry">${icon('plus', 'sm')} ${tt('Ölçüm ekle', 'Add reading')}</button>`,
    note: () => tt('Cihazınızın kullanım kılavuzu esastır; adımlar markaya göre biraz değişebilir. Sorularınızı hekiminize ya da hemşirenize danışın.', 'Your meter’s instructions come first; steps vary slightly by brand. Ask your doctor or nurse if you have questions.'),
    seen: () => { if (!state.guideSeen) { state.guideSeen = true; save(); } } },
  ai: { scenes: AI_SCENES, data: AI_GUIDE_DATA, title: () => tt('Yapay zekâ ile hesap', 'Plate check with AI'), aria: () => tt('Yapay zekâ ile tabak hesabı nasıl yapılır', 'How to estimate your plate with AI'),
    tips: () => [tt('İyi tahmin için 4 ipucu', '4 tips for a good estimate'), AI_TIPS(), 'info'],
    end: () => `<button class="btn" data-act="guide-ai-start">${icon('sparkle', 'sm')} ${tt('Şimdi deneyin', 'Try it now')}</button>`,
    note: () => tt('Fotoğrafınız bu uygulamaya gelmez; yalnızca kendi seçtiğiniz yapay zekâ uygulamasına gider. Düğme ve menü adları uygulamaya göre biraz değişebilir.', 'Your photo never comes to this app; it goes only to the AI app you choose. Button and menu names vary slightly between apps.'),
    seen: () => { if (!state.aiGuideSeen) { state.aiGuideSeen = true; save(); } } },
};
const GD = () => GUIDES[guide.kind] || GUIDES.measure;
const guideList = () => GD().data.map(g => g[L()]);
const GUIDE_MISTAKES = () => tt(['Elde şeker ya da meyve kalıntısı (değer yalancı yüksek çıkar)', 'Islak parmakla ölçüm', 'Parmağı sıkıp sağmak', 'Tokluk süresini yemeğin bitişinden saymak', 'Tarihi geçmiş ya da kutusu açık kalmış strip'],
  ['Sugar or fruit on your fingers (falsely high result)', 'Checking with a wet finger', 'Squeezing or milking the finger', 'Timing after-meal checks from the end of the meal', 'Expired strips, or a pot left open']);
const fv = x => typeof x === 'function' ? x() : x;
const gCap = s => fv(s.s);

const guide = { open: false, step: 0, playing: true, mode: 'anim', done: false, kind: 'measure' };
const REDUCED = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
function guideRoot() {
  let r = $('#guide-root');
  if (!r) { r = document.createElement('div'); r.id = 'guide-root'; document.body.appendChild(r); }
  return r;
}
function markGuideSeen() { GD().seen(); }
function openGuide(step = 0, mode = 'anim', kind = 'measure') {
  closeSheet(); $('#toast').classList.remove('show');
  Object.assign(guide, { open: true, step, mode, kind: GUIDES[kind] ? kind : 'measure', done: false, playing: !REDUCED });
  if (mode === 'text') markGuideSeen();
  renderGuide();
  requestAnimationFrame(() => requestAnimationFrame(() => guideRoot().classList.add('open')));
}
function closeGuide(back = true) {
  const r = guideRoot(); r.classList.remove('open'); guide.open = false;
  setTimeout(() => { if (!guide.open) r.innerHTML = ''; }, 300);
  if (state.onboarded) render();
  if (guide.kind === 'ai' && guide.from === 'sheet' && back) setTimeout(() => { if (!guide.open) aiHelpSheet(); }, 320);
}
function guideGo(i) {
  const n = GD().data.length;
  guide.step = Math.max(0, Math.min(n - 1, i)); guide.done = false;
  if (guide.step === n - 1) markGuideSeen();
  renderGuide();
}
function guideNext() {
  if (guide.step < GD().data.length - 1) guideGo(guide.step + 1);
  else { guide.done = true; markGuideSeen(); renderGuide(); }
}
function toggleGuidePlay() {
  guide.playing = !guide.playing;
  const g = $('.guide'); if (g) g.classList.toggle('paused', !guide.playing);
  const b = $('#g-play'); if (b) { b.innerHTML = icon(guide.playing ? 'pause' : 'play', 'fill'); b.setAttribute('aria-label', guide.playing ? tt('Duraklat', 'Pause') : tt('Oynat', 'Play')); }
}
function renderGuide() {
  const D = GD(), G8 = guideList(), n = G8.length, s = G8[guide.step], anim = guide.mode === 'anim';
  const head = `<div class="g-top"><button class="icon-btn" data-act="guide-close" aria-label="${tt('Kapat', 'Close')}">${icon('close')}</button><h2>${D.title()}</h2><span class="g-sp"></span></div>
    <div class="g-mode">${seg('guide-mode', [['anim', tt('Animasyon', 'Animation')], ['text', tt('Yazılı', 'Written')]], guide.mode)}</div>`;
  let body;
  if (anim) {
    const bars = `<div class="g-bars" aria-hidden="true">${G8.map((_, i) => `<span class="${i < guide.step || guide.done ? 'done' : i === guide.step ? 'on' : ''}"><i></i></span>`).join('')}</div>`;
    const ctrl = guide.done
      ? `<div class="btn-row g-endrow"><button class="btn outline" data-act="guide-replay">${icon('replay', 'sm')} ${tt('Tekrar izle', 'Watch again')}</button>${D.end()}</div>`
      : `<div class="g-ctrl"><button class="icon-btn" data-act="guide-prev" aria-label="${tt('Önceki adım', 'Previous step')}">${icon('left')}</button><button class="play" id="g-play" data-act="guide-play" aria-label="${guide.playing ? tt('Duraklat', 'Pause') : tt('Oynat', 'Play')}">${icon(guide.playing ? 'pause' : 'play', 'fill')}</button><button class="icon-btn" data-act="guide-next" aria-label="${tt('Sonraki adım', 'Next step')}">${icon('right')}</button></div>`;
    body = `${bars}
      <div class="g-stage${guide.done ? ' end' : ''}"><svg class="g-svg g-${guide.kind}" viewBox="0 0 320 220" role="img" aria-label="${esc(s.t)}">${D.scenes[guide.step]()}</svg>
        ${guide.done ? '' : `<button class="tap l" data-act="guide-prev" aria-label="${tt('Önceki adım', 'Previous step')}"></button><button class="tap r" data-act="guide-next" aria-label="${tt('Sonraki adım', 'Next step')}"></button>`}</div>
      <div class="g-count">${guide.done ? tt(`Tamamlandı · ${n} adım`, `Done · ${n} steps`) : tt(`Adım ${guide.step + 1} / ${n}`, `Step ${guide.step + 1} of ${n}`)}</div>
      <h3 class="g-title">${guide.done ? tt('Hazırsınız 👍', 'You are ready 👍') : esc(s.t)}</h3>
      <p class="g-cap" aria-live="polite">${guide.done ? tt('Ayrıntıları istediğiniz zaman Yazılı sekmesinden okuyabilirsiniz.', 'You can read the details any time in the Written tab.') : esc(gCap(s))}</p>
      ${ctrl}`;
  } else {
    const [tipT, tips, tipC] = D.tips();
    body = `<div class="g-text">
      <div class="alert ${tipC}">${icon(tipC === 'high' ? 'alert' : 'info')}<div class="alert-body"><b>${tipT}</b><ul class="g-ul">${tips.map(m => `<li>${esc(m)}</li>`).join('')}</ul></div></div>
      ${G8.map((g, i) => `<div class="card g-step"><div class="g-num">${i + 1}</div><div class="grow">
        <div class="card-title">${esc(g.t)}</div><p class="g-lead">${esc(gCap(g))}</p>
        <ul class="g-ul">${g.d.map(x => `<li>${esc(fv(x))}</li>`).join('')}</ul>
        <button class="btn text g-watch" data-act="guide-goto" data-v="${i}">${icon('play', 'sm fill')} ${tt('Bu adımı izle', 'Watch this step')}</button></div></div>`).join('')}
      <p class="disclaimer">${D.note()}</p>
    </div>`;
  }
  guideRoot().innerHTML = `<div class="guide ${guide.playing ? '' : 'paused'} ${anim ? '' : 'is-text'}" role="dialog" aria-modal="true" aria-label="${D.aria()}">${head}${body}</div>`;
}
document.addEventListener('animationend', e => {
  if (e.animationName === 'g-fill' && guide.open && guide.mode === 'anim' && !guide.done && guide.playing) guideNext();
});
function guideCta() {
  if (!state.guideSeen) return `<button class="card g-cta-photo" data-act="guide-open">
    <span class="g-ph"><img class="ph-img" src="img/olcum-genis.webp" alt="" aria-hidden="true"><span class="g-play">${icon('play', 'fill')}</span><span class="g-dur">${tt('1 dk · 8 adım', '1 min · 8 steps')}</span></span>
    <span class="g-body"><span class="card-title">${tt('Kan şekeri nasıl ölçülür?', 'How do I check my blood sugar?')}</span><span class="muted small">${tt('İlk ölçümden önce bu kısa animasyonu izleyin', 'Watch this short animation before your first check')}</span></span>
  </button>`;
  return `<button class="card g-cta compact" data-act="guide-open"><span class="g-thumb photo"><img class="ph-img" src="img/olcum-kare.webp" alt="" aria-hidden="true">${icon('play', 'sm fill')}</span><span class="grow"><span class="card-title" style="display:block;font-size:16px">${tt('Nasıl ölçerim?', 'How to check')}</span><span class="muted small" style="display:block">${tt('Animasyonlu ve yazılı rehber', 'Animated and written guide')}</span></span>${icon('right', 'sm')}</button>`;
}

/* =========================================================
   HEKİMLE PAYLAŞIM VE HEKİM MODU (bulut)
   Hasta hekimini kodla seçer, neyi paylaşacağına kendisi karar verir.
   Hekim, kendisini seçen hastaların izin verilen verilerini izler,
   mesajlaşır ve eşik dışı değerlerde anında uyarı alır.
   ========================================================= */
const CL = window.Cloud;
const care = { session: null, profile: null, links: [], unread: {}, overview: [], alerts: [], pdata: {}, thread: { linkId: null, msgs: [] }, ready: false };
const DEF_HIGH = 200, DEF_LOW = 54;
const isDoctor = () => state.role === 'doctor';
const activeLinks = () => care.links.filter(l => l.status === 'active');
const sharing = k => activeLinks().some(l => l[k]);
const docName = d => [d && d.title, d && d.full_name].filter(Boolean).join(' ') || tt('Hekim', 'Doctor');
const initial = n => esc(String(n || '?').trim().charAt(0).toLocaleUpperCase(LOCALE()) || '?');
const unreadTotal = () => Object.values(care.unread).reduce((a, b) => a + b, 0);
const openAlertCount = () => care.alerts.filter(a => !a.ack_at).length;
const cErr = e => ({
  network: tt('İnternet bağlantısı yok. Lütfen tekrar deneyin.', 'No internet connection. Please try again.'),
  invalid_credentials: tt('E-posta ya da şifre hatalı.', 'Wrong email or password.'),
  email_taken: tt('Bu e-postayla zaten bir hesap var. “Giriş yap” sekmesini kullanın.', 'An account with this email already exists. Use “Sign in”.'),
  same_password: tt('Yeni şifre eskisiyle aynı olamaz.', 'The new password must be different from the old one.'),
  link_expired: tt('Bu bağlantının süresi dolmuş ya da bağlantı daha önce kullanılmış.', 'This link has expired or has already been used.'),
  weak_password: tt('Şifre en az 6 karakter olmalı.', 'Password must be at least 6 characters.'),
  invalid_email: tt('Geçerli bir e-posta adresi girin.', 'Enter a valid email address.'),
  doctor_not_found: tt('Bu koda ait hekim bulunamadı. Kodu kontrol edin.', 'No doctor found with this code. Please check it.'),
  other_account: tt('Bu cihazda başka bir hesabın kayıtları var. Önce Profil → Tüm verileri sil ile temizleyin ya da eski hesabınızla girin.', 'This device holds records from another account. Clear them with Profile → Delete all data first, or sign in with the previous account.'),
  wrong_role: tt('Bu hesap diğer rol için açılmış (hekim / gebe). Başka bir e-posta kullanın.', 'This account belongs to the other role (doctor / patient). Use another email.'),
  email_not_confirmed: tt('E-postanıza gelen onay bağlantısına tıklayın, sonra giriş yapın.', 'Click the confirmation link in your email, then sign in.'),
  not_allowed: tt('Bu işlem için izniniz yok.', 'You are not allowed to do this.'),
  rate_limited: tt('Çok fazla deneme yapıldı. Biraz sonra tekrar deneyin.', 'Too many attempts. Please try again shortly.'),
})[e && e.code] || tt('Bir sorun oluştu. Lütfen tekrar deneyin.', 'Something went wrong. Please try again.');

const hm = t => (t || '').slice(0, 5);
function relTime(iso) {
  if (!iso) return '';
  const d = new Date(iso), min = Math.round((Date.now() - d) / 60000);
  if (min < 1) return tt('az önce', 'just now');
  if (min < 60) return tt(`${min} dk önce`, `${min} min ago`);
  const t = `${pad(d.getHours())}:${pad(d.getMinutes())}`, dd = daysBetween(today(), new Date(d.getFullYear(), d.getMonth(), d.getDate()));
  if (dd === 0) return t;
  if (dd === 1) return tt(`dün ${t}`, `yesterday ${t}`);
  return `${fmtShort(d)} ${t}`;
}
function dayTime(day, t) {
  if (!day) return '';
  const dd = daysBetween(today(), pkey(day));
  const dl = dd === 0 ? tt('bugün', 'today') : dd === 1 ? tt('dün', 'yesterday') : fmtShort(pkey(day));
  return t ? `${dl} ${hm(t)}` : dl;
}
function gaOf(due, birth) {
  if (!due || birth) return null;
  const ga = 280 - daysBetween(pkey(due), today());
  return ga < 0 || ga > 301 ? null : { w: Math.floor(ga / 7), d: ga % 7, left: Math.max(0, 280 - ga) };
}
function updateSheet(html) {
  const root = $('#sheet-root'), sh = $('.sheet', root);
  if (sh && root.classList.contains('open')) { sh.innerHTML = `<div class="grabber"></div>${html}`; } else openSheet(html);
}
function notifyUser(title, body, tag) {
  toast(`${title}: ${body}`);
  Native.post('notify', { title, body, tag: tag || 'care' });
}

/* ---------------- Hasta: sunucuya gidecek satırlar ---------------- */
const readingRow = (day, slot, r) => ({ day, slot, value_mgdl: Math.round(r.v), pp_mode: SLOT[slot].pp ? (r.mode || state.settings.ppMode) : null, taken_at: r.t || null, note: (r.note || '').slice(0, 280) || null });
function readingRows(days = 60) {
  const since = dkey(addDays(today(), -days)), rows = [];
  Object.entries(state.readings).forEach(([day, d]) => { if (day >= since) Object.entries(d || {}).forEach(([slot, r]) => { if (r && r.v != null && SLOT[slot]) rows.push(readingRow(day, slot, r)); }); });
  return rows;
}
const mealRow = (day, m) => ({ client_id: m.id, day, meal: m.meal, items: m.items, carb_g: Math.round(m.carb), protein_g: Math.round(m.p), fat_g: Math.round(m.f), logged_at: m.at });
function mealRows(days = 60) {
  const since = dkey(addDays(today(), -days)), rows = [];
  Object.entries(state.meals || {}).forEach(([day, list]) => { if (day >= since) (list || []).forEach(m => rows.push(mealRow(day, m))); });
  return rows;
}
function profileRow() {
  const P = state.profile, n = s => { const x = num(s); return isFinite(x) ? x : null; };
  return { full_name: P.name || '', due_date: P.dueDate || null, birth_date: P.birthDate || null, height_cm: n(P.height), pre_weight_kg: n(P.preWeight), cur_weight_kg: n(P.curWeight), pp_mode: state.settings.ppMode, targets: state.settings.targets, lang: L() };
}
const cloudState = () => (state.cloud = state.cloud || { dirtyR: {}, delR: {}, dirtyM: {}, delM: {}, profile: false });
function careMarkReading(day, slot, deleted) {
  if (isDoctor() || !(care.session || syncOn())) return;
  const c = cloudState(), k = `${day}|${slot}`;
  if (deleted) { c.delR[k] = 1; delete c.dirtyR[k]; } else { c.dirtyR[k] = 1; delete c.delR[k]; }
  save(); careSync();
}
function careMarkMeal(id, deleted) {
  if (isDoctor() || !(care.session || syncOn())) return;
  const c = cloudState();
  if (deleted) { c.delM[id] = 1; delete c.dirtyM[id]; } else { c.dirtyM[id] = 1; delete c.delM[id]; }
  save(); careSync();
}
function careMarkProfile() { if (isDoctor() || !(care.session || syncOn())) return; cloudState().profile = true; save(); careSync(); }
/* Cihazlar arası eşitleme: açıkken site ve telefon aynı hesaptan aynı kayıtları görür.
   Bu cihazda değişen kayıt "dirty" işaretlenir ve önce gönderilir; kalan her şeyde sunucu esastır. */
const SYNC_DAYS = 300;
const syncOn = () => !!state.cloudSync && !isDoctor();
const syncSince = () => dkey(addDays(today(), -SYNC_DAYS));
const readSig = (slot, r) => JSON.stringify([Math.round(r.v), SLOT[slot].pp ? r.mode || state.settings.ppMode : null, r.t || null, (r.note || '').slice(0, 280) || null]);
const fromReading = x => { const r = { v: x.value_mgdl, t: x.taken_at || '', note: x.note || '' }; if (SLOT[x.slot].pp) r.mode = x.pp_mode || state.settings.ppMode; return r; };
const fromMeal = x => ({ id: x.client_id, meal: x.meal, items: x.items || [], carb: x.carb_g || 0, p: x.protein_g || 0, f: x.fat_g || 0, at: x.logged_at });
const localMeals = () => Object.entries(state.meals || {}).flatMap(([day, l]) => (l || []).map(m => ({ day, m })));

function applyProfile(p) {
  const P = state.profile, before = JSON.stringify([P, state.settings.targets, state.settings.ppMode]);
  const put = (k, v) => { if (v != null && v !== '') P[k] = String(v); };
  put('name', p.full_name); put('dueDate', p.due_date); put('birthDate', p.birth_date);
  put('height', p.height_cm); put('preWeight', p.pre_weight_kg); put('curWeight', p.cur_weight_kg);
  if (p.targets && p.targets.fasting) state.settings.targets = { ...state.settings.targets, ...p.targets };
  if (p.pp_mode) state.settings.ppMode = p.pp_mode;
  return JSON.stringify([P, state.settings.targets, state.settings.ppMode]) !== before;
}
// İlk birleştirme: iki tarafta da olan ölçümde daha geç saatli olan kalır, yalnız burada olanlar gönderilir
async function careJoin(c) {
  const since = syncSince(), [rs, ms, p] = await Promise.all([CL.myReadings(since), CL.myMeals(since), CL.profile()]);
  const sr = Object.fromEntries(rs.map(x => [`${x.day}|${x.slot}`, x])), sm = new Set(ms.map(x => x.client_id));
  readingRows(SYNC_DAYS).forEach(r => { const k = `${r.day}|${r.slot}`, x = sr[k]; if (!x || (r.value_mgdl !== x.value_mgdl && (r.taken_at || '') > (x.taken_at || ''))) c.dirtyR[k] = 1; });
  mealRows(SYNC_DAYS).forEach(m => { if (!sm.has(m.client_id)) c.dirtyM[m.client_id] = 1; });
  if (p) applyProfile(p);
  c.profile = true; c.joined = true;
}
async function carePull(c) {
  const since = syncSince(), [rs, ms, p] = await Promise.all([CL.myReadings(since), CL.myMeals(since), CL.profile()]);
  let changed = false; const seen = new Set();
  rs.forEach(x => {
    const k = `${x.day}|${x.slot}`; seen.add(k);
    if (c.dirtyR[k] || c.delR[k] || !SLOT[x.slot]) return;
    const cur = (state.readings[x.day] || {})[x.slot], r = fromReading(x);
    if (cur && readSig(x.slot, cur) === readSig(x.slot, r)) return;
    state.readings[x.day] = { ...(state.readings[x.day] || {}), [x.slot]: r }; changed = true;
  });
  Object.entries(state.readings).forEach(([day, d]) => { if (day >= since) Object.keys(d || {}).forEach(slot => { const k = `${day}|${slot}`; if (!seen.has(k) && !c.dirtyR[k]) { delete d[slot]; changed = true; } }); });
  const have = new Set(localMeals().map(x => x.m.id)), srv = new Set(ms.map(x => x.client_id));
  ms.forEach(x => { if (have.has(x.client_id) || c.delM[x.client_id]) return; (state.meals[x.day] = state.meals[x.day] || []).push(fromMeal(x)); state.meals[x.day].sort((a, b) => String(a.at).localeCompare(String(b.at))); changed = true; });
  localMeals().forEach(({ day, m }) => { if (day >= since && !srv.has(m.id) && !c.dirtyM[m.id]) { state.meals[day] = state.meals[day].filter(q => q.id !== m.id); changed = true; } });
  if (p && !c.profile) { care.profile = p; if (applyProfile(p)) { changed = true; syncReminders(); } }
  return changed;
}

let syncing = false, syncAgain = '';
async function careSync(full = false) {
  if (isDoctor() || !care.session) return;
  if (syncing) { syncAgain = full === true || syncAgain === 'full' ? 'full' : 'yes'; return; }
  syncing = true;
  const c = cloudState(), on = syncOn(); let changed = false;
  full = full === true && !on;  // eşitleme açıkken toplu gönderim başka cihazın yeni kaydını ezebilir
  try {
    if (on && !c.joined) await careJoin(c);
    if (c.profile || full) { const row = profileRow(), was = JSON.stringify(row); await CL.updateProfile(row); if (JSON.stringify(profileRow()) === was) c.profile = false; }
    if (on || sharing('share_glucose')) {
      const cur = k => { const [d, s] = k.split('|'), r = (state.readings[d] || {})[s]; return r && r.v != null ? readingRow(d, s, r) : null; };
      const rows = full ? readingRows() : Object.keys(c.dirtyR).map(cur).filter(Boolean);
      for (let i = 0; i < rows.length; i += 200) await CL.upsertReadings(rows.slice(i, i + 200));
      // Gönderim sürerken yeniden değişen kayıt işaretli kalır
      rows.forEach(r => { const k = `${r.day}|${r.slot}`; if (JSON.stringify(cur(k)) === JSON.stringify(r)) delete c.dirtyR[k]; });
      Object.keys(c.dirtyR).forEach(k => { if (!cur(k)) delete c.dirtyR[k]; });
      for (const k of Object.keys(c.delR)) { const [d, s] = k.split('|'); await CL.deleteReading(d, s); delete c.delR[k]; }
    }
    if (on || sharing('share_food')) {
      const all = {}; localMeals().forEach(({ day, m }) => { all[m.id] = mealRow(day, m); });
      const ids = Object.keys(c.dirtyM), rows = full ? mealRows() : ids.map(id => all[id]).filter(Boolean);
      if (rows.length) await CL.upsertMeals(rows);
      ids.forEach(id => delete c.dirtyM[id]);
      for (const id of Object.keys(c.delM)) { await CL.deleteMeal(id); delete c.delM[id]; }
    }
    if (on && syncOn() && care.session) changed = await carePull(c);
    c.uid = care.session ? care.session.userId : c.uid;
    c.lastSync = new Date().toISOString(); c.err = ''; save();
  } catch (e) { c.err = e.code || 'unknown'; save(); console.warn('sync', e); }
  finally { syncing = false; if (changed) rerender(); if (syncAgain) { const f = syncAgain === 'full'; syncAgain = ''; setTimeout(() => careSync(f), 50); } }
}
async function setSync(on) {
  if (on && !(await confirmDialog(tt('Cihazlarımı eşitle', 'Sync my devices'), tt('Ölçümleriniz, öğünleriniz ve profiliniz şifreli bağlantıyla sunucuya kaydedilecek; aynı hesapla girdiğiniz her cihazda görünecek. Hekim izinleriniz değişmez. Buna açık rıza veriyor musunuz?', 'Your readings, meals and profile will be saved to the server over an encrypted connection and shown on every device signed in to this account. Your doctor permissions do not change. Do you give your explicit consent?'), tt('Rıza veriyorum', 'I consent')))) return render();
  state.cloudSync = on; if (on) state.syncConsent = { date: fmtFull(today()), version: '1.0', lang: L() }; else cloudState().joined = false;
  save(); render(); toast(on ? tt('Eşitleme açıldı', 'Sync is on') : tt('Eşitleme kapatıldı', 'Sync is off'));
  if (on) careSync();
}
// Kaydedilen değer hekime uyarı olarak gidiyor mu?
function alertNote(v) {
  const l = activeLinks().filter(x => x.share_glucose);
  if (!care.session || !l.length) return '';
  const hi = l.filter(x => v >= x.high_threshold), lo = l.filter(x => v < x.low_threshold);
  return hi.length || lo.length ? tt(' · Hekiminize bildirildi', ' · Your doctor has been notified') : '';
}

/* ---------------- Oturum ve yükleme ---------------- */
let refreshTimer = null;
function careRefreshSoon(ms = 400) { clearTimeout(refreshTimer); refreshTimer = setTimeout(careRefresh, ms); }
async function careRefresh() {
  if (!care.session) return;
  try {
    if (isDoctor()) {
      const [ov, al, un] = await Promise.all([CL.overview(), CL.alerts(), CL.unreadCounts()]);
      care.overview = ov || []; care.alerts = al || []; care.unread = un || {};
      if (ui.dPatient && care.pdata[ui.dPatient]) await loadPatient(ui.dPatient, true);
    } else {
      const [links, un] = await Promise.all([CL.myLinks(), CL.unreadCounts()]);
      care.links = links || []; care.unread = un || {};
    }
  } catch (e) { console.warn('refresh', e); }
  rerender();
}
function rerender() {
  if (ui.chatLink && $('#chat')) { renderThread(); }
  if (!$('#sheet-root').classList.contains('open') && !$('#dialog-root').classList.contains('open') && !document.activeElement.matches('input,textarea,select')) render();
  else updateBadges();
}
function updateBadges() {
  document.querySelectorAll('[data-badge]').forEach(el => {
    const n = el.dataset.badge === 'alerts' ? openAlertCount() : unreadTotal();
    el.textContent = n; el.hidden = !n;
  });
}
// Tanıtım sayfası: Android telefonda örnek gebe, iPhone'da tanıtım hekimi; ikisi aynı deneme sunucusunu paylaşır
async function demoBootstrap() {
  if (hashTok.includes('doctor')) {
    const s = await CL.session(), p = s && await CL.profile();
    if (!p || p.role !== 'doctor') { await CL.signOut(); await CL.signIn(CL.demoDoctor.email, CL.demoDoctor.password); }
    state.role = 'doctor'; state.onboarded = true;
    const pr = await CL.ensureProfile('doctor', {});
    state.doctorProfile = { name: pr.full_name, title: pr.title, code: pr.doctor_code }; save();
    return false;
  }
  if (await CL.session()) return false;
  const email = `ayse.${PLATFORM}@ornek.app`;
  try { await CL.signIn(email, 'demo1234'); } catch (e) { await CL.signUp(email, 'demo1234'); }
  await CL.ensureProfile('patient', profileRow());
  const links = await CL.myLinks();
  if (!links.some(l => l.status === 'active')) await CL.linkDoctor(CL.demoDoctor.code, { glucose: true, food: true, messages: true });
  state.shareConsent = { date: fmtFull(today()), version: '1.0', lang: L() }; save();
  return true;
}
async function careInit() {
  let fresh = false;
  try {
    if (MODE === 'demo' && CL.mode === 'demo') fresh = await demoBootstrap();
    care.session = await CL.session();
    if (care.session) {
      care.profile = await CL.profile();
      if (!care.profile || care.profile.role !== (isDoctor() ? 'doctor' : 'patient')) { await CL.signOut(); care.session = null; care.profile = null; }
    }
    if (care.session) { CL.subscribe(careOnEvent); await careRefresh(); if (!isDoctor()) careSync(fresh); }
  } catch (e) { console.warn('careInit', e); }
  care.ready = true;
  if (isDoctor() && !care.session && state.onboarded) { state.onboarded = false; save(); }
  render();
}
function careOnEvent(ev) {
  const me = care.session && care.session.userId, r = ev.row;
  if (ev.table === 'messages' && r && r.sender_id !== me) {
    if (ui.chatLink === r.link_id && $('#chat')) { if (!care.thread.msgs.some(m => m.id === r.id)) care.thread.msgs.push(r); CL.markRead(r.link_id); renderThread(); }
    else {
      care.unread[r.link_id] = (care.unread[r.link_id] || 0) + 1;
      const who = isDoctor() ? ((care.overview.find(o => o.link_id === r.link_id) || {}).full_name || tt('Hasta', 'Patient')) : docName((care.links.find(l => l.id === r.link_id) || {}).doctor);
      notifyUser(who, r.body.slice(0, 90), 'msg-' + r.link_id);
    }
  }
  if (ev.table === 'alerts' && isDoctor() && ev.type === 'INSERT' && r && !r.ack_at && r.doctor_id === me) {
    const o = care.overview.find(x => x.patient_id === r.patient_id) || {};
    notifyUser(o.full_name || tt('Hasta', 'Patient'), `${r.kind === 'high' ? tt('Yüksek', 'High') : tt('Düşük', 'Low')} ${sLabel(r.slot).toLocaleLowerCase(LOCALE())}: ${GU(r.value_mgdl)}`, 'alert-' + r.id);
  }
  if (syncOn() && !(r && r.patient_id && r.patient_id !== me)) syncSoon();
  careRefreshSoon();
}
let syncTimer = null;
function syncSoon() { clearTimeout(syncTimer); syncTimer = setTimeout(careSync, 400); }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && care.session) { careRefreshSoon(100); if (!isDoctor()) careSync(); } });
setInterval(() => { if (document.visibilityState === 'visible' && care.session) { careRefresh(); if (syncOn()) careSync(); } }, 60000);

async function loadPatient(pid, quiet) {
  try { care.pdata[pid] = await CL.patientData(pid, dkey(addDays(today(), -60))); }
  catch (e) { if (!quiet) toast(cErr(e)); }
  if (!quiet) render();
}

/* ---------------- Mesajlaşma ---------------- */
function bubbles() {
  const me = care.session && care.session.userId;
  if (!care.thread.msgs.length) return `<div class="chat-empty">${icon('chat')}<div>${tt('Henüz mesaj yok.', 'No messages yet.')}</div></div>`;
  let last = '';
  return care.thread.msgs.map(m => {
    const d = new Date(m.created_at), k = dkey(d), mine = m.sender_id === me;
    const sep = k !== last ? `<div class="chat-day">${dayTime(k)}</div>` : ''; last = k;
    return `${sep}<div class="bubble ${mine ? 'me' : 'them'}"><div>${esc(m.body).replace(/\n/g, '<br>')}</div><span>${pad(d.getHours())}:${pad(d.getMinutes())}${mine && m.read_at ? ' ✓✓' : ''}</span></div>`;
  }).join('');
}
function renderThread() {
  const el = $('#chat'); if (!el) return;
  el.innerHTML = bubbles();
  el.scrollTop = el.scrollHeight;
}
async function openThread(linkId) {
  ui.chatLink = linkId; care.thread = { linkId, msgs: [] };
  try {
    care.thread.msgs = await CL.messages(linkId) || [];
    if (care.unread[linkId]) { await CL.markRead(linkId); care.unread[linkId] = 0; const o = care.overview.find(x => x.link_id === linkId); if (o) o.unread = 0; updateBadges(); if (isDoctor()) { const b = document.querySelector('[data-act="d-sub"][data-v="chat"]'); if (b) b.lastChild.textContent = tt('Mesaj', 'Chat'); } }
  } catch (e) { toast(cErr(e)); }
  renderThread();
}
const QUICK = () => [tt('Değerleriniz hedefte, aynen devam edin.', 'Your readings are on target, keep it up.'), tt('Lütfen en kısa sürede kontrole gelin.', 'Please come in for a check-up soon.'), tt('Tokluk değerleriniz yüksek; diyetisyenimizle görüşelim.', 'Your after-meal readings are high; let’s involve our dietitian.'), tt('Ölçümleri düzenli girmeye devam edin.', 'Please keep logging your readings regularly.')];
function chatBox(link, canSend, quick) {
  return `<div class="chat" id="chat"><div class="chat-empty">${tt('Yükleniyor…', 'Loading…')}</div></div>
    ${canSend ? `${quick ? `<div class="quick">${QUICK().map((q, i) => `<button class="chip" data-act="c-quick" data-v="${i}">${esc(q)}</button>`).join('')}</div>` : ''}
    <form id="chat-form" class="chat-form" data-link="${esc(link.id || link.link_id)}" autocomplete="off"><textarea id="chat-in" rows="1" maxlength="2000" placeholder="${tt('Mesaj yazın', 'Write a message')}"></textarea><button class="send" type="submit" aria-label="${tt('Gönder', 'Send')}">${icon('send')}</button></form>`
    : `<div class="alert info">${icon('lock')}<div class="alert-body">${tt('Mesajlaşma kapalı. Hasta bu hekim için mesaj iznini kapatmış.', 'Messaging is off. The patient has turned off messages for this doctor.')}</div></div>`}`;
}
function patientChatSheet(linkId) {
  const l = care.links.find(x => x.id === linkId); if (!l) return;
  openSheet(`${sheetHead(docName(l.doctor), l.doctor.institution || '')}${chatBox(l, l.status === 'active' && l.allow_messages, false)}
    <p class="muted small" style="margin:8px 4px 0">${tt('Acil durumlarda mesaj beklemeyin; 112’yi arayın.', 'In an emergency do not wait for a reply; call your local emergency number.')}</p>`);
  ui.chatLink = linkId; openThread(linkId);
}
async function sendChat(form) {
  const ta = $('#chat-in'), body = ta.value.trim(), linkId = form.dataset.link;
  if (!body) return;
  ta.value = ''; ta.style.height = '';
  try { const m = await CL.sendMessage(linkId, body); if (m && !care.thread.msgs.some(x => x.id === m.id)) care.thread.msgs.push(m); renderThread(); }
  catch (e) { ta.value = body; toast(cErr(e)); }
}

/* ---------------- Hasta: Hekimim ---------------- */
function careProfileSection() {
  const head = `<div class="section-title">${tt('Hekimim', 'My doctor')}</div>`;
  const syncCard = `<div class="section-title">${tt('Site ve telefon', 'Website and phone')}</div><div class="card care-intro">
    <div class="row" style="align-items:flex-start"><div class="li-icon big">${icon('chart')}</div><div class="grow"><div class="card-title">${tt('Cihazlarımı eşitle', 'Sync my devices')}</div>
    <div class="muted small">${tt('Sitede girdiğiniz değer telefonda, telefonda girdiğiniz değer sitede görünür. İkisinde de aynı hesapla girin.', 'Values you enter on the website appear on your phone and the other way round. Sign in to the same account on both.')}</div></div></div>
    <button class="btn tonal block" style="margin-top:12px" data-act="c-sync">${tt('Eşitlemeyi aç', 'Turn on sync')}</button></div>`;
  if (!care.session) return `${syncCard}${head}<div class="card care-intro">
    <div class="row" style="align-items:flex-start"><div class="li-icon big">${icon('stethoscope')}</div><div class="grow"><div class="card-title">${tt('Hekiminizle paylaşın', 'Share with your doctor')}</div>
    <div class="muted small">${tt('Hekiminiz şeker değerlerinizi ve öğünlerinizi görebilir, size mesaj atabilir; çok yüksek ya da çok düşük bir değerde ona otomatik uyarı gider. Neyi paylaşacağınıza siz karar verirsiniz ve istediğiniz an kapatabilirsiniz.', 'Your doctor can see your readings and meals and message you, and gets an automatic alert for very high or very low values. You decide what to share and can turn it off at any time.')}</div></div></div>
    <button class="btn block" style="margin-top:12px" data-act="c-add">${icon('plus', 'sm')} ${tt('Hekimimi ekle', 'Add my doctor')}</button></div>`;
  const ls = activeLinks();
  const permRow = (l, k, ic, title, sub) => `<div class="li"><div class="li-icon">${icon(ic, 'sm')}</div><div class="li-text"><div class="li-title">${title}</div><div class="li-sub">${sub}</div></div>${sw('c-perm', l[k], `data-id="${l.id}" data-k="${k}"`)}</div>`;
  const cards = ls.map(l => `<div class="list care-link">
    <div class="li"><div class="avatar">${initial(l.doctor.full_name)}</div><div class="li-text"><div class="li-title"><b>${esc(docName(l.doctor))}</b></div><div class="li-sub">${esc(l.doctor.institution || '')}</div></div>
      ${l.allow_messages ? `<button class="icon-btn badge-wrap" data-act="c-chat" data-v="${l.id}" aria-label="${tt('Mesajlar', 'Messages')}">${icon('chat')}${care.unread[l.id] ? `<i class="nbadge">${care.unread[l.id]}</i>` : ''}</button>` : ''}</div>
    ${permRow(l, 'share_glucose', 'drop', tt('Şeker değerlerim', 'My blood sugar'), tt(`Uyarı: ≥${GU(l.high_threshold)} ya da <${GU(l.low_threshold)}`, `Alert: ≥${GU(l.high_threshold)} or <${GU(l.low_threshold)}`))}
    ${permRow(l, 'share_food', 'food', tt('Öğünlerim', 'My meals'), tt('Kaydettiğiniz tabaklar ve karbonhidrat', 'Saved plates and carbohydrates'))}
    ${permRow(l, 'allow_messages', 'chat', tt('Mesajlaşma', 'Messaging'), tt('Hekiminiz size yazabilir, siz de ona', 'You and your doctor can write to each other'))}
    <button class="li" data-act="c-unlink" data-v="${l.id}"><div class="li-text"><div class="li-title" style="color:var(--low)">${tt('Bu hekimle paylaşımı bitir', 'Stop sharing with this doctor')}</div></div></button>
  </div>`).join('');
  const c = cloudState();
  return `${head}${cards || `<div class="card"><div class="muted">${tt('Şu an hiçbir hekimle paylaşım yapmıyorsunuz.', 'You are not sharing with any doctor right now.')}</div></div>`}
  <div class="list">
    <div class="li"><div class="li-text"><div class="li-title">${tt('Cihazlarımı eşitle', 'Sync my devices')}</div><div class="li-sub">${tt('Site ve telefon aynı kayıtları gösterir', 'Website and phone show the same records')}</div></div>${sw('c-sync', syncOn())}</div>
    <button class="li" data-act="c-code"><div class="li-icon">${icon('plus', 'sm')}</div><div class="li-text"><div class="li-title" style="color:var(--primary)">${ls.length ? tt('Başka bir hekim ekle', 'Add another doctor') : tt('Hekimimi ekle', 'Add my doctor')}</div></div></button>
    <div class="li"><div class="li-icon">${icon('user', 'sm')}</div><div class="li-text"><div class="li-title">${esc(care.session.email)}</div><div class="li-sub">${c.err === 'network' ? tt('Çevrim dışı · bağlantı gelince gönderilecek', 'Offline · will send when back online') : c.lastSync ? tt(`Son eşitleme ${relTime(c.lastSync)}`, `Last synced ${relTime(c.lastSync)}`) : tt('Hesap', 'Account')}</div></div><button class="btn text" data-act="c-signout">${tt('Çıkış', 'Sign out')}</button></div>
    <button class="li" data-act="c-delacc"><div class="li-icon danger">${icon('trash', 'sm')}</div><div class="li-text"><div class="li-title" style="color:var(--low)">${tt('Hesabımı ve sunucudaki verilerimi sil', 'Delete my account and server data')}</div><div class="li-sub">${tt('Telefondaki kayıtlarınız kalır', 'Records on this phone are kept')}</div></div></button>
  </div>`;
}
function careBanner() {
  if (isDoctor() || !care.session) return '';
  const l = activeLinks().find(x => care.unread[x.id]);
  if (!l) return '';
  return `<button class="alert info care-banner" data-act="c-chat" data-v="${l.id}">${icon('chat')}<div class="alert-body"><b>${tt(`${docName(l.doctor)} size yazdı`, `${docName(l.doctor)} sent you a message`)}</b>${tt(`${care.unread[l.id]} okunmamış mesaj · okumak için dokunun`, `${care.unread[l.id]} unread · tap to read`)}</div></button>`;
}
// Hesap sayfası (gebe ve hekim için ortak alanlar)
function authFields(a) {
  return `<label class="field"><span>${tt('E-posta', 'Email')}</span><input class="input" id="au-email" type="email" autocomplete="email" inputmode="email" value="${esc(a.email || '')}" required></label>
    <label class="field"><span>${tt('Şifre', 'Password')}</span><input class="input" id="au-pw" type="password" autocomplete="${a.mode === 'up' ? 'new-password' : 'current-password'}" minlength="6" required></label>
    ${a.err ? `<div class="alert low">${icon('alert')}<div class="alert-body">${esc(a.err)}</div></div>` : ''}
    ${a.info ? `<div class="alert ok">${icon('check')}<div class="alert-body">${esc(a.info)}</div></div>` : ''}`;
}
function accountSheet() {
  const a = ui.auth = ui.auth || { mode: 'up' };
  updateSheet(`${sheetHead(tt('Hesap', 'Account'), a.sync ? tt('Site ve telefonda aynı hesapla girin', 'Use the same account on the website and phone') : tt('Paylaşım için bir hesap gerekir', 'Sharing needs an account'))}
    <p class="muted small" style="margin-top:0">${a.sync ? tt('Bir cihazda girdiğiniz değer, aynı hesapla açtığınız diğer cihazda da görünür.', 'A value you enter on one device also appears on the other device signed in to the same account.') : tt('Hesap, seçtiğiniz hekimle paylaşım içindir. Eşitlemeyi açmadıkça paylaşmadığınız hiçbir veri telefonunuzdan çıkmaz.', 'The account is used to share with the doctor you choose. Unless you turn on sync, nothing you do not share leaves your phone.')}</p>
    ${seg('au-mode', [['up', tt('Hesap oluştur', 'Create account')], ['in', tt('Giriş yap', 'Sign in')]], a.mode)}
    <form id="pt-auth" style="margin-top:12px">${authFields(a)}
      ${a.sync ? `<label class="check"><input type="checkbox" id="au-sync" required ${a.busy || a.err || a.info ? 'checked' : ''}><span>${tt('Ölçüm, öğün ve profil bilgilerimin cihazlarım arasında eşitlenmesi için şifreli bağlantıyla sunucuya kaydedilmesine <b>açık rıza</b> veriyorum.', 'I give my <b>explicit consent</b> for my readings, meals and profile to be saved to the server over an encrypted connection so that my devices stay in sync.')}</span></label>` : ''}
      <button class="btn block" type="submit" ${a.busy ? 'disabled' : ''}>${a.busy ? tt('Bekleyin…', 'Please wait…') : a.mode === 'up' ? tt('Hesap oluştur ve devam et', 'Create account and continue') : tt('Giriş yap', 'Sign in')}</button>
      ${a.mode === 'in' ? `<button type="button" class="btn text block" data-act="au-forgot">${tt('Şifremi unuttum', 'Forgot password')}</button>` : ''}
    </form>${CL.mode === 'demo' ? demoNote(false) : ''}`);
}
function demoNote(doctor) {
  return `<div class="alert info demo-note">${icon('info')}<div class="alert-body"><b>${tt('Deneme modu', 'Demo mode')}</b>${tt('Sunucu henüz bağlı değil; hesaplar ve mesajlar yalnızca bu cihazda tutulur.', 'No server is connected yet; accounts and messages are kept on this device only.')}
    ${doctor ? `<br>${tt('Tanıtım hekimi', 'Demo doctor')}: <b>${CL.demoDoctor.email}</b> / <b>${CL.demoDoctor.password}</b><br><button class="btn tonal" style="margin-top:8px" data-act="d-demo-login">${icon('stethoscope', 'sm')} ${tt('Tanıtım hekimi olarak gir', 'Sign in as the demo doctor')}</button>`
      : `<br>${tt('Tanıtım hekiminin kodu', 'Demo doctor’s code')}: <b>${CL.demoDoctor.code}</b>`}</div></div>`;
}
function codeSheet() {
  const c = ui.code = ui.code || { step: 1, perms: { glucose: true, food: true, messages: true }, consent: false };
  if (c.step === 1) return updateSheet(`${sheetHead(tt('Hekimimi ekle', 'Add my doctor'))}
    <p class="muted small" style="margin-top:0">${tt('Hekiminizin size verdiği 6 karakterli kodu girin. Kodu hekiminiz kendi uygulamasında Profil bölümünde görür.', 'Enter the 6-character code your doctor gave you. Doctors find it under Profile in their app.')}</p>
    <form id="code-form"><label class="field"><span>${tt('Hekim kodu', 'Doctor code')}</span><input class="input code-input" id="code-in" maxlength="6" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="TB4K7Q" value="${esc(c.code || '')}" required></label>
    ${c.err ? `<div class="alert low">${icon('alert')}<div class="alert-body">${esc(c.err)}</div></div>` : ''}
    <button class="btn block" type="submit" ${c.busy ? 'disabled' : ''}>${c.busy ? tt('Aranıyor…', 'Searching…') : tt('Hekimi bul', 'Find doctor')}</button></form>${CL.mode === 'demo' ? demoNote(false) : ''}`);
  const d = c.doctor, chk = (k, t, s) => `<label class="check perm"><input type="checkbox" data-change="code-perm" data-k="${k}" ${c.perms[k] ? 'checked' : ''}><span><b>${t}</b><small>${s}</small></span></label>`;
  updateSheet(`${sheetHead(tt('Neyi paylaşalım?', 'What to share?'))}
    <div class="doc-card"><div class="avatar">${initial(d.full_name)}</div><div><b>${esc(docName(d))}</b><div class="muted small">${esc(d.institution || '')}</div></div></div>
    ${chk('glucose', tt('Şeker değerlerim', 'My blood sugar'), tt(`Ölçümler ve notlar. ${GU(DEF_HIGH)} ve üstü ya da ${GU(DEF_LOW)} altı bir değerde hekiminize otomatik uyarı gider; eşikleri hekiminiz değiştirebilir.`, `Readings and notes. Your doctor gets an automatic alert at ${GU(DEF_HIGH)} or above, or below ${GU(DEF_LOW)}; your doctor can change these limits.`))}
    ${chk('food', tt('Öğünlerim', 'My meals'), tt('Beslenme bölümünde kaydettiğiniz tabaklar', 'Plates you save in the Food tab'))}
    ${chk('messages', tt('Mesajlaşma', 'Messaging'), tt('Hekiminizle yazışabilirsiniz', 'You and your doctor can write to each other'))}
    <label class="check"><input type="checkbox" data-change="code-consent" ${c.consent ? 'checked' : ''}><span>${tt('Seçtiğim verilerimin, yalnızca bu hekimin görmesi için şifreli bağlantıyla sunucuya aktarılmasına <b>açık rıza</b> veriyorum. İzinleri ve paylaşımı istediğim an kapatabilirim.', 'I give my <b>explicit consent</b> for the data I selected to be sent over an encrypted connection to the server, to be seen only by this doctor. I can change or stop sharing at any time.')}</span></label>
    ${c.err ? `<div class="alert low">${icon('alert')}<div class="alert-body">${esc(c.err)}</div></div>` : ''}
    <div class="btn-row"><button class="btn text" data-act="code-back">${tt('Geri', 'Back')}</button><button class="btn" data-act="code-link" ${c.consent && !c.busy ? '' : 'disabled'}>${c.busy ? tt('Bağlanıyor…', 'Connecting…') : tt('Bağlan ve paylaş', 'Connect and share')}</button></div>`);
}
async function patientAuth(form) {
  const a = ui.auth, email = $('#au-email').value.trim(), pw = $('#au-pw').value;
  a.email = email; a.err = ''; a.info = ''; a.busy = true; accountSheet();
  try {
    const r = a.mode === 'up' ? await CL.signUp(email, pw) : await CL.signIn(email, pw);
    if (r && r.needsConfirm) { a.busy = false; a.mode = 'in'; a.info = tt('Onay e-postası gönderildi. Bağlantıya tıkladıktan sonra buradan giriş yapın.', 'We sent a confirmation email. Click the link, then sign in here.'); return accountSheet(); }
    const ses = await CL.session(), c = cloudState();
    if (c.uid && c.uid !== ses.userId && (Object.keys(state.readings).some(k => Object.keys(state.readings[k] || {}).length) || localMeals().length)) { await CL.signOut(); throw new CloudError('other_account'); }
    if (c.uid !== ses.userId) c.joined = false;
    c.uid = ses.userId;
    const had = await CL.profile();
    care.profile = await CL.ensureProfile('patient', had ? {} : profileRow());
    care.session = ses;
    if (a.sync) { state.cloudSync = true; state.syncConsent = { date: fmtFull(today()), version: '1.0', lang: L() }; }
    save();
    CL.subscribe(careOnEvent);
    await careRefresh();
    ui.auth = null; ui.code = null;
    if (a.sync || activeLinks().length) { closeSheet(); render(); careSync(true); toast(tt('Giriş yapıldı', 'Signed in')); }
    else codeSheet();
  } catch (e) {
    if (e.code === 'wrong_role') await CL.signOut().catch(() => { });
    a.busy = false; a.err = cErr(e); accountSheet();
  }
}

/* ---------------- E-postadaki bağlantıyla dönüş: yeni şifre / hesap onayı ---------------- */
async function openLink() {
  const l = window.CloudLink; window.CloudLink = null;
  if (!l || CL.mode !== 'server') return;
  if (l.type === 'error') { ui.link = { step: 'expired' }; return render(); }
  if (l.type !== 'recovery') { ui.link = { step: 'confirmed' }; return render(); }
  ui.link = { step: 'wait' }; render();
  try { const rec = await CL.openRecovery(l); ui.link = { step: 'form', rec, email: rec.email }; }
  catch (e) { ui.link = { step: e.code === 'network' ? 'network' : 'expired', raw: l }; }
  render();
}
function drawLink(app) {
  const k = ui.link, key = ['link', k.step, k.err || '', k.busy ? 1 : 0, L()].join('|');
  if (app.dataset.tab === key) return; // arka plandaki çizimler yazılan şifreyi silmesin
  const old = ['#np-1', '#np-2'].map(s => ($(s) || {}).value || '');
  app.dataset.tab = key; app.innerHTML = viewLink(k);
  ['#np-1', '#np-2'].forEach((s, i) => { if ($(s)) $(s).value = old[i]; });
}
function viewLink(k) {
  const alert = (cls, ic, msg) => `<div class="alert ${cls}" role="alert">${icon(ic)}<div class="alert-body">${esc(msg)}</div></div>`;
  const go = `<button class="btn block" data-act="link-close">${tt('Uygulamayı aç', 'Open the app')}</button>`;
  const back = tt('Telefon uygulamasını kullanıyorsanız oraya dönün.', 'If you use the phone app, go back to it.');
  const body = {
    wait: () => `<h1>${tt('Bağlantı kontrol ediliyor…', 'Checking your link…')}</h1>`,
    form: () => `<h1>${tt('Yeni şifre belirleyin', 'Choose a new password')}</h1><p class="lead">${esc(k.email || '')}</p>
      <form id="np-form">
        <label class="field"><span>${tt('Yeni şifre (en az 6 karakter)', 'New password (at least 6 characters)')}</span><input class="input" id="np-1" type="password" autocomplete="new-password" minlength="6" required></label>
        <label class="field"><span>${tt('Yeni şifre (tekrar)', 'Repeat new password')}</span><input class="input" id="np-2" type="password" autocomplete="new-password" minlength="6" required></label>
        ${k.err ? alert('low', 'alert', k.err) : ''}
        <button class="btn block" type="submit" ${k.busy ? 'disabled' : ''}>${k.busy ? tt('Bekleyin…', 'Please wait…') : tt('Şifreyi değiştir', 'Change password')}</button>
      </form>`,
    done: () => `<h1>${tt('Şifreniz değişti', 'Your password has been changed')}</h1><p class="lead">${tt('Artık yeni şifrenizle giriş yapın.', 'Sign in with your new password from now on.')} ${back}</p>${go}`,
    confirmed: () => `<h1>${tt('E-postanız onaylandı', 'Your email is confirmed')}</h1><p class="lead">${tt('Şimdi e-posta ve şifrenizle giriş yapabilirsiniz.', 'You can now sign in with your email and password.')} ${back}</p>${go}`,
    network: () => `<h1>${tt('Bağlantı kurulamadı', 'Could not connect')}</h1><p class="lead">${esc(cErr({ code: 'network' }))}</p><button class="btn block" data-act="link-retry">${tt('Tekrar dene', 'Try again')}</button>`,
    expired: () => `<h1>${tt('Bağlantı geçersiz', 'This link does not work')}</h1><p class="lead">${esc(cErr({ code: 'link_expired' }))} ${tt('Giriş ekranında “Şifremi unuttum”a dokunarak yeni bir bağlantı isteyin.', 'Tap “Forgot password” on the sign-in screen to get a new one.')}</p>${go}`,
  }[k.step]();
  return `<div class="ob"><div class="ob-body"><div class="ob-top"><span class="ob-brand">${icon('drop', 'sm')} ${brand()}</span><div class="ob-lang">${seg('lang', [['tr', 'TR'], ['en', 'EN']], L())}</div></div>${body}</div></div>`;
}
async function saveNewPassword() {
  const k = ui.link, p1 = $('#np-1').value, p2 = $('#np-2').value;
  if (!k || k.busy) return;
  k.err = p1.length < 6 ? cErr({ code: 'weak_password' }) : p1 !== p2 ? tt('İki şifre aynı değil.', 'The two passwords do not match.') : '';
  if (k.err) return render();
  k.busy = true; render();
  try { await k.rec.save(p1); ui.link = { step: 'done' }; }
  catch (e) { if (e.code === 'link_expired') ui.link = { step: 'expired' }; else { k.busy = false; k.err = cErr(e); } }
  render();
}

/* ---------------- Hekim girişi ---------------- */
const TITLES = () => EN() ? ['Dr', 'Prof. Dr', 'Assoc. Prof. Dr', 'Asst. Prof. Dr', 'Specialist Dr', 'Dietitian', 'Midwife', 'Nurse'] : ['Op. Dr.', 'Uzm. Dr.', 'Prof. Dr.', 'Doç. Dr.', 'Dr. Öğr. Üyesi', 'Dr.', 'Dyt.', 'Ebe', 'Hemşire'];
function viewDoctorAuth() {
  const a = ui.auth = ui.auth || { mode: 'in' };
  return `<div class="ob"><div class="ob-body">
    <div class="ob-top"><span class="ob-brand">${icon('stethoscope', 'sm')} ${brand()} · ${tt('Hekim', 'Clinician')}</span><div class="ob-lang">${seg('lang', [['tr', 'TR'], ['en', 'EN']], L())}</div></div>
    <div class="ob-art doc-art">${docArt()}</div>
    <h1>${tt('Hastalarınızı tek ekrandan izleyin', 'Follow your patients from one screen')}</h1>
    <p class="lead">${tt('Sizi hekimi olarak seçen gebelerin izin verdiği şeker ve beslenme kayıtlarını görün, mesajlaşın, çok yüksek ya da düşük değerlerde anında uyarı alın.', 'See the readings and meals your patients choose to share, message them, and get instant alerts for very high or low values.')}</p>
    ${seg('au-mode', [['in', tt('Giriş yap', 'Sign in')], ['up', tt('Hesap oluştur', 'Create account')]], a.mode)}
    <form id="doc-auth" style="margin-top:14px">
      ${a.mode === 'up' ? `<div class="row"><label class="field" style="flex:0 0 40%"><span>${tt('Unvan', 'Title')}</span><select class="input" id="au-title">${TITLES().map(t => `<option ${t === a.title ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
        <label class="field grow"><span>${tt('Ad soyad', 'Full name')}</span><input class="input" id="au-name" autocomplete="name" value="${esc(a.name || '')}" required></label></div>
        <label class="field"><span>${tt('Kurum', 'Hospital / clinic')}</span><input class="input" id="au-inst" value="${esc(a.inst || '')}" placeholder="${tt('ör. Torbalı Devlet Hastanesi', 'e.g. City Hospital')}"></label>` : ''}
      ${authFields(a)}
      <button class="btn block" type="submit" ${a.busy ? 'disabled' : ''}>${a.busy ? tt('Bekleyin…', 'Please wait…') : a.mode === 'up' ? tt('Hesap oluştur', 'Create account') : tt('Giriş yap', 'Sign in')}</button>
      ${a.mode === 'in' ? `<button type="button" class="btn text block" data-act="au-forgot">${tt('Şifremi unuttum', 'Forgot password')}</button>` : `<p class="muted small">${tt('Hesap oluşturarak, hastalarınızın sizinle paylaştığı sağlık verilerini yalnızca tedavi ve izlem amacıyla kullanacağınızı ve mesleki gizlilik kurallarına uyacağınızı kabul edersiniz.', 'By creating an account you agree to use the health data your patients share only for their care and to follow professional confidentiality rules.')}</p>`}
    </form>
    ${CL.mode === 'demo' ? demoNote(true) : ''}
    </div><button class="btn text block" data-act="d-back-patient">${tt('Gebe uygulamasına dön', 'Back to the patient app')}</button></div>`;
}
function docArt() {
  return `<svg viewBox="0 0 320 170" aria-hidden="true"><rect x="40" y="18" width="240" height="140" rx="18" fill="${IC.blob2}"/>
    ${[0, 1, 2].map(i => `<g transform="translate(62 ${36 + i * 40})"><rect width="196" height="30" rx="10" fill="#fff"/><circle cx="16" cy="15" r="9" fill="${['#80CBC4', '#FFCC80', '#B39DDB'][i]}"/><rect x="32" y="8" width="${[70, 90, 60][i]}" height="6" rx="3" fill="#CFD8DC"/><rect x="32" y="18" width="${[44, 52, 38][i]}" height="5" rx="2.5" fill="#E0E0E0"/><rect x="150" y="8" width="34" height="14" rx="7" fill="${[IC.ok, IC.high, IC.ok][i]}" opacity=".85"/></g>`).join('')}
    <circle cx="262" cy="34" r="16" fill="${IC.heart}"/><path d="M262 26v9M262 39v.5" stroke="#fff" stroke-width="3" stroke-linecap="round"/></svg>`;
}
async function doctorAuth() {
  const a = ui.auth;
  a.email = $('#au-email').value.trim();
  if (a.mode === 'up') { a.title = $('#au-title').value; a.name = $('#au-name').value.trim(); a.inst = $('#au-inst').value.trim(); if (!a.name) { a.err = tt('Ad soyad gerekli.', 'Full name is required.'); return render(); } }
  const pw = $('#au-pw').value;
  a.err = ''; a.info = ''; a.busy = true; render();
  try {
    const r = a.mode === 'up' ? await CL.signUp(a.email, pw) : await CL.signIn(a.email, pw);
    if (r && r.needsConfirm) { a.busy = false; a.mode = 'in'; a.info = tt('Onay e-postası gönderildi. Bağlantıya tıkladıktan sonra giriş yapın.', 'We sent a confirmation email. Click the link, then sign in.'); return render(); }
    await doctorStart(a.mode === 'up' ? { full_name: a.name, title: a.title, institution: a.inst, lang: L() } : null);
  } catch (e) {
    if (e.code === 'wrong_role') await CL.signOut().catch(() => { });
    a.busy = false; a.err = cErr(e); render();
  }
}
async function doctorStart(fields) {
  care.session = await CL.session();
  care.profile = await CL.ensureProfile('doctor', fields || {});
  state.role = 'doctor'; state.onboarded = true; state.doctorProfile = { name: care.profile.full_name, title: care.profile.title, code: care.profile.doctor_code };
  save(); ui.auth = null; ui.tab = 'patients'; ui.dPatient = null;
  Native.post('setReminders', { reminders: [], requestPermission: true, lang: L() });
  CL.subscribe(careOnEvent);
  await careRefresh();
  toast(tt(`Hoş geldiniz, ${docName(care.profile)}`, `Welcome, ${docName(care.profile)}`));
}
async function leaveDoctor() {
  if (!(await confirmDialog(tt('Gebe uygulamasına dön', 'Switch to patient app'), tt('Hekim hesabınızdan çıkış yapılacak. Tekrar girmek için e-posta ve şifreniz gerekir.', 'You will be signed out of your clinician account. You will need your email and password to come back.'), tt('Çıkış yap', 'Sign out')))) return;
  try { await CL.signOut(); } catch (e) { }
  care.session = null; care.profile = null; care.overview = []; care.alerts = []; care.pdata = {}; care.unread = {};
  state.role = 'patient'; state.onboarded = !!state.patientOnboarded; delete state.doctorProfile;
  ui.tab = 'today'; ui.ob = 0; ui.dPatient = null; save(); render(); syncReminders(false);
}

/* ---------------- Hekim: görünümler ---------------- */
const DTABS = () => [
  { id: 'patients', label: tt('Hastalar', 'Patients'), icon: 'users' },
  { id: 'alerts', label: tt('Uyarılar', 'Alerts'), icon: 'bell', badge: 'alerts' },
  { id: 'inbox', label: tt('Mesajlar', 'Messages'), icon: 'chat', badge: 'unread' },
  { id: 'dprofile', label: tt('Profil', 'Profile'), icon: 'user' },
];
function codeCard() {
  const code = (care.profile && care.profile.doctor_code) || (state.doctorProfile || {}).code || '——————';
  return `<div class="card tonal code-card"><div class="small" style="opacity:.8">${tt('Hekim kodunuz', 'Your doctor code')}</div><div class="code">${esc(code)}</div>
    <div class="small">${tt('Hastanız uygulamada Profil → Hekimim → “Hekimimi ekle” bölümüne bu kodu girer. Neyi paylaşacağına hasta karar verir.', 'Your patient enters this code in the app under Profile → My doctor → “Add my doctor”. The patient decides what to share.')}</div>
    <div class="btn-row"><button class="btn outline" data-act="d-code-copy">${icon('copy', 'sm')} ${tt('Kopyala', 'Copy')}</button><button class="btn" data-act="d-code-share">${icon('share', 'sm')} ${tt('Paylaş', 'Share')}</button></div></div>`;
}
const codeShareText = () => tt(`${brand()} uygulamasında beni hekiminiz olarak eklemek için: Profil → Hekimim → Hekimimi ekle bölümüne şu kodu girin: ${care.profile.doctor_code}`, `To add me as your doctor in ${brand()}: go to Profile → My doctor → Add my doctor and enter this code: ${care.profile.doctor_code}`);
function lastBadge(o) {
  if (o.last_value == null) return '';
  const st = o.last_value >= o.high_threshold || o.last_value < o.low_threshold ? 'low' : statusOf(o.last_slot, { v: o.last_value, mode: '1h' });
  return `<span class="badge bg-${st}">${GU(o.last_value)}</span>`;
}
function patientRow(o) {
  const ga = gaOf(o.due_date, o.birth_date);
  const meta = [ga ? gaText(ga) : (o.birth_date ? tt('Doğum yaptı', 'Delivered') : ''), o.share_glucose ? tt(`7 günde ${o.n7} ölçüm`, `${o.n7} readings in 7 d`) : tt('Şeker paylaşımı kapalı', 'Glucose sharing off')].filter(Boolean).join(' · ');
  const flags = [o.high7 ? `<span class="st-high">${tt(`${o.high7} yüksek`, `${o.high7} high`)}</span>` : '', o.low7 ? `<span class="st-low">${tt(`${o.low7} düşük`, `${o.low7} low`)}</span>` : ''].filter(Boolean).join(' · ');
  return `<button class="li pt-row" data-act="d-open" data-v="${o.patient_id}"><div class="avatar${o.open_alerts ? ' warn' : ''}">${initial(o.full_name)}</div>
    <div class="li-text"><div class="li-title">${esc(o.full_name || tt('İsimsiz', 'No name'))}</div><div class="li-sub">${meta}</div>
    ${o.last_value != null ? `<div class="li-sub pt-last">${lastBadge(o)} ${sLabel(o.last_slot)} · ${dayTime(o.last_day, o.last_time)}${flags ? ` · ${flags}` : ''}</div>` : ''}</div>
    <div class="li-end">${o.open_alerts ? `<span class="badge bg-low">${icon('alert', 'sm')}${o.open_alerts}</span>` : ''}${o.unread ? `<span class="badge bg-info">${icon('chat', 'sm')}${o.unread}</span>` : ''}${icon('right', 'sm')}</div></button>`;
}
function viewPatients() {
  if (ui.dPatient) return viewPatientDetail();
  const q = (ui.dSearch || '').trim().toLocaleLowerCase(LOCALE());
  const all = care.overview, rows = all.filter(o => !q || (o.full_name || '').toLocaleLowerCase(LOCALE()).includes(q))
    .sort((a, b) => (b.open_alerts - a.open_alerts) || (b.unread - a.unread) || (b.high7 - a.high7) || (a.full_name || '').localeCompare(b.full_name || '', LOCALE()));
  const withHigh = all.filter(o => o.high7 || o.low7).length;
  return {
    title: tt('Hastalar', 'Patients'),
    actions: `<button class="icon-btn" data-act="d-refresh" aria-label="${tt('Yenile', 'Refresh')}">${icon('replay')}</button>`,
    html: !care.ready ? `<div class="card"><div class="muted">${tt('Yükleniyor…', 'Loading…')}</div></div>` : !all.length ? `${codeCard()}<div class="card"><div class="card-title">${tt('Henüz hastanız yok', 'No patients yet')}</div><div class="muted small">${tt('Bir gebe kodunuzu girip sizinle paylaşmayı açtığında burada görünecek. Yüksek ya da düşük bir değer girdiğinde Uyarılar sekmesine ve telefonunuza bildirim gelir.', 'Patients appear here once they enter your code and turn on sharing. When one logs a very high or low value you get a notification and it shows under Alerts.')}</div></div>` : `
    <div class="stat-grid">
      <div class="stat"><div class="k">${tt('Hasta', 'Patients')}</div><div class="v">${all.length}</div></div>
      <div class="stat"><div class="k">${tt('Açık uyarı', 'Open alerts')}</div><div class="v ${openAlertCount() ? 'st-low' : ''}">${openAlertCount()}</div></div>
      <div class="stat"><div class="k">${tt('Okunmamış mesaj', 'Unread messages')}</div><div class="v">${unreadTotal()}</div></div>
      <div class="stat"><div class="k">${tt('7 günde eşik dışı', 'Out of range, 7 d')}</div><div class="v ${withHigh ? 'st-high' : ''}">${withHigh}<small> ${tt('hasta', 'patients')}</small></div></div>
    </div>
    <label class="search">${icon('search', 'sm')}<input class="input" id="d-search" type="search" placeholder="${tt('Hasta ara', 'Search patients')}" value="${esc(ui.dSearch || '')}"></label>
    <div class="list" id="pt-list">${rows.map(patientRow).join('') || `<div class="li"><div class="muted">${tt('Eşleşen hasta yok', 'No matching patients')}</div></div>`}</div>`,
  };
}
function patientState(pd) {
  const readings = {}, p = (pd && pd.profile) || {};
  ((pd && pd.readings) || []).forEach(r => { (readings[r.day] = readings[r.day] || {})[r.slot] = { v: r.value_mgdl, t: hm(r.taken_at), note: r.note || '', mode: r.pp_mode || undefined }; });
  const days = Object.keys(readings).sort();
  const base = defaultState(L());
  return {
    ...base, onboarded: true, createdAt: days[0] || dkey(today()), readings, meals: {},
    profile: { ...base.profile, name: p.full_name || '', dueDate: p.due_date || '', birthDate: p.birth_date || '', height: p.height_cm != null ? String(p.height_cm) : '', preWeight: p.pre_weight_kg != null ? String(p.pre_weight_kg) : '', curWeight: p.cur_weight_kg != null ? String(p.cur_weight_kg) : '' },
    settings: { ...state.settings, ppMode: p.pp_mode || '1h', targets: { ...base.settings.targets, ...(p.targets || {}) } },
  };
}
function withState(s, fn) { const keep = state; state = s; try { return fn(); } finally { state = keep; } }
const locked = txt => `<div class="card locked">${icon('lock')}<div><b>${tt('Paylaşılmıyor', 'Not shared')}</b><div class="muted small">${txt}</div></div></div>`;
function alertCard(a, withName) {
  return `<div class="alert ${a.kind === 'high' ? 'high' : 'low'} al-card">${icon('alert')}<div class="alert-body grow"><b>${withName ? `${esc((a.patient || {}).full_name || '')} · ` : ''}${GU(a.value_mgdl)}</b>${a.kind === 'high' ? tt(`Yüksek (eşik ≥${G(a.threshold)})`, `High (limit ≥${G(a.threshold)})`) : tt(`Düşük (eşik <${G(a.threshold)})`, `Low (limit <${G(a.threshold)})`)} · ${sLabel(a.slot)} · ${dayTime(a.day, a.taken_at)}</div>
    ${a.ack_at ? `<span class="muted small">${icon('check', 'sm')}</span>` : `<button class="btn tonal sm" data-act="d-ack" data-v="${a.id}">${tt('Görüldü', 'Seen')}</button>`}</div>`;
}
function dGlucose(o, pd) {
  if (!o.share_glucose) return locked(tt('Hasta şeker değerlerini sizinle paylaşmayı kapatmış.', 'The patient has turned off sharing their blood sugar with you.'));
  const open = care.alerts.filter(a => a.patient_id === o.patient_id && !a.ack_at);
  return withState(patientState(pd), () => {
    const s7 = stats(today(), 7);
    const col = s7.inPct >= .8 ? 'var(--ok)' : s7.inPct >= .6 ? 'var(--high)' : 'var(--low)';
    const recent = [];
    for (let i = 0; i < 7; i++) {
      const d = addDays(today(), -i), k = dkey(d), r = state.readings[k] || {};
      const cells = SLOTS.map(s => { const x = r[s.id]; return `<div class="rd ${x ? 'st-' + statusOf(s.id, x) : 'muted'}"><small>${sAbbr(s)}</small><b>${x ? G(x.v) : '—'}</b>${x && x.note ? `<i title="${esc(x.note)}">${icon('edit', 'sm')}</i>` : ''}</div>`; }).join('');
      const notes = SLOTS.filter(s => r[s.id] && r[s.id].note).map(s => `<div class="muted small">${sLabel(s)}: ${esc(r[s.id].note)}</div>`).join('');
      recent.push(`<div class="rd-day"><div class="rd-lbl">${dayTime(k)}</div><div class="rd-row">${cells}</div>${notes}</div>`);
    }
    return `${open.map(a => alertCard(a)).join('')}
    <div class="card"><div class="big-stat">${ring(s7.inPct, col, s7.total ? pct(s7.inPct) : '—', 80)}
      <div class="grow"><div class="card-title">${tt('Hedefte kalma · 7 gün', 'In target · 7 days')}</div><div class="muted small">${tt(`${s7.inT}/${s7.total} ölçüm hedefte · tamamlama ${pct(s7.completeness)}`, `${s7.inT}/${s7.total} in target · ${pct(s7.completeness)} completed`)}</div>
      <div class="muted small">${tt('Açlık ort.', 'Fasting avg')} ${s7.fAvg == null ? '—' : GU(s7.fAvg)} · ${tt('Tokluk ort.', 'After-meal avg')} ${s7.ppAvg == null ? '—' : GU(s7.ppAvg)}</div></div></div></div>
    ${alertsFor(s7).filter(x => x.level !== 'ok').map(x => `<div class="alert ${x.level}">${icon(x.icon)}<div class="alert-body"><b>${x.title}</b>${x.text}</div></div>`).join('')}
    <div class="card chart"><div class="card-title">${tt('Seyir · 14 gün', 'Trend · 14 days')}</div>${trendChart(14)}
      <div class="legend"><span><i style="background:var(--fast-line)"></i>${sLabel('fasting')}</span><span><i style="background:var(--pp-line)"></i>${tt('Tokluk', 'After meals')}</span></div></div>
    <div class="card"><div class="card-title">${tt('Ölçüm haritası · 14 gün', 'Reading map · 14 days')}</div>${weekGrid(14, false)}${wgLegend()}</div>
    <div class="section-title">${tt('Son 7 gün', 'Last 7 days')}</div><div class="card rd-card">${recent.join('')}</div>`;
  });
}
function dFood(o, pd) {
  if (!o.share_food) return locked(tt('Hasta öğünlerini sizinle paylaşmayı kapatmış.', 'The patient has turned off sharing their meals with you.'));
  return withState(patientState(pd), () => {
    const nd = nutritionNeeds(), by = {};
    ((pd && pd.meals) || []).forEach(m => { (by[m.day] = by[m.day] || []).push(m); });
    const days = [];
    for (let i = 0; i < 7; i++) {
      const k = dkey(addDays(today(), -i)), list = (by[k] || []).sort((a, b) => MEALS.findIndex(x => x.id === a.meal) - MEALS.findIndex(x => x.id === b.meal));
      const c = list.reduce((s, m) => s + m.carb_g, 0), p = list.reduce((s, m) => s + m.protein_g, 0), f = list.reduce((s, m) => s + m.fat_g, 0);
      const over = nd && c > nd.carb * 1.1;
      days.push(`<div class="meal-day"><div class="row between"><b>${dayTime(k)}</b><span class="small ${over ? 'st-high' : 'muted'}">${list.length ? `${c} g ${tt('karbonhidrat', 'carbohydrate')}${nd ? ` / ${nd.carb}` : ''} · ${p} g protein · ${f} g ${tt('yağ', 'fat')}` : tt('Kayıt yok', 'Nothing logged')}</span></div>
        ${list.map(m => { const meal = MEALS.find(x => x.id === m.meal) || MEALS[0], hi = m.carb_g > meal.max * (nd ? 1.25 : 1); return `<div class="meal-row"><span class="chip">${meal[L()]}</span><div class="grow small">${esc((m.items || []).map(it => it.name).join(', '))}</div><b class="${hi ? 'st-high' : ''}">${m.carb_g} g</b></div>`; }).join('')}</div>`);
    }
    return `${nd ? `<div class="card"><div class="card-title">${tt('Günlük hedef', 'Daily target')}</div><div class="muted small">${tt(`Boy ${nd.h} cm · gebelik öncesi ${fmt1(nd.pw)} kg (BKİ ${fmt1(nd.bmi)}, ${catLabel(nd.cat)}) · ${nd.kcal} kcal · ${nd.carb} g karbonhidrat · ${nd.prot} g protein`, `Height ${nd.h} cm · pre-pregnancy ${fmt1(nd.pw)} kg (BMI ${fmt1(nd.bmi)}, ${catLabel(nd.cat)}) · ${nd.kcal} kcal · ${nd.carb} g carbohydrate · ${nd.prot} g protein`)}</div></div>` : `<div class="card"><div class="muted small">${tt('Hasta boy ve kilosunu girmediği için günlük hedef hesaplanamadı.', 'No daily target: the patient has not entered height and weight.')}</div></div>`}
      <div class="card">${days.join('')}</div>
      <p class="disclaimer">${tt('Öğün değerleri hastanın uygulamada ya da kendi yapay zekâ uygulamasıyla yaptığı tahminlerdir.', 'Meal values are the patient’s own estimates from the app or their AI app.')}</p>`;
  });
}
function dSettings(o) {
  const im = isMmol() ? 'decimal' : 'numeric', yes = b => b ? `<span class="badge bg-ok">${icon('check', 'sm')}${tt('Açık', 'On')}</span>` : `<span class="badge bg-empty">${tt('Kapalı', 'Off')}</span>`;
  return `<div class="card"><div class="card-title">${tt('Uyarı eşikleri', 'Alert limits')}</div><div class="muted small" style="margin-bottom:12px">${tt('Hasta bu değerlerin dışında bir ölçüm girdiğinde size anında uyarı gelir. Varsayılan: 200 ve üstü, 54 altı (ADA 2. düzey hipoglisemi).', 'You get an instant alert when the patient logs a value outside these limits. Default: 200 or above, below 54 (ADA level 2 hypoglycaemia).')}</div>
    <form id="thr-form" data-link="${o.link_id}"><div class="row"><label class="field grow"><span>${tt('Yüksek', 'High')} ≥ (${UL()})</span><input class="input" id="thr-hi" inputmode="${im}" value="${tIn(o.high_threshold)}"></label><label class="field grow"><span>${tt('Düşük', 'Low')} &lt; (${UL()})</span><input class="input" id="thr-lo" inputmode="${im}" value="${tIn(o.low_threshold)}"></label></div>
    <button class="btn block" type="submit">${tt('Kaydet', 'Save')}</button></form></div>
    <div class="section-title">${tt('Hastanın verdiği izinler', 'Permissions given by the patient')}</div>
    <div class="list"><div class="li"><div class="li-text">${tt('Şeker değerleri', 'Blood sugar')}</div>${yes(o.share_glucose)}</div><div class="li"><div class="li-text">${tt('Öğünler', 'Meals')}</div>${yes(o.share_food)}</div><div class="li"><div class="li-text">${tt('Mesajlaşma', 'Messaging')}</div>${yes(o.allow_messages)}</div>
    <div class="li"><div class="li-text"><div class="li-sub">${tt(`İzinleri yalnızca hasta değiştirebilir. Bağlantı tarihi: ${fmtFull(new Date(o.linked_at))}`, `Only the patient can change these. Linked on ${fmtFull(new Date(o.linked_at))}`)}</div></div></div></div>`;
}
function viewPatientDetail() {
  const o = care.overview.find(x => x.patient_id === ui.dPatient);
  if (!o) { ui.dPatient = null; return viewPatients(); }
  const pd = care.pdata[o.patient_id], sub = ui.dSub || 'glucose', ga = gaOf(o.due_date, o.birth_date);
  if (!pd) loadPatient(o.patient_id);
  let body = `<div class="card"><div class="muted">${tt('Yükleniyor…', 'Loading…')}</div></div>`;
  if (sub === 'chat') body = `<div class="card chat-card">${chatBox(o, o.allow_messages, true)}</div>`;
  else if (sub === 'settings') body = dSettings(o);
  else if (pd) body = sub === 'food' ? dFood(o, pd) : dGlucose(o, pd);
  if (sub === 'chat' && ui.chatLink !== o.link_id) setTimeout(() => openThread(o.link_id), 0);
  else if (sub === 'chat') setTimeout(renderThread, 0);
  return {
    title: o.full_name || tt('Hasta', 'Patient'), back: true,
    html: `<div class="card pt-head"><div class="row"><div class="avatar lg">${initial(o.full_name)}</div><div class="grow"><div class="card-title">${esc(o.full_name || '')}</div>
      <div class="muted small">${ga ? `${gaText(ga)} · ` : ''}${o.due_date ? `${tt('Tahmini doğum', 'Due')} ${fmtFull(pkey(o.due_date))}` : ''}${o.birth_date ? `${tt('Doğum', 'Delivered')} ${fmtFull(pkey(o.birth_date))}` : ''}</div></div></div>${ga ? pregBar(ga) : ''}</div>
      <div class="dsub">${seg('d-sub', [['glucose', tt('Şeker', 'Glucose')], ['food', tt('Beslenme', 'Food')], ['chat', tt('Mesaj', 'Chat') + (care.unread[o.link_id] ? ` (${care.unread[o.link_id]})` : '')], ['settings', tt('Uyarı', 'Alerts')]], sub)}</div>
      ${body}`,
  };
}
function viewAlerts() {
  const open = care.alerts.filter(a => !a.ack_at), done = care.alerts.filter(a => a.ack_at).slice(0, 30);
  return {
    title: tt('Uyarılar', 'Alerts'),
    actions: open.length ? `<button class="btn text" data-act="d-ack-all">${tt('Tümü görüldü', 'Mark all seen')}</button>` : '',
    html: `${open.length ? open.map(a => `<div data-act="d-open" data-v="${a.patient_id}" class="tap">${alertCard(a, true)}</div>`).join('') : `<div class="alert ok">${icon('check')}<div class="alert-body"><b>${tt('Açık uyarı yok', 'No open alerts')}</b>${tt('Hastalarınızdan biri eşik dışı bir değer girdiğinde burada ve telefon bildiriminde görünür.', 'When a patient logs an out-of-range value it shows here and as a phone notification.')}</div></div>`}
    ${done.length ? `<div class="section-title">${tt('Görülenler', 'Seen')}</div>${done.map(a => `<div data-act="d-open" data-v="${a.patient_id}" class="tap">${alertCard(a, true)}</div>`).join('')}` : ''}`,
  };
}
function viewInbox() {
  const rows = care.overview.filter(o => o.allow_messages).sort((a, b) => (b.unread - a.unread) || (a.full_name || '').localeCompare(b.full_name || '', LOCALE()));
  return {
    title: tt('Mesajlar', 'Messages'),
    html: rows.length ? `<div class="list">${rows.map(o => `<button class="li" data-act="d-open" data-v="${o.patient_id}" data-sub="chat"><div class="avatar">${initial(o.full_name)}</div><div class="li-text"><div class="li-title">${esc(o.full_name || '')}</div><div class="li-sub">${o.unread ? tt(`${o.unread} okunmamış mesaj`, `${o.unread} unread`) : tt('Yazışmayı aç', 'Open conversation')}</div></div><div class="li-end">${o.unread ? `<span class="badge bg-info">${o.unread}</span>` : ''}${icon('right', 'sm')}</div></button>`).join('')}</div>`
      : `<div class="card"><div class="muted">${tt('Mesajlaşmaya izin veren hastanız yok.', 'None of your patients allow messaging.')}</div></div>`,
  };
}
function viewDoctorProfile() {
  const p = care.profile || {};
  return {
    title: tt('Profil', 'Profile'),
    html: `<div class="card"><div class="row"><div class="avatar lg">${initial(p.full_name)}</div><div class="grow"><div class="card-title">${esc(docName(p))}</div><div class="muted small">${esc(p.institution || '')}</div><div class="muted small">${esc((care.session || {}).email || '')}</div></div>
      <button class="icon-btn" data-act="d-edit" aria-label="${tt('Düzenle', 'Edit')}">${icon('edit')}</button></div></div>
    ${codeCard()}
    <div class="section-title">${tt('Dil ve birim', 'Language and units')}</div>
    <div class="card"><div class="field" style="margin-bottom:12px"><span>${tt('Dil / Language', 'Language / Dil')}</span>${seg('lang', [['tr', 'Türkçe'], ['en', 'English']], L())}</div>
      <div class="field" style="margin:0"><span>${tt('Kan şekeri birimi', 'Blood sugar unit')}</span>${seg('unit', [['mgdl', 'mg/dL'], ['mmol', 'mmol/L']], state.settings.unit)}</div></div>
    <div class="section-title">${tt('Bildirimler', 'Notifications')}</div>
    <div class="card"><div class="muted small">${tt('Eşik dışı bir değer ya da yeni mesaj geldiğinde uygulama açıkken ya da arka plandayken telefon bildirimi gönderilir. Uyarı eşiklerini her hasta için ayrı ayrı, hastanın sayfasındaki “Uyarı” bölümünden belirleyebilirsiniz.', 'You get a phone notification for out-of-range values and new messages while the app is open or in the background. Set alert limits per patient on the patient’s “Alerts” page.')}</div></div>
    <div class="section-title">${tt('Hesap', 'Account')}</div>
    <div class="list">
      <button class="li" data-act="d-leave"><div class="li-icon">${icon('logout', 'sm')}</div><div class="li-text"><div class="li-title">${tt('Çıkış yap', 'Sign out')}</div><div class="li-sub">${tt('Gebe uygulamasına döner', 'Returns to the patient app')}</div></div></button>
      <button class="li" data-act="d-delacc"><div class="li-icon danger">${icon('trash', 'sm')}</div><div class="li-text"><div class="li-title" style="color:var(--low)">${tt('Hekim hesabımı sil', 'Delete my clinician account')}</div><div class="li-sub">${tt('Tüm hasta bağlantılarınız ve mesajlar silinir', 'All patient links and messages are deleted')}</div></div></button>
      ${CL.mode === 'demo' ? `<button class="li" data-act="d-demo-reset"><div class="li-icon">${icon('replay', 'sm')}</div><div class="li-text"><div class="li-title">${tt('Deneme verilerini sıfırla', 'Reset demo data')}</div><div class="li-sub">${tt('Örnek hastalar baştan oluşturulur', 'Recreates the sample patients')}</div></div></button>` : ''}
    </div>
    <p class="disclaimer">${CL.mode === 'demo' ? tt('Deneme modu: sunucu bağlı değil, veriler yalnızca bu cihazda.', 'Demo mode: no server connected, data stays on this device.') : tt('Hastalarınız yalnızca izin verdikleri verileri paylaşır ve izinlerini istedikleri an kapatabilir.', 'Patients share only what they allow and can withdraw it at any time.')}</p>`,
  };
}
function doctorEditSheet() {
  const p = care.profile || {};
  openSheet(`${sheetHead(tt('Profil', 'Profile'))}<form id="d-edit-form">
    <div class="row"><label class="field" style="flex:0 0 40%"><span>${tt('Unvan', 'Title')}</span><select class="input" id="de-title">${[...new Set([p.title, ...TITLES()])].filter(Boolean).map(t => `<option ${t === p.title ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
    <label class="field grow"><span>${tt('Ad soyad', 'Full name')}</span><input class="input" id="de-name" value="${esc(p.full_name || '')}" required></label></div>
    <label class="field"><span>${tt('Kurum', 'Hospital / clinic')}</span><input class="input" id="de-inst" value="${esc(p.institution || '')}"></label>
    <button class="btn block" type="submit">${tt('Kaydet', 'Save')}</button></form>`);
}
const DVIEWS = { patients: viewPatients, alerts: viewAlerts, inbox: viewInbox, dprofile: viewDoctorProfile };

/* ---------------- Öğün günlüğü (hasta) ---------------- */
function plateItems() {
  const p = state.plate, items = Object.entries(p.items).filter(([id]) => FOOD[id]).map(([id, c]) => ({ name: FOOD[id][L()][0], portion: `${c} × ${FOOD[id][L()][1]}`, carb: FOOD[id].carb * c, p: FOOD[id].p * c, f: FOOD[id].f * c }));
  return items.concat((p.custom || []).map(c => ({ name: c.name, portion: c.portion, carb: c.carb, p: c.p, f: c.f })));
}
function saveMeal() {
  const items = plateItems(); if (!items.length) return;
  const sum = k => items.reduce((a, x) => a + (x[k] || 0), 0);
  const day = dkey(today()), m = { id: 'm' + Date.now().toString(36) + uid().slice(0, 3), meal: state.plate.meal, items, carb: sum('carb'), p: sum('p'), f: sum('f'), at: new Date().toISOString() };
  state.meals = state.meals || {}; (state.meals[day] = state.meals[day] || []).push(m);
  state.plate.items = {}; state.plate.custom = [];
  save(); careMarkMeal(m.id); render();
  toast(tt(`${(MEALS.find(x => x.id === m.meal) || MEALS[0]).tr} kaydedildi · ${m.carb} g karbonhidrat`, `${(MEALS.find(x => x.id === m.meal) || MEALS[0]).en} saved · ${m.carb} g carbohydrate`) + (sharing('share_food') ? tt(' · hekiminizle paylaşıldı', ' · shared with your doctor') : ''));
}
function todayMealsCard() {
  const list = ((state.meals || {})[dkey(today())] || []), nd = nutritionNeeds();
  if (!list.length) return '';
  const c = list.reduce((a, m) => a + m.carb, 0);
  return `<div class="card"><div class="row between"><div class="card-title">${tt('Bugün kaydedilen öğünler', 'Meals saved today')}</div><b>${c} g${nd ? ` / ${nd.carb} g` : ''}</b></div>
    ${list.map(m => { const meal = MEALS.find(x => x.id === m.meal) || MEALS[0]; return `<div class="meal-row"><span class="chip">${meal[L()]}</span><div class="grow small">${esc(m.items.map(i => i.name).join(', '))}</div><b>${m.carb} g</b><button class="icon-btn" data-act="meal-del" data-v="${m.id}" aria-label="${tt('Sil', 'Delete')}">${icon('close', 'sm')}</button></div>`; }).join('')}</div>`;
}

/* ---------------- Etkileşimler ---------------- */
async function careAct(act, v, el) {
  switch (act) {
    case 'c-add': ui.code = null; if (care.session) codeSheet(); else { ui.auth = { mode: 'up' }; accountSheet(); } return true;
    case 'c-code': ui.code = null; codeSheet(); return true;
    case 'c-sync': ui.auth = { mode: 'up', sync: true }; accountSheet(); return true;
    case 'au-mode': ui.auth = { ...(ui.auth || {}), mode: v, err: '', info: '' }; if (isDoctor() || !state.onboarded && state.role === 'doctor') render(); else accountSheet(); return true;
    case 'au-forgot': {
      const email = ($('#au-email') || {}).value || '';
      if (!email.trim()) { toast(tt('Önce e-posta adresinizi yazın', 'Enter your email first')); return true; }
      const a = ui.auth = ui.auth || { mode: 'in' }; a.email = email.trim(); a.err = ''; a.info = '';
      try { await CL.resetPassword(a.email); a.info = CL.mode === 'demo' ? tt('Deneme modunda e-posta gönderilmez.', 'No email is sent in demo mode.') : tt('Bu adresle bir hesap varsa şifre yenileme e-postası gönderildi. Bağlantı tarayıcıda açılır; yeni şifrenizi orada belirleyip buradan giriş yapın.', 'If this address has an account, we sent a reset email. The link opens in your browser: set the new password there, then sign in here.'); } catch (e) { a.err = cErr(e); }
      if (isDoctor() || !state.onboarded && state.role === 'doctor') render(); else accountSheet();
      return true;
    }
    case 'link-close': ui.link = null; render(); return true;
    case 'link-retry': window.CloudLink = ui.link.raw; openLink(); return true;
    case 'code-back': ui.code.step = 1; ui.code.err = ''; codeSheet(); return true;
    case 'code-link': {
      const c = ui.code; c.busy = true; c.err = ''; codeSheet();
      try {
        await CL.linkDoctor(c.code, c.perms);
        state.shareConsent = { date: fmtFull(today()), version: '1.0', lang: L() }; save();
        await careRefresh(); closeSheet(); render();
        await careSync(true);
        toast(tt(`${docName(c.doctor)} ile paylaşım başladı`, `Now sharing with ${docName(c.doctor)}`));
        ui.code = null;
      } catch (e) { c.busy = false; c.err = cErr(e); codeSheet(); }
      return true;
    }
    case 'c-chat': patientChatSheet(v); return true;
    case 'c-unlink': {
      const l = care.links.find(x => x.id === v); if (!l) return true;
      if (!(await confirmDialog(tt('Paylaşımı bitir', 'Stop sharing'), tt(`${docName(l.doctor)} artık verilerinizi göremeyecek ve size mesaj atamayacak. Daha sonra kodu tekrar girerek yeniden başlatabilirsiniz.`, `${docName(l.doctor)} will no longer see your data or message you. You can start again later by entering the code.`), tt('Bitir', 'Stop'), true))) return true;
      try { await CL.setPermissions(v, { glucose: l.share_glucose, food: l.share_food, messages: l.allow_messages, active: false }); await careRefresh(); toast(tt('Paylaşım bitirildi', 'Sharing stopped')); } catch (e) { toast(cErr(e)); }
      return true;
    }
    case 'c-signout': {
      if (!(await confirmDialog(tt('Çıkış yap', 'Sign out'), syncOn() && !Native.available ? tt('Kayıtlarınız hesabınızda kalır, bu tarayıcıdan silinir. Aynı hesapla girince geri gelir.', 'Your records stay in your account and are removed from this browser. They come back when you sign in again.') : tt('Çıkış yaparsanız yeni ölçümleriniz hekiminize gitmez. Paylaşım izinleriniz sunucuda kalır; tekrar giriş yaptığınızda devam eder.', 'After signing out, new readings will not reach your doctor. Your sharing settings stay on the server and resume when you sign in again.'), tt('Çıkış yap', 'Sign out')))) return true;
      const wipe = syncOn() && !Native.available;
      if (wipe) {
        await careSync(); const q = cloudState();
        if (q.err || [q.dirtyR, q.delR, q.dirtyM, q.delM].some(o => Object.keys(o).length)) { toast(tt('Gönderilmemiş kayıt var. Bağlantı gelince tekrar deneyin.', 'Some records are not sent yet. Try again when you are online.')); return true; }
      }
      await CL.signOut().catch(() => { }); care.session = null; care.links = []; care.unread = {};
      if (wipe) { state = defaultState(L()); ui.ob = 0; ui.obConsent = [false, false]; ui.tab = 'today'; save(); }
      render(); return true;
    }
    case 'c-delacc': case 'd-delacc': {
      if (!(await confirmDialog(tt('Hesabı sil', 'Delete account'), act === 'd-delacc' ? tt('Hekim hesabınız, tüm hasta bağlantılarınız, mesajlarınız ve uyarılarınız sunucudan kalıcı olarak silinecek.', 'Your clinician account, all patient links, messages and alerts will be permanently deleted from the server.') : tt('Hesabınız ve sunucudaki tüm ölçüm, öğün ve mesajlarınız kalıcı olarak silinecek; hekimleriniz artık hiçbir verinizi göremeyecek. Telefondaki kayıtlarınız kalır.', 'Your account and all readings, meals and messages on the server will be permanently deleted, and your doctors will no longer see anything. Records on this phone are kept.'), tt('Kalıcı olarak sil', 'Delete permanently'), true))) return true;
      try {
        await CL.deleteAccount(); care.session = null; care.links = []; care.unread = {}; state.cloud = null; state.cloudSync = false;
        if (act === 'd-delacc') { state.role = 'patient'; state.onboarded = !!state.patientOnboarded; delete state.doctorProfile; ui.tab = 'today'; }
        save(); render(); toast(tt('Hesap ve sunucudaki veriler silindi', 'Account and server data deleted'));
      } catch (e) { toast(cErr(e)); }
      return true;
    }
    case 'meal-save': saveMeal(); return true;
    case 'meal-del': {
      const day = dkey(today()); state.meals[day] = (state.meals[day] || []).filter(m => m.id !== v); save(); careMarkMeal(v, true); render(); return true;
    }
    case 'to-doctor': {
      if (!(await confirmDialog(tt('Hekim girişi', 'Clinician sign-in'), tt('Hekim girişine geçilecek. Bu telefondaki gebe kayıtlarınız silinmez; gebe uygulamasına istediğiniz an dönebilirsiniz.', 'You will switch to clinician sign-in. Patient records on this phone are kept and you can switch back at any time.'), tt('Devam', 'Continue')))) return true;
      if (care.session) { await CL.signOut().catch(() => { }); care.session = null; care.links = []; }
      state.patientOnboarded = state.onboarded; state.role = 'doctor'; state.onboarded = false; ui.auth = { mode: 'in' }; save(); render(); return true;
    }
    case 'ob-doctor': state.patientOnboarded = false; state.role = 'doctor'; state.onboarded = false; ui.auth = { mode: 'in' }; save(); render(); return true;
    case 'd-back-patient': state.role = 'patient'; state.onboarded = !!state.patientOnboarded; ui.auth = null; ui.ob = 0; ui.tab = 'today'; save(); render(); return true;
    case 'd-demo-login': ui.auth = { mode: 'in', email: CL.demoDoctor.email, busy: true }; render(); try { await CL.signIn(CL.demoDoctor.email, CL.demoDoctor.password); await doctorStart(null); } catch (e) { ui.auth.busy = false; ui.auth.err = cErr(e); render(); } return true;
    case 'd-open': closeSheet(); ui.tab = 'patients'; ui.dPatient = v; ui.dSub = el.dataset.sub || (care.alerts.some(a => a.patient_id === v && !a.ack_at) ? 'glucose' : ui.dSub || 'glucose'); ui.chatLink = null; render(); $('#view') && ($('#view').scrollTop = 0); return true;
    case 'd-back': ui.dPatient = null; ui.chatLink = null; render(); return true;
    case 'd-sub': ui.dSub = v; if (v !== 'chat') ui.chatLink = null; render(); if (v === 'chat') { const view = $('#view'); view && (view.scrollTop = view.scrollHeight); } return true;
    case 'd-ack': try { await CL.ackAlerts([v]); const a = care.alerts.find(x => x.id === v); if (a) a.ack_at = new Date().toISOString(); careRefreshSoon(50); render(); } catch (e) { toast(cErr(e)); } return true;
    case 'd-ack-all': try { const ids = care.alerts.filter(a => !a.ack_at).map(a => a.id); await CL.ackAlerts(ids); care.alerts.forEach(a => { if (!a.ack_at) a.ack_at = new Date().toISOString(); }); careRefreshSoon(50); render(); } catch (e) { toast(cErr(e)); } return true;
    case 'd-refresh': await careRefresh(); toast(tt('Güncellendi', 'Updated')); return true;
    case 'd-code-copy': copyText(care.profile.doctor_code); return true;
    case 'd-code-share': shareText(codeShareText(), tt('Hekim kodum', 'My doctor code')); return true;
    case 'd-edit': doctorEditSheet(); return true;
    case 'd-leave': leaveDoctor(); return true;
    case 'd-demo-reset': if (await confirmDialog(tt('Deneme verilerini sıfırla', 'Reset demo data'), tt('Örnek hastalar, mesajlar ve uyarılar baştan oluşturulacak.', 'Sample patients, messages and alerts will be recreated.'), tt('Sıfırla', 'Reset'))) { CL.reset(); await CL.signIn(CL.demoDoctor.email, CL.demoDoctor.password); await doctorStart(null); } return true;
    case 'c-quick': { const ta = $('#chat-in'); if (ta) { ta.value = QUICK()[+v]; ta.focus(); } return true; }
  }
  return false;
}
async function carePerm(el) {
  const l = care.links.find(x => x.id === el.dataset.id); if (!l) return;
  const p = { glucose: l.share_glucose, food: l.share_food, messages: l.allow_messages, active: true };
  const key = { share_glucose: 'glucose', share_food: 'food', allow_messages: 'messages' }[el.dataset.k];
  p[key] = el.checked;
  const wasOff = !l[el.dataset.k];
  try {
    await CL.setPermissions(l.id, p); await careRefresh();
    if (el.checked && wasOff) careSync(true);
    toast(el.checked ? tt('Paylaşım açıldı', 'Sharing on') : tt('Paylaşım kapatıldı', 'Sharing off'));
  } catch (e) { el.checked = !el.checked; toast(cErr(e)); }
}
async function careSubmit(f) {
  if (f.id === 'pt-auth') { patientAuth(f); return true; }
  if (f.id === 'doc-auth') { doctorAuth(); return true; }
  if (f.id === 'code-form') {
    const c = ui.code; c.code = $('#code-in').value.trim().toUpperCase(); c.err = ''; c.busy = true; codeSheet();
    try { const d = await CL.findDoctor(c.code); c.busy = false; if (!d) { c.err = cErr({ code: 'doctor_not_found' }); return codeSheet(), true; } c.doctor = d; c.step = 2; codeSheet(); }
    catch (e) { c.busy = false; c.err = cErr(e); codeSheet(); }
    return true;
  }
  if (f.id === 'chat-form') { sendChat(f); return true; }
  if (f.id === 'thr-form') {
    const hi = PG($('#thr-hi').value), lo = PG($('#thr-lo').value);
    if (!(hi >= 120 && hi <= 400) || !(lo >= 40 && lo <= 90)) { toast(tt(`Yüksek ${G(120)}–${G(400)}, düşük ${G(40)}–${G(90)} ${UL()} arasında olmalı`, `High must be ${G(120)}–${G(400)} and low ${G(40)}–${G(90)} ${UL()}`)); return true; }
    try { await CL.setThresholds(f.dataset.link, hi, lo); await careRefresh(); toast(tt('Uyarı eşikleri kaydedildi', 'Alert limits saved')); } catch (e) { toast(cErr(e)); }
    return true;
  }
  if (f.id === 'd-edit-form') {
    try { care.profile = await CL.updateProfile({ title: $('#de-title').value, full_name: $('#de-name').value.trim(), institution: $('#de-inst').value.trim() }); closeSheet(); render(); toast(tt('Profil güncellendi', 'Profile updated')); } catch (e) { toast(cErr(e)); }
    return true;
  }
  return false;
}

const VIEWS = { today: viewToday, chart: viewChart, food: viewFood, report: viewReport, profile: viewProfile };

/* =========================================================
   ETKİLEŞİMLER
   ========================================================= */
function profileSheet() {
  const P = state.profile;
  openSheet(`${sheetHead(tt('Profil', 'Profile'))}
    <form id="profile-form">
      <label class="field"><span>${tt('Adınız', 'Your name')}</span><input class="input" id="p-name" value="${esc(P.name)}"></label>
      <label class="field"><span>${tt('Tahmini doğum tarihi', 'Due date')}</span><input class="input" type="date" id="p-due" value="${esc(P.dueDate)}"></label>
      <label class="field"><span>${tt('Hekiminiz', 'Your doctor')}</span><input class="input" id="p-doc" value="${esc(P.doctor)}"></label>
      <label class="field"><span>${tt('Boy (cm)', 'Height (cm)')}</span><input class="input" id="p-h" inputmode="numeric" value="${esc(P.height)}"></label>
      <div class="row"><label class="field grow"><span>${tt('Gebelik öncesi kilo (kg)', 'Pre-pregnancy weight (kg)')}</span><input class="input" id="p-pw" inputmode="decimal" value="${esc(P.preWeight)}"></label>
      <label class="field grow"><span>${tt('Şu anki kilo (kg)', 'Current weight (kg)')}</span><input class="input" id="p-cw" inputmode="decimal" value="${esc(P.curWeight)}"></label></div>
      <button class="btn block" type="submit">${tt('Kaydet', 'Save')}</button>
    </form>`);
}
function reminderSheet(id) {
  const r = state.reminders.find(x => x.id === id) || { id: '', label: '', time: '12:00', on: true };
  openSheet(`${sheetHead(id ? tt('Hatırlatıcıyı düzenle', 'Edit reminder') : tt('Yeni hatırlatıcı', 'New reminder'))}
    <form id="rem-form" data-id="${esc(id)}">
      <label class="field"><span>${tt('Başlık', 'Title')}</span><input class="input" id="r-label" maxlength="40" placeholder="${tt('ör. Ara öğün ölçümü', 'e.g. Snack check')}" value="${esc(r.slot ? remLabel(r) : r.label)}"></label>
      <label class="field"><span>${tt('Saat', 'Time')}</span><input class="input" type="time" id="r-time" value="${esc(r.time)}" required></label>
      <div class="btn-row">${id ? `<button type="button" class="btn danger" data-act="rem-del" data-v="${esc(id)}">${icon('trash', 'sm')} ${tt('Sil', 'Delete')}</button>` : ''}<button class="btn" type="submit">${tt('Kaydet', 'Save')}</button></div>
    </form>`);
}
const tIn = v => isMmol() ? dec((v / MMOL).toFixed(1)) : String(v);
function targetsSheet() {
  const t = T(), a = state.settings.alerts, im = isMmol() ? 'decimal' : 'numeric';
  openSheet(`${sheetHead(tt('Hedefler ve eşikler', 'Targets and alerts'))}
    <div class="alert high">${icon('alert')}<div class="alert-body">${tt('Bu değerleri yalnızca hekiminizin önerisiyle değiştirin.', 'Only change these values if your doctor advises it.')}</div></div>
    <form id="targets-form">
      <div class="row"><label class="field grow"><span>${sLabel('fasting')} &lt; (${UL()})</span><input class="input" inputmode="${im}" id="t-f" value="${tIn(t.fasting)}"></label><label class="field grow"><span>${tt('Düşük uyarısı', 'Low alert')} &lt;</span><input class="input" inputmode="${im}" id="t-h" value="${tIn(t.hypo)}"></label></div>
      <div class="row"><label class="field grow"><span>${tt('Tokluk 1. saat', '1 h after meals')} &lt;</span><input class="input" inputmode="${im}" id="t-1" value="${tIn(t.pp1)}"></label><label class="field grow"><span>${tt('Tokluk 2. saat', '2 h after meals')} &lt;</span><input class="input" inputmode="${im}" id="t-2" value="${tIn(t.pp2)}"></label></div>
      <div class="section-title" style="margin-left:4px">${tt('Rapor uyarı eşikleri (son 7 gün)', 'Report alert thresholds (last 7 days)')}</div>
      <div class="row"><label class="field grow"><span>${tt('Açlık hedef üstü ≥ (kez)', 'Fasting above target ≥ (times)')}</span><input class="input" type="number" inputmode="numeric" id="a-f" value="${a.fastingHighCount}"></label><label class="field grow"><span>${tt('Tokluk hedef üstü ≥ (%)', 'After-meal above target ≥ (%)')}</span><input class="input" type="number" inputmode="numeric" id="a-p" value="${Math.round(a.ppHighRatio * 100)}"></label></div>
      <label class="field"><span>${tt('Ölçüm tamamlama < (%)', 'Readings completed < (%)')}</span><input class="input" type="number" inputmode="numeric" id="a-c" value="${Math.round(a.completeness * 100)}"></label>
      <div class="btn-row"><button type="button" class="btn outline" data-act="targets-reset">${tt('Varsayılana dön', 'Reset to defaults')}</button><button class="btn" type="submit">${tt('Kaydet', 'Save')}</button></div>
    </form>`);
}
function birthSheet() {
  openSheet(`${sheetHead(tt('Doğum tarihi', 'Delivery date'))}
    <p class="muted" style="margin-top:0">${tt('Tebrikler! 💐 Doğum tarihinizi girin; 4–12. haftalar arasındaki OGTT testini size hatırlatalım.', 'Congratulations! 💐 Enter the delivery date and we will remind you about the OGTT between weeks 4 and 12.')}</p>
    <form id="birth-form"><label class="field"><span>${tt('Doğum tarihi', 'Delivery date')}</span><input class="input" type="date" id="b-date" max="${dkey(today())}" value="${esc(state.profile.birthDate || dkey(today()))}" required></label>
    <div class="btn-row">${state.profile.birthDate ? `<button type="button" class="btn danger" data-act="birth-clear">${tt('Kaldır', 'Remove')}</button>` : ''}<button class="btn" type="submit">${tt('Kaydet', 'Save')}</button></div></form>`);
}
function ogttSheet() {
  const pp = state.postpartum;
  openSheet(`${sheetHead(tt('Doğum sonrası OGTT', 'Postpartum OGTT'))}
    <form id="ogtt-form">
      <label class="field"><span>${tt('Test tarihi', 'Test date')}</span><input class="input" type="date" id="o-date" max="${dkey(today())}" value="${esc(pp.ogttDate || dkey(today()))}" required></label>
      <label class="field"><span>${tt('Sonuç (hekiminizin değerlendirmesi)', 'Result (as assessed by your doctor)')}</span>${seg('o-res', [['normal', tt('Normal', 'Normal')], ['abnormal', tt('Normal dışı', 'Abnormal')], ['', tt('Bilmiyorum', 'Not sure')]], pp.ogttResult || '')}</label>
      <input type="hidden" id="o-res" value="${esc(pp.ogttResult || '')}">
      <div class="btn-row">${pp.ogttDate ? `<button type="button" class="btn danger" data-act="ogtt-clear">${tt('Kaydı sil', 'Delete record')}</button>` : ''}<button class="btn" type="submit">${tt('Kaydet', 'Save')}</button></div>
    </form>`);
}
function legalSheet(k) {
  const [title, body] = LEGAL[k]();
  openSheet(`${sheetHead(title)}<div class="sheet-body">${body}</div>`);
}

function loadDemo() {
  const t = today(), rnd = (a, b) => Math.round(a + Math.random() * (b - a));
  for (let i = 13; i >= 0; i--) {
    const d = addDays(t, -i), k = dkey(d), day = {};
    const skip = () => Math.random() < .1;
    if (!skip()) day.fasting = { v: Math.random() < .15 ? rnd(96, 108) : rnd(78, 94), t: `07:${pad(rnd(10, 50))}`, note: '' };
    [['breakfast', '09'], ['lunch', '14'], ['dinner', '20']].forEach(([id, h]) => {
      if (skip() || (i === 0 && id !== 'breakfast')) return;
      const m = state.settings.ppMode;
      const tgt = m === '2h' ? T().pp2 : T().pp1;
      day[id] = { v: Math.random() < .18 ? rnd(tgt, tgt + 30) : rnd(tgt - 40, tgt - 3), t: `${h}:${pad(rnd(0, 45))}`, note: '', mode: m };
    });
    if (i === 5) day.lunch = { v: 66, t: '14:20', note: tt('Öğün atlandı', 'Skipped a meal'), mode: state.settings.ppMode };
    state.readings[k] = day;
  }
  const c = addDays(t, -13); if (!state.createdAt || pkey(state.createdAt) > c) state.createdAt = dkey(c);
  save(); render(); toast(tt('Örnek veriler eklendi', 'Sample data added'));
}
function setLang(v) {
  if (v !== 'tr' && v !== 'en') return;
  state.settings.lang = v;
  if (!state.onboarded) state.settings.unit = v === 'en' ? 'mmol' : 'mgdl'; // birim 2. adımda ayrıca seçilir
  save(); syncReminders(); render();
  if (guide.open) renderGuide();
}

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]'); if (!el || el.disabled) return;
  const act = el.dataset.act, v = el.dataset.v;
  switch (act) {
    case 'tab': closeSheet(); ui.chatLink = null; go(v); break;
    case 'guide-open': guide.from = el.closest('.sheet') ? 'sheet' : ''; openGuide(0, el.dataset.m || 'anim', el.dataset.k || 'measure'); break;
    case 'guide-ai-start': closeGuide(false); if (ui.tab !== 'food') go('food'); setTimeout(aiHelpSheet, 330); break;
    case 'guide-close': closeGuide(); break;
    case 'guide-prev': guideGo(guide.step - 1); break;
    case 'guide-next': guideNext(); break;
    case 'guide-play': toggleGuidePlay(); break;
    case 'guide-mode': guide.mode = v; if (v === 'text') markGuideSeen(); renderGuide(); break;
    case 'guide-goto': guide.mode = 'anim'; guide.playing = !REDUCED; guideGo(+v); break;
    case 'guide-replay': guide.playing = !REDUCED; guideGo(0); break;
    case 'guide-entry': {
      closeGuide(); ui.day = dkey(today()); go('today');
      const day = state.readings[ui.day] || {}, sl = SLOTS.find(x => !day[x.id]) || SLOTS[0];
      setTimeout(() => entrySheet(sl.id), 330); break;
    }
    case 'lang': setLang(v); break;
    case 'unit': state.settings.unit = v === 'mmol' ? 'mmol' : 'mgdl'; save(); render(); toast(tt(`Birim: ${UL()}`, `Unit: ${UL()}`)); break;
    case 'ob-unit': state.settings.unit = v === 'mmol' ? 'mmol' : 'mgdl'; el.parentElement.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === el)); save(); break;
    case 'close-sheet': { const wasChat = !isDoctor() && ui.chatLink; closeSheet(); ui.chatLink = isDoctor() && ui.dSub === 'chat' ? ui.chatLink : null; if (wasChat) setTimeout(render, 320); break; }
    case 'dlg-yes': closeDialog(true); break;
    case 'dlg-no': closeDialog(false); break;
    case 'day': { const n = addDays(pkey(ui.day), +v); if (n <= today()) { ui.day = dkey(n); render(); } break; }
    case 'pickday': ui.day = v; render(); $('#view').scrollTo({ top: 0, behavior: 'smooth' }); break;
    case 'entry': entrySheet(v); break;
    case 'entry-del': {
      if (!(await confirmDialog(tt('Ölçümü sil', 'Delete reading'), tt(`${sLabel(v)} ölçümü silinsin mi?`, `Delete the ${sLabel(v).toLowerCase()} reading?`), tt('Sil', 'Delete'), true))) break;
      const day = { ...(state.readings[ui.day] || {}) }; delete day[v]; state.readings[ui.day] = day; save(); closeSheet(); render(); careMarkReading(ui.day, v, true); toast(tt('Ölçüm silindi', 'Reading deleted')); break;
    }
    case 'e-mode': $('#e-mode').value = v; el.parentElement.querySelectorAll('button').forEach(b => { b.classList.toggle('on', b === el); }); updateLiveStatus(); break;
    case 'o-res': $('#o-res').value = v; el.parentElement.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === el)); break;
    case 'ppmode': state.settings.ppMode = v; save(); render(); break;
    case 'range': ui.chartRange = +v; render(); break;
    case 'meal': state.plate.meal = v; save(); render(); break;
    case 'food': { const c = (state.plate.items[v] || 0) + (+el.dataset.d); if (c <= 0) delete state.plate.items[v]; else state.plate.items[v] = Math.min(c, 20); save(); render(); break; }
    case 'plate-clear': state.plate.items = {}; state.plate.custom = []; save(); render(); break;
    case 'custom-del': state.plate.custom = (state.plate.custom || []).filter(c => c.id !== v); save(); render(); break;
    case 'ai-help': aiHelpSheet(); break;
    case 'ai-copy': copyText(aiPrompt()); break;
    case 'ai-read': {
      const o = aiParse(($('#ai-paste') || {}).value);
      if (!o) { toast(tt('Cevap okunamadı. Yapay zekâdan yalnızca { ile başlayan kodu vermesini isteyin.', 'Could not read the answer. Ask the AI to reply with only the code starting with {.')); break; }
      aiResult = aiNormalize(o); aiResultSheet(); break;
    }
    case 'ai-cnt': { const it = aiResult && aiResult.items[+el.dataset.i]; if (it) { it.count = Math.max(1, Math.min(20, it.count + (+el.dataset.d))); aiResultSheet(); } break; }
    case 'ai-add': aiAdd(); break;
    case 'rep-copy': copyText(summaryText()); break;
    case 'rep-share': shareText(summaryText(), tt(`${brand()} — Hekim özeti`, `${brand()} — Doctor summary`)); break;
    case 'profile-edit': profileSheet(); break;
    case 'rem-edit': reminderSheet(v); break;
    case 'rem-del': state.reminders = state.reminders.filter(r => r.id !== v); save(); syncReminders(); closeSheet(); render(); toast(tt('Hatırlatıcı silindi', 'Reminder deleted')); break;
    case 'targets': targetsSheet(); break;
    case 'body-edit': bodySheet(); break;
    case 'targets-reset': state.settings.targets = defaultState().settings.targets; state.settings.alerts = defaultState().settings.alerts; save(); closeSheet(); render(); toast(tt('Varsayılan hedefler yüklendi', 'Default targets restored')); break;
    case 'birth': birthSheet(); break;
    case 'birth-clear': state.profile.birthDate = ''; state.postpartum = { ogttDate: '', ogttResult: '' }; save(); syncReminders(); closeSheet(); render(); break;
    case 'ogtt': ogttSheet(); break;
    case 'ogtt-clear': state.postpartum = { ogttDate: '', ogttResult: '' }; save(); syncReminders(); closeSheet(); render(); break;
    case 'legal': legalSheet(v); break;
    case 'export': {
      const data = JSON.stringify({ app: brand(), version: APP_VERSION, unitStored: 'mg/dL', exportedAt: new Date().toISOString(), data: state }, null, 1);
      shareText(data, tt(`${brand()} yedeği`, `${brand()} backup`)); break;
    }
    case 'demo': if (syncOn()) { toast(tt('Eşitleme açıkken örnek veri eklenemez', 'Sample data cannot be added while sync is on')); break; }
      if (await confirmDialog(tt('Örnek veriler', 'Sample data'), tt('Son 14 güne deneme ölçümleri eklenecek. Mevcut ölçümlerin üzerine yazılabilir.', 'Sample readings will be added for the last 14 days. Existing readings may be overwritten.'), tt('Ekle', 'Add'))) loadDemo(); break;
    case 'wipe': {
      if (!(await confirmDialog(tt('Tüm verileri sil', 'Delete all data'), tt('Tüm ölçümleriniz, profiliniz ve ayarlarınız kalıcı olarak silinecek. Açık rızanız da geri alınmış olur.', 'All your readings, profile and settings will be permanently deleted. This also withdraws your consent.') + (care.session ? tt(' Bu işlem yalnızca bu cihazı temizler; sunucudaki kopyayı silmek için önce “Hesabımı ve sunucudaki verilerimi sil” seçeneğini kullanın.', ' This clears this device only; to erase the server copy, use “Delete my account and server data” first.') : ''), tt('Sil', 'Delete'), true))) break;
      const keep = L(); state = defaultState(keep); save(); Native.post('setReminders', { reminders: [], requestPermission: false });
      if (care.session) { CL.signOut().catch(() => { }); care.session = null; care.links = []; care.unread = {}; }
      ui.ob = 0; ui.obConsent = [false, false]; ui.tab = 'today'; render(); toast(tt('Tüm veriler silindi', 'All data deleted')); break;
    }
    case 'ob-next': {
      if (ui.ob === 2) {
        state.profile.name = $('#ob-name').value.trim();
        state.profile.dueDate = $('#ob-due').value;
        state.profile.doctor = $('#ob-doc').value.trim();
        state.profile.height = $('#ob-h').value.trim(); state.profile.preWeight = $('#ob-pw').value.trim(); state.profile.curWeight = $('#ob-cw').value.trim();
      }
      if (ui.ob === 1) state.consent = { date: fmtFull(today()), version: '1.0', lang: L() };
      ui.ob = Math.min(3, ui.ob + 1); render(); break;
    }
    case 'install': ui.install = true; render(); break;
    case 'install-skip': ui.install = false; state.installSkip = true; save(); render(); break;
    case 'hint-hide': state.hintsOff = { ...(state.hintsOff || {}), [v]: true }; save(); render(); break;
    case 'reload': location.reload(); break;
    case 'ob-back': ui.ob = Math.max(0, ui.ob - 1); render(); break;
    case 'ob-ppmode': state.settings.ppMode = v; el.parentElement.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === el)); break;
    case 'ob-finish':
      state.onboarded = true; state.createdAt = dkey(today()); save(); syncReminders(true); ui.tab = 'today'; render();
      if (!Native.available) toast(tt('Hoş geldiniz!', 'Welcome!')); break;
    default: careAct(act, v, el);
  }
});

document.addEventListener('change', e => {
  const el = e.target, act = el.dataset.change; if (!act) return;
  if (act === 'rem-toggle' || act === 'rem-toggle-ob') {
    const r = state.reminders.find(x => x.id === el.dataset.id); if (!r) return;
    r.on = el.checked; save();
    if (act === 'rem-toggle') { syncReminders(el.checked); toast(el.checked ? tt(`${remLabel(r)}: ${r.time} açık`, `${remLabel(r)}: ${r.time} on`) : tt(`${remLabel(r)} kapatıldı`, `${remLabel(r)} off`)); }
  }
  if (act === 'ob-rem-time') { const r = state.reminders.find(x => x.id === el.dataset.id); if (r && el.value) { r.time = el.value; save(); } }
  if (act === 'ob-consent') { ui.obConsent[+el.dataset.i] = el.checked; render(); }
  if (act === 'c-perm') carePerm(el);
  if (act === 'c-sync') setSync(el.checked);
  if (act === 'code-perm') { ui.code.perms[el.dataset.k] = el.checked; }
  if (act === 'code-consent') { ui.code.consent = el.checked; codeSheet(); }
  if (act === 'ai-inc') { const it = aiResult && aiResult.items[+el.dataset.i]; if (it) { it.on = el.checked; aiResultSheet(); } }
});
document.addEventListener('input', e => {
  if (e.target.id === 'e-val') updateLiveStatus();
  if (e.target.id === 'chat-in') { const t = e.target; t.style.height = 'auto'; t.style.height = Math.min(140, t.scrollHeight) + 'px'; }
  if (e.target.id === 'd-search') { ui.dSearch = e.target.value; const q = ui.dSearch.trim().toLocaleLowerCase(LOCALE()); document.querySelectorAll('#pt-list .pt-row').forEach(r => { const o = care.overview.find(x => x.patient_id === r.dataset.v); r.hidden = !!q && !(o && (o.full_name || '').toLocaleLowerCase(LOCALE()).includes(q)); }); }
});
document.addEventListener('keydown', e => { if (e.target.id === 'chat-in' && e.key === 'Enter' && !e.shiftKey && !e.isComposing && window.matchMedia('(pointer: fine)').matches) { e.preventDefault(); e.target.form.requestSubmit(); } });

document.addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target;
  if (['pt-auth', 'doc-auth', 'code-form', 'chat-form', 'thr-form', 'd-edit-form'].includes(f.id)) { careSubmit(f); return; }
  if (f.id === 'np-form') { saveNewPassword(); return; }
  if (f.id === 'entry-form') saveEntry(f);
  if (f.id === 'profile-form') {
    state.profile.name = $('#p-name').value.trim(); state.profile.dueDate = $('#p-due').value; state.profile.doctor = $('#p-doc').value.trim();
    state.profile.height = $('#p-h').value.trim(); state.profile.preWeight = $('#p-pw').value.trim(); state.profile.curWeight = $('#p-cw').value.trim();
    save(); closeSheet(); render(); careMarkProfile(); toast(tt('Profil güncellendi', 'Profile updated'));
  }
  if (f.id === 'rem-form') {
    const time = $('#r-time').value; if (!time) return;
    const label = $('#r-label').value.trim() || tt('Ölçüm', 'Check');
    const id = f.dataset.id, cur = state.reminders.find(r => r.id === id);
    if (cur) { cur.time = time; if (!cur.slot || label !== remLabel(cur)) { delete cur.slot; cur.label = label; } }
    else state.reminders.push({ id: 'r' + uid(), label, time, on: true });
    save(); syncReminders(true); closeSheet(); render(); toast(tt('Hatırlatıcı kaydedildi', 'Reminder saved'));
  }
  if (f.id === 'targets-form') {
    const n = id => PG($(id).value), raw = id => parseFloat($(id).value);
    const vals = { fasting: n('#t-f'), pp1: n('#t-1'), pp2: n('#t-2'), hypo: n('#t-h') };
    if (Object.values(vals).some(x => !(x >= 40 && x <= 250))) { toast(tt(`Hedefler ${G(40)}–${G(250)} ${UL()} arasında olmalı`, `Targets must be between ${G(40)} and ${G(250)} ${UL()}`)); return; }
    state.settings.targets = vals;
    state.settings.alerts = { fastingHighCount: Math.max(1, Math.round(raw('#a-f')) || 2), ppHighRatio: Math.min(1, Math.max(0, (raw('#a-p') || 20) / 100)), completeness: Math.min(1, Math.max(0, (raw('#a-c') || 75) / 100)) };
    save(); closeSheet(); render(); careMarkProfile(); toast(tt('Hedefler güncellendi', 'Targets updated'));
  }
  if (f.id === 'body-form') {
    const h = num($('#b-h').value), pw = num($('#b-pw').value), cw = $('#b-cw').value.trim() ? num($('#b-cw').value) : NaN;
    if (!(h >= 120 && h <= 220) || !(pw >= 30 && pw <= 250) || ($('#b-cw').value.trim() && !(cw >= 30 && cw <= 250))) { toast(tt('Boy 120–220 cm, kilo 30–250 kg arasında olmalı', 'Height must be 120–220 cm and weight 30–250 kg')); return; }
    state.profile.height = String(h); state.profile.preWeight = $('#b-pw').value.trim(); state.profile.curWeight = $('#b-cw').value.trim();
    save(); closeSheet(); render(); careMarkProfile(); toast(tt('Günlük ihtiyacınız hesaplandı', 'Your daily needs are ready'));
  }
  if (f.id === 'birth-form') {
    const v = $('#b-date').value; if (!v) return;
    state.profile.birthDate = v; save(); syncReminders(true); closeSheet(); render(); careMarkProfile(); toast(tt('Doğum sonrası takip başladı', 'Postpartum follow-up started'));
  }
  if (f.id === 'ogtt-form') {
    state.postpartum = { ogttDate: $('#o-date').value, ogttResult: $('#o-res').value }; save(); syncReminders(); closeSheet(); render(); toast(tt('OGTT kaydedildi', 'OGTT saved'));
  }
});

// Gün değişince (uygulama arka plandan dönünce) "bugün"ü güncelle
let lastToday = dkey(today());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  const k = dkey(today());
  if (k !== lastToday) { if (ui.day === lastToday) ui.day = k; lastToday = k; render(); }
});

// Tanıtım modu: örnek gebe profili ve 14 günlük örnek ölçümlerle açılır
if (MODE === 'demo' && hashTok.includes('doctor')) state.role = 'doctor';
if (MODE === 'demo' && !state.onboarded && !hashTok.includes('doctor')) {
  state.onboarded = true;
  state.consent = { date: fmtFull(today()), version: '1.0' };
  state.profile = { name: tt('Ayşe Yılmaz (örnek)', 'Emma Smith (sample)'), dueDate: dkey(addDays(today(), 66)), birthDate: '', doctor: tt('Dr. Elif Kaya', 'Dr Sarah Jones'), height: '164', preWeight: '62', curWeight: '71' };
  loadDemo();
}

if (WEB && hashTok.includes('kur')) ui.install = true; // …/#kur doğrudan kurulum ekranını açar
render();
checkVersion();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkVersion(); });
if (WEB && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(e => console.warn('sw', e));
if (state.onboarded) syncReminders(false);
careInit();
openLink();
})();
