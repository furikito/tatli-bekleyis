/* =========================================================
   Tatlı Bekleyiş — bulut katmanı (hekim modu)
   İki uygulama:
     * SupabaseCloud: config.js'de sunucu adresi ve anahtarı varsa gerçek sunucu
     * DemoCloud:     sunucu tanımlı değilse, tüm özellikleri bu cihazda örnek
                      verilerle çalıştıran deneme modu (tanıtım ve test için)
   Uygulama yalnızca window.Cloud arayüzünü kullanır.
   ========================================================= */
'use strict';
(() => {

const CFG = window.TB_CONFIG || {};
const pad = n => String(n).padStart(2, '0');
const dkey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const today = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
const nowIso = () => new Date().toISOString();

/* E-postadaki onay / şifre yenileme bağlantısı siteye #access_token=... ile döner.
   Anahtar okunur okunmaz adres çubuğundan ve geçmişten silinir, yalnızca bellekte kalır. */
const readLink = () => {
  if (!/(^|[#&])(access_token|error_code|error)=/.test(location.hash)) return null;
  const h = new URLSearchParams(location.hash.slice(1));
  try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { location.hash = ''; }
  if (h.get('error') || h.get('error_code')) return { type: 'error', code: h.get('error_code') || h.get('error') };
  return { type: h.get('type') || '', access_token: h.get('access_token'), refresh_token: h.get('refresh_token') };
};
window.CloudLink = readLink();

class CloudError extends Error { constructor(code, msg) { super(msg || code); this.code = code; } }

/* ---------------------------------------------------------
   Gerçek sunucu: Supabase
   --------------------------------------------------------- */
class SupabaseCloud {
  constructor(url, key) {
    this.mode = 'server';
    this.sb = window.supabase.createClient(url, key, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: 'tb_auth', detectSessionInUrl: false },
      realtime: { params: { eventsPerSecond: 5 } },
    });
    this._uid = null;
  }
  _err(e) {
    const m = String((e && (e.message || e.error_description || e.msg)) || e || '');
    if (/Failed to fetch|NetworkError|network|Load failed|fetch/i.test(m)) return new CloudError('network', m);
    if (/Invalid login credentials/i.test(m)) return new CloudError('invalid_credentials', m);
    if (/already registered|already exists|User already/i.test(m)) return new CloudError('email_taken', m);
    if (/different from the old password|same_password/i.test(m)) return new CloudError('same_password', m);
    if (/Password should be|weak_password|at least 6/i.test(m)) return new CloudError('weak_password', m);
    if (/Email not confirmed/i.test(m)) return new CloudError('email_not_confirmed', m);
    if (/doctor_not_found/.test(m)) return new CloudError('doctor_not_found', m);
    if (/only_patients/.test(m)) return new CloudError('only_patients', m);
    if (/not_allowed|row-level security|permission denied/i.test(m)) return new CloudError('not_allowed', m);
    if (/rate limit|too many|for security purposes/i.test(m)) return new CloudError('rate_limited', m);
    return new CloudError('unknown', m);
  }
  async _q(p) { const { data, error } = await p; if (error) throw this._err(error); return data; }
  async session() {
    const { data } = await this.sb.auth.getSession();
    const s = data && data.session;
    this._uid = s ? s.user.id : null;
    return s ? { userId: s.user.id, email: s.user.email } : null;
  }
  async signUp(email, password) {
    const { data, error } = await this.sb.auth.signUp({ email, password });
    if (error) throw this._err(error);
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) throw new CloudError('email_taken');
    if (!data.session) return { needsConfirm: true };
    this._uid = data.session.user.id;
    return { userId: data.session.user.id, email };
  }
  async signIn(email, password) {
    const { data, error } = await this.sb.auth.signInWithPassword({ email, password });
    if (error) throw this._err(error);
    this._uid = data.user.id;
    return { userId: data.user.id, email: data.user.email };
  }
  async signOut() { this.unsubscribe(); await this.sb.auth.signOut(); this._uid = null; }
  async resetPassword(email) { await this._q(this.sb.auth.resetPasswordForEmail(email)); }
  /* Yenileme bağlantısı: ayrı ve kaydedilmeyen bir oturum kullanır, cihazdaki oturuma dokunmaz. */
  async openRecovery(link) {
    const fail = e => { const c = this._err(e); return c.code === 'unknown' && /session|JWT|token|expired|claim/i.test(c.message) ? new CloudError('link_expired', c.message) : c; };
    const tmp = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'tb_recovery' },
    });
    const { data, error } = await tmp.auth.setSession({ access_token: link.access_token || '', refresh_token: link.refresh_token || '' });
    if (error) throw fail(error);
    if (!data || !data.user) throw new CloudError('link_expired');
    return {
      email: data.user.email,
      save: async password => {
        const r = await tmp.auth.updateUser({ password });
        if (r.error) throw fail(r.error);
        try { await tmp.auth.signOut({ scope: 'local' }); } catch (e) { /* şifre zaten değişti */ }
      },
    };
  }
  async profile() { return this._q(this.sb.from('profiles').select('*').eq('id', this._uid).maybeSingle()); }
  async ensureProfile(role, fields) {
    let p = await this.profile();
    if (p && p.role !== role) throw new CloudError('wrong_role');
    if (!p) p = await this._q(this.sb.from('profiles').insert({ id: this._uid, role, ...fields }).select().single());
    else if (fields && Object.keys(fields).length) p = await this._q(this.sb.from('profiles').update(fields).eq('id', this._uid).select().single());
    return p;
  }
  async updateProfile(fields) { return this._q(this.sb.from('profiles').update(fields).eq('id', this._uid).select().single()); }

  /* hasta */
  async findDoctor(code) { const r = await this._q(this.sb.rpc('find_doctor', { p_code: code })); return r && r[0] || null; }
  async linkDoctor(code, p) { return this._q(this.sb.rpc('link_doctor', { p_code: code, p_glucose: p.glucose, p_food: p.food, p_messages: p.messages })); }
  async setPermissions(linkId, p) { return this._q(this.sb.rpc('set_link_permissions', { p_link: linkId, p_glucose: p.glucose, p_food: p.food, p_messages: p.messages, p_active: p.active !== false })); }
  async myLinks() {
    return this._q(this.sb.from('care_links')
      .select('*, doctor:profiles!care_links_doctor_id_fkey(full_name,title,institution,doctor_code)')
      .eq('patient_id', this._uid).order('created_at'));
  }
  async upsertReadings(rows) {
    if (!rows.length) return;
    await this._q(this.sb.from('readings').upsert(rows.map(r => ({ ...r, patient_id: this._uid })), { onConflict: 'patient_id,day,slot' }));
  }
  async deleteReading(day, slot) { await this._q(this.sb.from('readings').delete().eq('patient_id', this._uid).eq('day', day).eq('slot', slot)); }
  async upsertMeals(rows) {
    if (!rows.length) return;
    await this._q(this.sb.from('meals').upsert(rows.map(r => ({ ...r, patient_id: this._uid })), { onConflict: 'patient_id,client_id' }));
  }
  async deleteMeal(clientId) { await this._q(this.sb.from('meals').delete().eq('patient_id', this._uid).eq('client_id', clientId)); }
  async myAlerts(since) { return this._q(this.sb.from('alerts').select('*').eq('patient_id', this._uid).gte('day', since).order('created_at', { ascending: false })); }
  // Aynı hesabın diğer cihazlarından gelen kayıtlar (sunucu bir istekte en çok 1000 satır verir)
  async _mine(table, since) {
    const out = [];
    for (let i = 0; ; i += 1000) {
      const rows = await this._q(this.sb.from(table).select('*').eq('patient_id', this._uid).gte('day', since).order('id').range(i, i + 999));
      out.push(...rows); if (rows.length < 1000) return out;
    }
  }
  async myReadings(since) { return this._mine('readings', since); }
  async myMeals(since) { return this._mine('meals', since); }
  async deleteAccount() { await this._q(this.sb.rpc('delete_my_account')); await this.signOut(); }

  /* hekim */
  async overview() { return this._q(this.sb.rpc('doctor_overview')); }
  async patientData(patientId, since) {
    const [profile, readings, meals] = await Promise.all([
      this._q(this.sb.from('profiles').select('*').eq('id', patientId).maybeSingle()),
      this._q(this.sb.from('readings').select('*').eq('patient_id', patientId).gte('day', since).order('day')),
      this._q(this.sb.from('meals').select('*').eq('patient_id', patientId).gte('day', since).order('logged_at')),
    ]);
    return { profile, readings, meals };
  }
  async setThresholds(linkId, high, low) { return this._q(this.sb.rpc('set_link_thresholds', { p_link: linkId, p_high: high, p_low: low })); }
  async alerts() {
    return this._q(this.sb.from('alerts').select('*, patient:profiles!alerts_patient_id_fkey(full_name)')
      .eq('doctor_id', this._uid).order('created_at', { ascending: false }).limit(200));
  }
  async ackAlerts(ids) { return this._q(this.sb.rpc('ack_alerts', { p_ids: ids })); }

  /* mesajlar */
  async messages(linkId) { return this._q(this.sb.from('messages').select('*').eq('link_id', linkId).order('created_at').limit(500)); }
  async sendMessage(linkId, body) { return this._q(this.sb.from('messages').insert({ link_id: linkId, sender_id: this._uid, body }).select().single()); }
  async markRead(linkId) { return this._q(this.sb.rpc('mark_read', { p_link: linkId })); }
  async unreadCounts() { const r = await this._q(this.sb.rpc('unread_counts')); return Object.fromEntries((r || []).map(x => [x.link_id, x.unread])); }

  /* gerçek zamanlı */
  subscribe(cb) {
    this.unsubscribe();
    const ch = this.sb.channel('tb-' + this._uid);
    const on = (table, event) => ch.on('postgres_changes', { event, schema: 'public', table }, p => cb({ table, type: p.eventType, row: p.new && Object.keys(p.new).length ? p.new : p.old }));
    on('messages', 'INSERT'); on('alerts', '*'); on('care_links', '*'); on('readings', '*'); on('meals', '*'); on('profiles', 'UPDATE');
    ch.subscribe();
    this._ch = ch;
  }
  unsubscribe() { if (this._ch) { this.sb.removeChannel(this._ch); this._ch = null; } }
}

