const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SUPABASE_URL = (process.env.SUPABASE_URL || 'https://jbvsfvhrmsbyhnfqlbfr.supabase.co').replace(/\/+$/, '');
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || '';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

const DATA_DIR = path.join(__dirname, '..', 'data');
const LOCAL_AUTH_FILE = path.join(DATA_DIR, 'aqt-local-auth.json');

function isSupabaseConfigured() {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY && SUPABASE_SERVICE_ROLE_KEY);
}

function makeSlug(seed) {
  const base = String(seed || 'streamer')
    .toLowerCase()
    .replace(/@.*/, '')
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 20) || 'streamer';
  return `${base}_${crypto.randomBytes(2).toString('hex')}`;
}

function makeOverlayKey() {
  return `aqt_${crypto.randomBytes(12).toString('hex')}`;
}

function hashPasswordLocal(password, salt) {
  return crypto.scryptSync(String(password), salt, 64).toString('hex');
}

class SupabaseStore {
  constructor() {
    this.localAuth = { users: [], sessions: {}, profiles: {} };
    this._loadLocal();
  }

  _loadLocal() {
    try {
      if (fs.existsSync(LOCAL_AUTH_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(LOCAL_AUTH_FILE, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          this.localAuth = {
            users: Array.isArray(parsed.users) ? parsed.users : [],
            sessions: parsed.sessions || {},
            profiles: parsed.profiles || {},
          };
        }
      }
    } catch (err) {
      console.error('[SupabaseStore] Local load error:', err.message);
    }
  }

  _saveLocal() {
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(LOCAL_AUTH_FILE, JSON.stringify(this.localAuth, null, 2), 'utf8');
    } catch (err) {
      console.error('[SupabaseStore] Local save error:', err.message);
    }
  }