/* ---------------------------------------------------------
   Deneme modu: aynı arayüz, veriler bu cihazda
   --------------------------------------------------------- */
const DEMO_KEY = 'tb_demo_cloud_v1';
const DEMO_DOCTOR = { email: 'demo.hekim@tatlibekleyis.app', password: 'demo1234', code: 'TB4K7Q' };

class DemoCloud {
  constructor() {
    this.mode = 'demo';
    this.listeners = [];
    this.sk = 'tb_demo_session_' + (location.hash.slice(1).replace(/[^a-z-]/gi, '') || 'app');
    this.db = this._load() || this._seed();
    delete this.db.session;
    this._save();
    // Aynı tarayıcıdaki diğer pencerelerden (ör. tanıtım sayfasındaki ikinci telefon) gelen değişiklikler
    window.addEventListener('storage', e => {
      if (e.key !== DEMO_KEY) return;
      const old = this.db, nu = this._load(); if (!nu) return;
      this.db = nu;
      const seen = new Set(old.messages.map(m => m.id)), seenA = new Map(old.alerts.map(a => [a.id, a.value_mgdl]));
      nu.messages.filter(m => !seen.has(m.id)).forEach(m => this._emit({ table: 'messages', type: 'INSERT', row: m }));
      nu.alerts.filter(a => seenA.get(a.id) !== a.value_mgdl && !a.ack_at).forEach(a => this._emit({ table: 'alerts', type: 'INSERT', row: a }));
      this._emit({ table: 'any', type: 'SYNC' });
    });
  }
  _load() { try { return JSON.parse(localStorage.getItem(DEMO_KEY)); } catch (e) { return null; } }
  _save() { try { localStorage.setItem(DEMO_KEY, JSON.stringify(this.db)); } catch (e) { } }
  _wait(x) { return new Promise(r => setTimeout(() => r(x), 120)); }
  _emit(ev) { this.listeners.forEach(f => { try { f(ev); } catch (e) { console.warn(e); } }); }
  _change(table, type, row) { this._save(); setTimeout(() => this._emit({ table, type, row }), 30); }
  get _uid() { try { return localStorage.getItem(this.sk) || null; } catch (e) { return null; } }
  _setSession(id) { try { if (id) localStorage.setItem(this.sk, id); else localStorage.removeItem(this.sk); } catch (e) { } }
  _need() { if (!this._uid) throw new CloudError('not_signed_in'); return this._uid; }
  _prof(id) { return this.db.profiles[id] || null; }

  _seed() {
    const db = { users: [], profiles: {}, links: [], readings: [], meals: [], messages: [], alerts: [] };
    const docId = uuid();
    db.users.push({ id: docId, email: DEMO_DOCTOR.email, password: DEMO_DOCTOR.password });
    db.profiles[docId] = { id: docId, role: 'doctor', full_name: 'Elif Kaya', title: 'Op. Dr.', institution: 'Örnek Eğitim ve Araştırma Hastanesi', doctor_code: DEMO_DOCTOR.code, lang: 'tr', created_at: nowIso() };
    const t = today(), rnd = (a, b) => Math.round(a + Math.random() * (b - a));
    const mk = (name, dueIn, profile) => {
      const id = uuid();
      db.users.push({ id, email: `${name.split(' ')[0].toLowerCase()}@ornek.app`, password: 'demo1234' });
      db.profiles[id] = { id, role: 'patient', full_name: name, due_date: dkey(addDays(t, dueIn)), pp_mode: '1h', targets: { fasting: 95, pp1: 140, pp2: 120, hypo: 70 }, created_at: nowIso(), ...profile };
      const link = { id: uuid(), patient_id: id, doctor_id: docId, status: 'active', share_glucose: true, share_food: true, allow_messages: true, high_threshold: 200, low_threshold: 54, created_at: addDays(t, -13).toISOString(), updated_at: nowIso() };
      db.links.push(link);
      return { id, link };
    };
    const P = [
      mk('Zeynep Demir', 52, { height_cm: 162, pre_weight_kg: 64, cur_weight_kg: 72 }),
      mk('Merve Aydın', 31, { height_cm: 170, pre_weight_kg: 78, cur_weight_kg: 86 }),
      mk('Selin Arslan', 74, { height_cm: 158, pre_weight_kg: 55, cur_weight_kg: 60 }),
    ];
    const profiles = [{ f: [78, 92], p: [105, 138], hi: .06 }, { f: [92, 108], p: [125, 168], hi: .25 }, { f: [76, 90], p: [100, 132], hi: 0 }];
    P.forEach(({ id }, k) => {
      const pr = profiles[k];
      for (let i = 13; i >= 0; i--) {
        const day = dkey(addDays(t, -i));
        if (Math.random() < .08) continue;
        db.readings.push({ id: uuid(), patient_id: id, day, slot: 'fasting', value_mgdl: rnd(...pr.f), taken_at: `07:${pad(rnd(10, 50))}`, updated_at: nowIso() });
        [['breakfast', '09'], ['lunch', '14'], ['dinner', '20']].forEach(([slot, h]) => {
          if (i === 0 && slot !== 'breakfast') return;
          if (Math.random() < .1) return;
          db.readings.push({ id: uuid(), patient_id: id, day, slot, value_mgdl: Math.random() < pr.hi ? rnd(150, 190) : rnd(...pr.p), pp_mode: '1h', taken_at: `${h}:${pad(rnd(0, 45))}`, updated_at: nowIso() });
        });
        if (i < 5) [['breakfast', 22, 14, 12], ['lunch', 42, 22, 16], ['dinner', 38, 26, 18]].forEach(([meal, c, p, f], j) => db.meals.push({ id: uuid(), patient_id: id, client_id: 'seed' + i + j, day, meal, items: [{ name: meal === 'breakfast' ? 'Yumurta, peynir, tam buğday ekmeği' : meal === 'lunch' ? 'Mercimek çorbası, bulgur pilavı, salata' : 'Zeytinyağlı sebze, yoğurt, ekmek', portion: '', carb: c + rnd(-6, 12), p, f }], carb_g: c + rnd(-6, 12), protein_g: p, fat_g: f, logged_at: addDays(t, -i).toISOString() }));
      }
    });
    // Merve için yüksek bir değer ve uyarı
    const m = P[1];
    const hiDay = dkey(t);
    db.readings = db.readings.filter(r => !(r.patient_id === m.id && r.day === hiDay && r.slot === 'breakfast'));
    db.readings.push({ id: uuid(), patient_id: m.id, day: hiDay, slot: 'breakfast', value_mgdl: 236, pp_mode: '1h', taken_at: '09:40', note: 'Kahvaltıda simit ve çay', updated_at: nowIso() });
    db.alerts.push({ id: uuid(), link_id: m.link.id, patient_id: m.id, doctor_id: docId, kind: 'high', value_mgdl: 236, threshold: 200, day: hiDay, slot: 'breakfast', taken_at: '09:40', created_at: nowIso(), ack_at: null });
    db.messages.push(
      { id: uuid(), link_id: P[0].link.id, sender_id: docId, body: 'Merhaba Zeynep Hanım, son bir haftadır değerleriniz çok iyi. Böyle devam edin.', created_at: addDays(t, -2).toISOString(), read_at: addDays(t, -2).toISOString() },
      { id: uuid(), link_id: P[0].link.id, sender_id: P[0].id, body: 'Teşekkür ederim hocam 🙏', created_at: addDays(t, -2).toISOString(), read_at: addDays(t, -1).toISOString() },
      { id: uuid(), link_id: m.link.id, sender_id: m.id, body: 'Hocam bu sabah kahvaltıdan sonra şekerim yüksek çıktı, ne yapmalıyım?', created_at: nowIso(), read_at: null });
    return db;
  }