  async _sbFetch(apiPath, { method = 'GET', key = SUPABASE_SERVICE_ROLE_KEY, bearer = null, body = null, headers = {} } = {}) {
    const res = await fetch(`${SUPABASE_URL}${apiPath}`, {
      method,
      headers: {
        apikey: key,
        Authorization: `Bearer ${bearer || key}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch (_) {
      json = { raw: text };
    }
    return { ok: res.ok, status: res.status, data: json };
  }

  async signUp({ email, password, displayName }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !password || String(password).length < 6) {
      throw new Error('กรุณากรอกอีเมลและรหัสผ่านอย่างน้อย 6 ตัวอักษร');
    }

    if (isSupabaseConfigured()) {
      const res = await this._sbFetch('/auth/v1/signup', {
        method: 'POST',
        key: SUPABASE_ANON_KEY,
        bearer: SUPABASE_ANON_KEY,
        body: {
          email: cleanEmail,
          password,
          data: { display_name: String(displayName || cleanEmail.split('@')[0]).trim() },
        },
      });
      if (!res.ok) {
        throw new Error(res.data?.msg || res.data?.error_description || res.data?.message || 'สมัครสมาชิกไม่สำเร็จ');
      }
      const user = res.data?.user;
      const token = res.data?.access_token || null;
      let profile = null;
      if (user?.id) {
        profile = await this.getOrCreateProfile({
          id: user.id,
          email: user.email || cleanEmail,
          displayName: displayName || cleanEmail.split('@')[0],
        });
      }
      return {
        token,
        needsEmailConfirm: !token,
        user: user ? { id: user.id, email: user.email || cleanEmail } : null,
        profile,
      };
    }

    // Local fallback when SUPABASE_SERVICE_ROLE_KEY is not configured yet
    if (this.localAuth.users.some((u) => u.email === cleanEmail)) {
      throw new Error('อีเมลนี้ถูกใช้งานแล้ว');
    }
    const id = crypto.randomUUID();
    const salt = crypto.randomBytes(16).toString('hex');
    const userRec = {
      id,
      email: cleanEmail,
      salt,
      passwordHash: hashPasswordLocal(password, salt),
      displayName: String(displayName || cleanEmail.split('@')[0]).trim(),
    };
    this.localAuth.users.push(userRec);
    const token = `local_${crypto.randomBytes(24).toString('hex')}`;
    this.localAuth.sessions[token] = { userId: id, email: cleanEmail, createdAt: Date.now() };
    const profile = await this.getOrCreateProfile({
      id,
      email: cleanEmail,
      displayName: userRec.displayName,
    });
    this._saveLocal();
    return { token, needsEmailConfirm: false, user: { id, email: cleanEmail }, profile };
  }

  async signIn({ email, password }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !password) {
      throw new Error('กรุณากรอกอีเมลและรหัสผ่าน');
    }

    if (isSupabaseConfigured()) {
      const res = await this._sbFetch('/auth/v1/token?grant_type=password', {
        method: 'POST',
        key: SUPABASE_ANON_KEY,
        bearer: SUPABASE_ANON_KEY,
        body: { email: cleanEmail, password },
      });
      if (!res.ok) {
        throw new Error(res.data?.error_description || res.data?.msg || 'อีเมลหรือรหัสผ่านไม่ถูกต้อง');
      }
      const user = res.data?.user;
      const token = res.data?.access_token;
      const profile = await this.getOrCreateProfile({
        id: user.id,
        email: user.email || cleanEmail,
        displayName: user.user_metadata?.display_name || cleanEmail.split('@')[0],
      });
      return { token, user: { id: user.id, email: user.email || cleanEmail }, profile };
    }

    // Local fallback
    const userRec = this.localAuth.users.find((u) => u.email === cleanEmail);
    if (!userRec || hashPasswordLocal(password, userRec.salt) !== userRec.passwordHash) {
      throw new Error('อีเมลหรือรหัสผ่านไม่ถูกต้อง');
    }
    const token = `local_${crypto.randomBytes(24).toString('hex')}`;
    this.localAuth.sessions[token] = { userId: userRec.id, email: userRec.email, createdAt: Date.now() };
    const profile = await this.getOrCreateProfile({
      id: userRec.id,
      email: userRec.email,
      displayName: userRec.displayName,
    });
    this._saveLocal();
    return { token, user: { id: userRec.id, email: userRec.email }, profile };
  }

  async verifyToken(token) {
    if (!token) return null;

    if (isSupabaseConfigured()) {
      const res = await this._sbFetch('/auth/v1/user', {
        method: 'GET',
        key: SUPABASE_ANON_KEY,
        bearer: token,
      });
      if (!res.ok || !res.data?.id) return null;
      return {
        id: res.data.id,
        email: res.data.email || '',
        displayName: res.data.user_metadata?.display_name || (res.data.email || '').split('@')[0],
      };
    }

    const sess = this.localAuth.sessions[token];
    if (!sess) return null;
    const u = this.localAuth.users.find((x) => x.id === sess.userId);
    if (!u) return null;
    return { id: u.id, email: u.email, displayName: u.displayName };
  }

  async revokeToken(token) {
    if (!token) return;
    if (!isSupabaseConfigured() && this.localAuth.sessions[token]) {
      delete this.localAuth.sessions[token];
      this._saveLocal();
    }
  }

  async getOrCreateProfile({ id, email, displayName }) {
    if (isSupabaseConfigured()) {
      const existing = await this._sbFetch(`/rest/v1/AQT_profiles?user_id=eq.${encodeURIComponent(id)}&select=*`, {
        method: 'GET',
      });
      if (existing.ok && Array.isArray(existing.data) && existing.data[0]) {
        return existing.data[0];
      }
      const row = {
        user_id: id,
        email: String(email || ''),
        display_name: String(displayName || (email || 'Streamer').split('@')[0]),
        slug: makeSlug(displayName || email),
        overlay_key: makeOverlayKey(),
        tiktok_username: '',
        plan: 'free',
        is_active: true,
      };
      const created = await this._sbFetch('/rest/v1/AQT_profiles', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: row,
      });
      if (created.ok && Array.isArray(created.data) && created.data[0]) {
        return created.data[0];
      }
      return row;
    }

    if (this.localAuth.profiles[id]) {
      return this.localAuth.profiles[id];
    }
    const row = {
      user_id: id,
      email: String(email || ''),
      display_name: String(displayName || (email || 'Streamer').split('@')[0]),
      slug: makeSlug(displayName || email),
      overlay_key: makeOverlayKey(),
      tiktok_username: '',
      plan: 'free',
      is_active: true,
    };
    this.localAuth.profiles[id] = row;
    this._saveLocal();
    return row;
  }

  async getProfileByUserId(userId) {
    if (!userId) return null;
    if (isSupabaseConfigured()) {
      const res = await this._sbFetch(`/rest/v1/AQT_profiles?user_id=eq.${encodeURIComponent(userId)}&select=*`);
      return res.ok && Array.isArray(res.data) ? res.data[0] || null : null;
    }
    return this.localAuth.profiles[userId] || null;
  }

  async getProfileBySlug(slug) {
    const clean = String(slug || '').trim().toLowerCase();
    if (!clean) return null;
    if (isSupabaseConfigured()) {
      const res = await this._sbFetch(`/rest/v1/AQT_profiles?slug=eq.${encodeURIComponent(clean)}&select=*`);
      return res.ok && Array.isArray(res.data) ? res.data[0] || null : null;
    }
    return Object.values(this.localAuth.profiles).find((p) => p.slug === clean) || null;
  }

  async getProfileByOverlayKey(key) {
    const clean = String(key || '').trim();
    if (!clean) return null;
    if (isSupabaseConfigured()) {
      const res = await this._sbFetch(`/rest/v1/AQT_profiles?overlay_key=eq.${encodeURIComponent(clean)}&select=*`);
      return res.ok && Array.isArray(res.data) ? res.data[0] || null : null;
    }
    return Object.values(this.localAuth.profiles).find((p) => p.overlay_key === clean) || null;
  }

  async updateProfile(userId, patch) {
    const cleanPatch = {};
    if (patch.display_name !== undefined) cleanPatch.display_name = String(patch.display_name).trim().slice(0, 60);
    if (patch.tiktok_username !== undefined) cleanPatch.tiktok_username = String(patch.tiktok_username).trim().replace(/^@+/, '').slice(0, 50);
    if (patch.slug !== undefined) {
      const s = String(patch.slug).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32);
      if (!s || s.length < 3) throw new Error('Slug ต้องมีอย่างน้อย 3 ตัวอักษร (a-z, 0-9, _)');
      cleanPatch.slug = s;
    }
    if (patch.rotateKey) cleanPatch.overlay_key = makeOverlayKey();
    cleanPatch.updated_at = new Date().toISOString();

    if (isSupabaseConfigured()) {
      const res = await this._sbFetch(`/rest/v1/AQT_profiles?user_id=eq.${encodeURIComponent(userId)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: cleanPatch,
      });
      if (!res.ok) {
        throw new Error(res.data?.message || 'อัปเดตโปรไฟล์ไม่สำเร็จ (Slug อาจซ้ำกับผู้อื่น)');
      }
      return Array.isArray(res.data) ? res.data[0] : null;
    }

    const cur = this.localAuth.profiles[userId];
    if (!cur) throw new Error('ไม่พบโปรไฟล์');
    if (cleanPatch.slug && Object.values(this.localAuth.profiles).some((p) => p.user_id !== userId && p.slug === cleanPatch.slug)) {
      throw new Error('Slug นี้ถูกใช้งานแล้ว');
    }
    this.localAuth.profiles[userId] = { ...cur, ...cleanPatch };
    this._saveLocal();
    return this.localAuth.profiles[userId];
  }

  async loadTenantState(userId) {
    if (!isSupabaseConfigured() || !userId || userId === 'default') return null;
    const res = await this._sbFetch(`/rest/v1/AQT_tenant_states?user_id=eq.${encodeURIComponent(userId)}&select=*`);
    if (res.ok && Array.isArray(res.data) && res.data[0]) {
      return res.data[0];
    }
    return null;
  }

  async saveTenantState(userId, partial) {
    if (!isSupabaseConfigured() || !userId || userId === 'default') return;
    await this._sbFetch('/rest/v1/AQT_tenant_states', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates' },
      body: {
        user_id: userId,
        ...partial,
        updated_at: new Date().toISOString(),
      },
    }).catch((err) => {
      console.error('[SupabaseStore] Save tenant state error:', err.message);
    });
  }
}

module.exports = {
  SupabaseStore,
  isSupabaseConfigured,
  SUPABASE_URL,
};