  async session() { await this._wait(); const id = this._uid; if (!id) return null; const u = this.db.users.find(x => x.id === id); return u ? { userId: id, email: u.email } : null; }
  async signUp(email, password) {
    await this._wait();
    email = String(email).trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new CloudError('invalid_email');
    if (String(password).length < 6) throw new CloudError('weak_password');
    if (this.db.users.some(u => u.email === email)) throw new CloudError('email_taken');
    const id = uuid(); this.db.users.push({ id, email, password }); this._setSession(id); this._save();
    return { userId: id, email };
  }
  async signIn(email, password) {
    await this._wait();
    const u = this.db.users.find(x => x.email === String(email).trim().toLowerCase() && x.password === password);
    if (!u) throw new CloudError('invalid_credentials');
    this._setSession(u.id);
    return { userId: u.id, email: u.email };
  }
  async signOut() { this.unsubscribe(); this._setSession(null); }
  async resetPassword() { await this._wait(); }
  async profile() { await this._wait(); return this._prof(this._uid); }
  async ensureProfile(role, fields = {}) {
    const id = this._need(); let p = this._prof(id);
    if (p && p.role !== role) throw new CloudError('wrong_role');
    if (!p) {
      p = { id, role, full_name: '', title: '', institution: '', lang: 'tr', pp_mode: '1h', created_at: nowIso() };
      if (role === 'doctor') { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let c; do { c = Array.from({ length: 6 }, () => A[Math.floor(Math.random() * A.length)]).join(''); } while (Object.values(this.db.profiles).some(x => x.doctor_code === c)); p.doctor_code = c; }
    }
    const { role: _r, doctor_code: _c, id: _i, ...safe } = fields;
    this.db.profiles[id] = { ...p, ...safe, updated_at: nowIso() }; this._save();
    return this.db.profiles[id];
  }
  async updateProfile(fields) { return this.ensureProfile(this._prof(this._need()).role, fields); }

  _activeLinks(pid, scope) { return this.db.links.filter(l => l.patient_id === pid && l.status === 'active' && (!scope || l[scope])); }
  _canView(pid, scope) { const me = this._uid; return this.db.links.some(l => l.patient_id === pid && l.doctor_id === me && l.status === 'active' && (scope === 'profile' || l[scope])); }
  _isPatient() { const p = this._prof(this._uid); return p && p.role === 'patient'; }

  async findDoctor(code) {
    await this._wait(); this._need();
    if (!this._isPatient()) return null;
    const d = Object.values(this.db.profiles).find(p => p.role === 'doctor' && p.doctor_code === String(code).trim().toUpperCase());
    return d ? { id: d.id, full_name: d.full_name, title: d.title, institution: d.institution } : null;
  }
  async linkDoctor(code, p) {
    await this._wait(); const me = this._need();
    if (!this._isPatient()) throw new CloudError('only_patients');
    const d = Object.values(this.db.profiles).find(x => x.role === 'doctor' && x.doctor_code === String(code).trim().toUpperCase());
    if (!d) throw new CloudError('doctor_not_found');
    let l = this.db.links.find(x => x.patient_id === me && x.doctor_id === d.id);
    if (!l) { l = { id: uuid(), patient_id: me, doctor_id: d.id, high_threshold: 200, low_threshold: 54, created_at: nowIso() }; this.db.links.push(l); }
    Object.assign(l, { status: 'active', share_glucose: !!p.glucose, share_food: !!p.food, allow_messages: !!p.messages, updated_at: nowIso() });
    this._change('care_links', 'UPDATE', l);
    return { ...l };
  }
  async setPermissions(linkId, p) {
    await this._wait(); const me = this._need();
    const l = this.db.links.find(x => x.id === linkId && x.patient_id === me);
    if (!l) throw new CloudError('not_allowed');
    Object.assign(l, { share_glucose: !!p.glucose, share_food: !!p.food, allow_messages: !!p.messages, status: p.active === false ? 'revoked' : 'active', updated_at: nowIso() });
    if (p.active === false || !p.glucose) this.db.alerts = this.db.alerts.filter(a => !(a.link_id === linkId && !a.ack_at));
    this._change('care_links', 'UPDATE', l);
    return { ...l };
  }
  async myLinks() {
    await this._wait(); const me = this._need();
    return this.db.links.filter(l => l.patient_id === me).map(l => { const d = this._prof(l.doctor_id) || {}; return { ...l, doctor: { full_name: d.full_name, title: d.title, institution: d.institution, doctor_code: d.doctor_code } }; });
  }
  _alertFor(r, type) {
    if (type === 'DELETE') { this.db.alerts = this.db.alerts.filter(a => !(a.patient_id === r.patient_id && a.day === r.day && a.slot === r.slot && !a.ack_at)); return; }
    this._activeLinks(r.patient_id, 'share_glucose').forEach(l => {
      const kind = r.value_mgdl >= l.high_threshold ? 'high' : r.value_mgdl < l.low_threshold ? 'low' : null;
      const i = this.db.alerts.findIndex(a => a.link_id === l.id && a.day === r.day && a.slot === r.slot);
      if (kind) {
        const a = { id: i >= 0 ? this.db.alerts[i].id : uuid(), link_id: l.id, patient_id: r.patient_id, doctor_id: l.doctor_id, kind, value_mgdl: r.value_mgdl, threshold: kind === 'high' ? l.high_threshold : l.low_threshold, day: r.day, slot: r.slot, taken_at: r.taken_at, created_at: nowIso(), ack_at: null };
        if (i >= 0) { if (this.db.alerts[i].value_mgdl === r.value_mgdl) return; this.db.alerts[i] = a; } else this.db.alerts.push(a);
        this._change('alerts', 'INSERT', a);
      } else if (i >= 0 && !this.db.alerts[i].ack_at) this.db.alerts.splice(i, 1);
    });
  }
  async upsertReadings(rows) {
    await this._wait(); const me = this._need();
    rows.forEach(r => {
      const i = this.db.readings.findIndex(x => x.patient_id === me && x.day === r.day && x.slot === r.slot);
      const row = { id: i >= 0 ? this.db.readings[i].id : uuid(), ...r, patient_id: me, updated_at: nowIso() };
      const changed = i < 0 || this.db.readings[i].value_mgdl !== row.value_mgdl;
      if (i >= 0) this.db.readings[i] = row; else this.db.readings.push(row);
      if (changed) this._alertFor(row, i >= 0 ? 'UPDATE' : 'INSERT');
      this._change('readings', i >= 0 ? 'UPDATE' : 'INSERT', row);
    });
  }
  async deleteReading(day, slot) {
    await this._wait(); const me = this._need();
    const r = this.db.readings.find(x => x.patient_id === me && x.day === day && x.slot === slot);
    this.db.readings = this.db.readings.filter(x => x !== r);
    if (r) { this._alertFor(r, 'DELETE'); this._change('readings', 'DELETE', r); }
  }
  async upsertMeals(rows) {
    await this._wait(); const me = this._need();
    rows.forEach(m => { const i = this.db.meals.findIndex(x => x.patient_id === me && x.client_id === m.client_id); const row = { id: i >= 0 ? this.db.meals[i].id : uuid(), logged_at: nowIso(), ...m, patient_id: me }; if (i >= 0) this.db.meals[i] = row; else this.db.meals.push(row); });
    this._save();
  }
  async deleteMeal(clientId) { await this._wait(); const me = this._need(); this.db.meals = this.db.meals.filter(x => !(x.patient_id === me && x.client_id === clientId)); this._save(); }
  async myAlerts(since) { await this._wait(); const me = this._need(); return this.db.alerts.filter(a => a.patient_id === me && a.day >= since); }
  async myReadings(since) { await this._wait(); const me = this._need(); return this.db.readings.filter(r => r.patient_id === me && r.day >= since); }
  async myMeals(since) { await this._wait(); const me = this._need(); return this.db.meals.filter(r => r.patient_id === me && r.day >= since); }
  async deleteAccount() {
    await this._wait(); const me = this._need();
    const links = this.db.links.filter(l => l.patient_id === me || l.doctor_id === me).map(l => l.id);
    this.db.users = this.db.users.filter(u => u.id !== me); delete this.db.profiles[me];
    this.db.links = this.db.links.filter(l => !links.includes(l.id));
    ['readings', 'meals'].forEach(k => { this.db[k] = this.db[k].filter(x => x.patient_id !== me); });
    this.db.messages = this.db.messages.filter(m => !links.includes(m.link_id));
    this.db.alerts = this.db.alerts.filter(a => !links.includes(a.link_id));
    this._setSession(null); this._save();
  }

  async overview() {
    await this._wait(); const me = this._need();
    const since = dkey(addDays(today(), -6));
    return this.db.links.filter(l => l.doctor_id === me && l.status === 'active').map(l => {
      const p = this._prof(l.patient_id) || {};
      const rs = l.share_glucose ? this.db.readings.filter(r => r.patient_id === l.patient_id) : [];
      const last = rs.slice().sort((a, b) => (b.day + (b.taken_at || '')).localeCompare(a.day + (a.taken_at || '')))[0];
      const r7 = rs.filter(r => r.day >= since);
      return {
        link_id: l.id, patient_id: l.patient_id, full_name: p.full_name, due_date: p.due_date || null, birth_date: p.birth_date || null,
        share_glucose: l.share_glucose, share_food: l.share_food, allow_messages: l.allow_messages,
        high_threshold: l.high_threshold, low_threshold: l.low_threshold, linked_at: l.created_at,
        last_value: last ? last.value_mgdl : null, last_slot: last ? last.slot : null, last_day: last ? last.day : null, last_time: last ? last.taken_at : null,
        n7: r7.length, high7: r7.filter(r => r.value_mgdl >= l.high_threshold).length, low7: r7.filter(r => r.value_mgdl < l.low_threshold).length,
        open_alerts: this.db.alerts.filter(a => a.link_id === l.id && !a.ack_at).length,
        unread: this.db.messages.filter(m => m.link_id === l.id && m.sender_id !== me && !m.read_at).length,
      };
    });
  }
  async patientData(pid, since) {
    await this._wait(); this._need();
    if (!this._canView(pid, 'profile')) return { profile: null, readings: [], meals: [] };
    return {
      profile: { ...this._prof(pid) },
      readings: this._canView(pid, 'share_glucose') ? this.db.readings.filter(r => r.patient_id === pid && r.day >= since) : [],
      meals: this._canView(pid, 'share_food') ? this.db.meals.filter(r => r.patient_id === pid && r.day >= since) : [],
    };
  }
  async setThresholds(linkId, high, low) {
    await this._wait(); const me = this._need();
    const l = this.db.links.find(x => x.id === linkId && x.doctor_id === me && x.status === 'active');
    if (!l || !(high >= 120 && high <= 400) || !(low >= 40 && low <= 90)) throw new CloudError('not_allowed');
    Object.assign(l, { high_threshold: high, low_threshold: low, updated_at: nowIso() });
    this._change('care_links', 'UPDATE', l); return { ...l };
  }
  async alerts() { await this._wait(); const me = this._need(); return this.db.alerts.filter(a => a.doctor_id === me).sort((a, b) => b.created_at.localeCompare(a.created_at)).map(a => ({ ...a, patient: { full_name: (this._prof(a.patient_id) || {}).full_name } })); }
  async ackAlerts(ids) { await this._wait(); const me = this._need(); let n = 0; this.db.alerts.forEach(a => { if (ids.includes(a.id) && a.doctor_id === me && !a.ack_at) { a.ack_at = nowIso(); n++; } }); this._change('alerts', 'UPDATE', null); return n; }

  _party(linkId) { const me = this._uid; return this.db.links.find(l => l.id === linkId && (l.patient_id === me || l.doctor_id === me)); }
  async messages(linkId) { await this._wait(); this._need(); if (!this._party(linkId)) return []; return this.db.messages.filter(m => m.link_id === linkId).sort((a, b) => a.created_at.localeCompare(b.created_at)); }
  async sendMessage(linkId, body) {
    await this._wait(); const me = this._need();
    const l = this._party(linkId);
    if (!l || l.status !== 'active' || !l.allow_messages) throw new CloudError('not_allowed');
    const m = { id: uuid(), link_id: linkId, sender_id: me, body: String(body).slice(0, 2000), created_at: nowIso(), read_at: null };
    this.db.messages.push(m); this._change('messages', 'INSERT', m); return m;
  }
  async markRead(linkId) { await this._wait(); const me = this._need(); let n = 0; this.db.messages.forEach(m => { if (m.link_id === linkId && m.sender_id !== me && !m.read_at && this._party(linkId)) { m.read_at = nowIso(); n++; } }); this._save(); return n; }
  async unreadCounts() { await this._wait(); const me = this._need(); const out = {}; this.db.messages.forEach(m => { if (m.sender_id !== me && !m.read_at && this._party(m.link_id)) out[m.link_id] = (out[m.link_id] || 0) + 1; }); return out; }

  subscribe(cb) { this.unsubscribe(); this._cb = ev => { const me = this._uid; if (!me) return; const r = ev.row; if (r && ev.table === 'messages' && !this._party(r.link_id)) return; if (r && ev.table === 'alerts' && r.doctor_id !== me && r.patient_id !== me) return; cb(ev); }; this.listeners.push(this._cb); }
  unsubscribe() { if (this._cb) { this.listeners = this.listeners.filter(f => f !== this._cb); this._cb = null; } }

  /* Deneme moduna özel: tanıtım hekimi bilgileri ve sıfırlama */
  get demoDoctor() { return DEMO_DOCTOR; }
  reset() { localStorage.removeItem(DEMO_KEY); this.db = this._seed(); this._save(); }
}

const hasServer = !!(CFG.supabaseUrl && CFG.supabaseAnonKey && window.supabase && window.supabase.createClient);
window.Cloud = hasServer ? new SupabaseCloud(CFG.supabaseUrl, CFG.supabaseAnonKey) : new DemoCloud();
window.CloudError = CloudError;
})();
