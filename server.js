const http = require('http');
const path = require('path');
const express = require('express');
const multer = require('multer');
const { Server } = require('socket.io');
const { generatePromptPayQR, verifySlip } = require('./src/paymentService');
const { SupabaseStore, isSupabaseConfigured, SUPABASE_URL } = require('./src/supabaseStore');
const { buildAnnouncementText, synthesizeAnnouncement } = require('./src/ttsService');
const TenantManager = require('./src/tenantManager');

const PORT = Number(process.env.PORT) || 3000;

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 }, // 8MB max
});

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const supabaseStore = new SupabaseStore();
const tenantManager = new TenantManager({ io, supabaseStore });

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  cookieHeader.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx === -1) return;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  });
  return out;
}

function extractToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  const cookies = parseCookies(req.headers.cookie);
  return cookies.aqt_token || null;
}

function extractRefreshToken(req) {
  const cookies = parseCookies(req.headers.cookie);
  return cookies.aqt_refresh || null;
}

function isHttpsRequest(req) {
  return Boolean(req?.secure || req?.headers?.['x-forwarded-proto'] === 'https');
}

function setAuthCookie(res, token, refreshToken = null, req = null) {
  const tokenMaxAge = 7 * 24 * 60 * 60;
  const refreshMaxAge = 30 * 24 * 60 * 60;
  const secureFlag = isHttpsRequest(req) || process.env.NODE_ENV === 'production' ? '; Secure' : '';
  const cookies = [];
  if (token) {
    cookies.push(
      `aqt_token=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${tokenMaxAge}${secureFlag}`
    );
  }
  if (refreshToken) {
    cookies.push(
      `aqt_refresh=${encodeURIComponent(refreshToken)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${refreshMaxAge}${secureFlag}`
    );
  }
  if (cookies.length > 0) {
    res.setHeader('Set-Cookie', cookies);
  }
}

function clearAuthCookie(res, req = null) {
  const secureFlag = isHttpsRequest(req) || process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', [
    `aqt_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureFlag}`,
    `aqt_refresh=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureFlag}`,
  ]);
}

async function resolveAuthenticatedUser(req, res) {
  const token = extractToken(req);
  let user = await supabaseStore.verifyToken(token);
  if (!user) {
    const refreshToken = extractRefreshToken(req);
    if (refreshToken) {
      const refreshed = await supabaseStore.refreshSession(refreshToken);
      if (refreshed?.user) {
        user = refreshed.user;
        setAuthCookie(res, refreshed.token, refreshed.refreshToken, req);
      }
    }
  }
  return user;
}

async function requireAuth(req, res, next) {
  try {
    const user = await resolveAuthenticatedUser(req, res);
    if (!user) {
      return res.status(401).json({ ok: false, error: 'กรุณาเข้าสู่ระบบก่อนใช้งาน' });
    }
    const profile = await supabaseStore.getOrCreateProfile(user);
    if (profile && profile.is_active === false) {
      return res.status(403).json({ ok: false, error: 'บัญชีนี้ถูกระงับการใช้งาน' });
    }
    req.authUser = user;
    req.authProfile = profile;
    req.tenant = await tenantManager.getTenant(user.id);
    next();
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
}

async function resolvePublicTenant(req, res, next) {
  try {
    const key = req.query.key || req.body?.key || '';
    const slug = req.query.u || req.params.slug || req.body?.u || '';
    const token = extractToken(req);
    const refreshToken = extractRefreshToken(req);
    const userId = await tenantManager.resolveUserIdFromRequest({ key, slug, token, refreshToken });
    req.tenant = await tenantManager.getTenant(userId);
    next();
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
}

// ==========================================
// Page Routes
// ==========================================
app.get('/health', (_req, res) => {
  res.status(200).json({ ok: true, supabase: isSupabaseConfigured() });
});

app.get('/login', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

app.get(['/overlay', '/overlay-jar', '/overlay-queue'], (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'overlay.html'));
});

app.get('/overlay-queue-list', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'overlay-queue-list.html'));
});

app.get('/overlay-current', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'overlay-current.html'));
});

app.get('/overlay-marmotto', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'overlay-marmotto.html'));
});

app.get('/overlay-marmotto-gifts', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'overlay-marmotto-gifts.html'));
});

app.get('/overlay-christmas', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'overlay-christmas.html'));
});

app.get('/overlay-newyear2027', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'overlay-newyear2027.html'));
});

app.get('/overlay-custom', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'overlay-custom.html'));
});

app.get('/overlay-gift-alert', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'overlay-gift-alert.html'));
});

app.get(['/overlays', '/tiktok/obsoverlays'], (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'overlays.html'));
});

app.get('/widget/:widgetId', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'widget.html'));
});

const TIK59_DIRECT_PAGES = [
  '/overlay-master', '/screen',
  '/jar-v1', '/jar-gift-v0', '/jar-gift-v1', '/jar-gift-v2', '/jar-gift-v3',
  '/crane-game', '/hit-the-box', '/gifts-show', '/gift-tree', '/snow-globe',
  '/space', '/gift-parachute', '/gift-machine', '/ranking', '/drone-gift',
  '/gift-firework', '/air-dance', '/loy-krathong', '/spin', '/rot-hae',
  '/img-widgets', '/gifts-train', '/pixel-screen', '/throw-gift', '/challenge',
  '/kaiten-sushi', '/gift-swap',
  '/siri', '/translator', '/sound', '/gift-sound', '/hand-tracker',
  '/simulate-gift', '/utilities',
];

app.get(['/tik59', '/tik59/:subpage', ...TIK59_DIRECT_PAGES], (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'tik59.html'));
});

app.get('/tik59-master', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'tik59-master.html'));
});

app.get(['/tik59-game/:gameId', '/games/:gameId.html'], (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'tik59-game.html'));
});

app.get(['/pay', '/pay/:slug'], (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'pay.html'));
});

// ==========================================
// Authentication & Profile APIs (Supabase AQT_profiles + Local Fallback)
// ==========================================
app.get('/api/auth/config', (_req, res) => {
  res.json({
    ok: true,
    supabaseEnabled: isSupabaseConfigured(),
    supabaseUrl: SUPABASE_URL,
  });
});

app.post('/api/auth/register', async (req, res) => {
  try {
    const { email, password, displayName } = req.body || {};
    const out = await supabaseStore.signUp({ email, password, displayName });
    if (out.token) setAuthCookie(res, out.token, out.refreshToken, req);
    res.json({ ok: true, ...out });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body || {};
    const out = await supabaseStore.signIn({ email, password });
    setAuthCookie(res, out.token, out.refreshToken, req);
    res.json({ ok: true, ...out });
  } catch (err) {
    res.status(401).json({ ok: false, error: err.message });
  }
});

app.post('/api/auth/refresh', async (req, res) => {
  const user = await resolveAuthenticatedUser(req, res);
  if (!user) {
    return res.status(401).json({ ok: false, error: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่' });
  }
  res.json({ ok: true, user });
});

app.post('/api/auth/logout', async (req, res) => {
  const token = extractToken(req);
  await supabaseStore.revokeToken(token);
  clearAuthCookie(res, req);
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({
    ok: true,
    user: req.authUser,
    profile: req.authProfile,
    supabaseEnabled: isSupabaseConfigured(),
  });
});

app.put('/api/auth/profile', requireAuth, async (req, res) => {
  try {
    const updated = await supabaseStore.updateProfile(req.authUser.id, req.body || {});
    res.json({ ok: true, profile: updated });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/auth/rotate-key', requireAuth, async (req, res) => {
  try {
    const updated = await supabaseStore.updateProfile(req.authUser.id, { rotateKey: true });
    res.json({ ok: true, profile: updated });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// ==========================================
// Public Payment APIs (for viewers via ?u=<slug> or ?key=)
// ==========================================
app.get('/api/pay/info', resolvePublicTenant, (req, res) => {
  res.json(req.tenant.queueManager.getPublicPaymentInfo());
});

app.get('/api/pay/qr', resolvePublicTenant, async (req, res) => {
  try {
    const { queueManager } = req.tenant;
    const info = queueManager.getPublicPaymentInfo();
    const { packageId, amount } = req.query;
    let targetAmount = Number(amount) || 0;
    let pkg = null;

    if (packageId) {
      pkg = info.packages.find((p) => p.id === packageId);
      if (!pkg) {
        return res.status(404).json({ ok: false, error: 'ไม่พบแพคเกจนี้ หรือแพคเกจปิดใช้งานวันนี้' });
      }
      targetAmount = pkg.price;
    }

    const paymentSettings = queueManager.getState().paymentSettings;
    if (!paymentSettings.promptPayId) {
      return res.json({
        ok: true,
        hasPromptPay: false,
        amount: targetAmount,
        package: pkg,
        bankName: paymentSettings.bankName,
        accountNumber: paymentSettings.accountNumber,
        accountName: paymentSettings.accountName,
      });
    }

    const qrDataUrl = await generatePromptPayQR(paymentSettings.promptPayId, targetAmount);
    res.json({
      ok: true,
      hasPromptPay: true,
      qrDataUrl,
      amount: targetAmount,
      package: pkg,
      bankName: paymentSettings.bankName,
      accountNumber: paymentSettings.accountNumber,
      accountName: paymentSettings.accountName,
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/pay/submit-slip', resolvePublicTenant, upload.single('slip'), async (req, res) => {
  try {
    const { queueManager, emit } = req.tenant;
    const uniqueId = String(req.body?.uniqueId || '').trim().replace(/^@+/, '');
    const packageId = String(req.body?.packageId || '').trim();
    const note = String(req.body?.note || '').trim();

    if (!uniqueId) {
      return res.status(400).json({ ok: false, error: 'กรุณากรอกชื่อผู้ใช้ TikTok (@username)' });
    }
    if (!req.file) {
      return res.status(400).json({ ok: false, error: 'กรุณาอัปโหลดรูปสลิปโอนเงิน' });
    }

    const info = queueManager.getPublicPaymentInfo();
    const pkg = info.packages.find((p) => p.id === packageId);
    if (!pkg) {
      return res.status(400).json({ ok: false, error: 'แพคเกจที่เลือกไม่ถูกต้องหรือปิดใช้งานวันนี้' });
    }

    const fullState = queueManager.getState();
    const result = await verifySlip({
      imageBuffer: req.file.buffer,
      filename: req.file.originalname,
      expectedAmount: pkg.price,
      paymentSettings: fullState.paymentSettings,
    });

    if (result.transRef && queueManager.isTransRefUsed(result.transRef)) {
      return res.status(400).json({
        ok: false,
        error: 'สลิปนี้ถูกใช้เข้าคิวไปแล้ว ไม่สามารถใช้ซ้ำได้',
      });
    }

    if (result.mode === 'api') {
      if (!result.verified) {
        return res.status(400).json({
          ok: false,
          error: result.error || 'ตรวจสอบสลิปไม่ผ่าน กรุณาตรวจสอบยอดเงินและสลิปอีกครั้ง',
        });
      }

      const item = queueManager.enqueueTransfer({
        uniqueId,
        nickname: uniqueId,
        packageId: pkg.id,
        packageName: pkg.name,
        amountBaht: pkg.price,
        transRef: result.transRef,
        verifiedBy: result.provider,
        note,
      });

      emit('transfer:queued', { item });
      return res.json({
        ok: true,
        autoApproved: true,
        message: 'ตรวจสอบสลิปสำเร็จ! นำเข้าคิวเรียบร้อยแล้ว',
        item,
      });
    }

    const mime = req.file.mimetype || 'image/jpeg';
    const slipImageDataUrl = `data:${mime};base64,${req.file.buffer.toString('base64')}`;
    const pending = queueManager.addPendingSlip({
      uniqueId,
      nickname: uniqueId,
      packageId: pkg.id,
      packageName: pkg.name,
      amountBaht: pkg.price,
      transRef: result.transRef,
      qrPayload: result.decoded?.raw || null,
      slipImageDataUrl,
      note,
      verifyMessage: result.qrFound
        ? `ตรวจพบ QR สลิป (Ref: ${result.transRef || '-'}) — รอแอดมินกดยืนยัน`
        : 'ไม่พบ QR ในภาพสลิป — รอแอดมินตรวจสอบ',
    });

    emit('slip:pending', { pending });
    return res.json({
      ok: true,
      autoApproved: false,
      message: 'ส่งสลิปเรียบร้อยแล้ว! รอแอดมินตรวจสอบและยืนยันเข้าคิว',
      pendingId: pending.id,
    });
  } catch (err) {
    console.error('[Payment] Submit slip error:', err);
    res.status(500).json({ ok: false, error: 'เกิดข้อผิดพลาดในการตรวจสอบสลิป: ' + err.message });
  }
});

// ==========================================
// State Read APIs (works for Authenticated Admin OR Overlay ?key=)
// ==========================================
app.get('/api/state', resolvePublicTenant, (req, res) => {
  res.json({
    queue: req.tenant.queueManager.getState(),
    tiktok: req.tenant.tiktokService.getStatus(),
  });
});

// ==========================================
// Protected Admin & Streamer APIs (Per-Tenant)
// ==========================================
app.post('/api/tiktok/connect', requireAuth, async (req, res) => {
  try {
    const status = await req.tenant.tiktokService.connect(req.body?.username);
    res.json({ ok: true, status });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/tiktok/disconnect', requireAuth, async (req, res) => {
  const status = await req.tenant.tiktokService.disconnect();
  res.json({ ok: true, status });
});

async function triggerQueueAnnouncement(tenant, item, isFree = false) {
  try {
    if (!tenant || !item) return;
    const rawVoice = tenant.queueManager.getRawVoiceSettings();
    if (!rawVoice.enabled) return;
    const text = buildAnnouncementText(item, rawVoice, isFree);
    if (!text) return;
    const announcement = await synthesizeAnnouncement(text, rawVoice);
    tenant.emit('queue:announce', {
      ...announcement,
      itemId: item.id,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error('[VoiceAnnouncer] Broadcast error:', err.message);
  }
}

app.post('/api/queue/next', requireAuth, (req, res) => {
  const state = req.tenant.queueManager.nextQueue();
  if (state.current) {
    triggerQueueAnnouncement(req.tenant, state.current, false);
  }
  res.json({ ok: true, state });
});

app.post('/api/queue/undo', requireAuth, (req, res) => {
  const out = req.tenant.queueManager.undoFinishQueue();
  if (!out.restored) {
    return res.status(400).json({ ok: false, error: 'ไม่มีคิวล่าสุดในประวัติให้ดึงกลับ' });
  }
  res.json({ ok: true, item: out.item, state: out.state });
});

app.post('/api/combo-rules', requireAuth, (req, res) => {
  try {
    const rule = req.tenant.queueManager.addComboRule(req.body || {});
    res.json({ ok: true, rule });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.put('/api/combo-rules/:id', requireAuth, (req, res) => {
  const rule = req.tenant.queueManager.toggleComboRule(req.params.id, req.body?.enabled);
  if (!rule) return res.status(404).json({ ok: false, error: 'ไม่พบเงื่อนไขคอมโบนี้' });
  res.json({ ok: true, rule });
});

app.delete('/api/combo-rules/:id', requireAuth, (req, res) => {
  const comboRules = req.tenant.queueManager.deleteComboRule(req.params.id);
  res.json({ ok: true, comboRules });
});

app.post('/api/combo-rules/reset-progress', requireAuth, (req, res) => {
  const state = req.tenant.queueManager.resetComboProgress();
  res.json({ ok: true, state });
});

app.post('/api/gifts/history/clear', requireAuth, (req, res) => {
  const state = req.tenant.queueManager.clearGiftLogs();
  res.json({ ok: true, state });
});

app.get('/api/gifts/catalog', requireAuth, async (req, res) => {
  const ts = req.tenant.tiktokService;
  await ts.loadGiftCatalog().catch(() => {});
  const byName = {};
  for (const [k, v] of ts.giftCatalogByName.entries()) {
    if (v?.imageUrl) byName[k] = v.imageUrl;
  }
  res.json({ ok: true, count: Object.keys(byName).length, images: byName });
});

app.put('/api/voice/settings', requireAuth, (req, res) => {
  const voiceSettings = req.tenant.queueManager.updateVoiceSettings(req.body || {});
  res.json({ ok: true, voiceSettings });
});

app.put('/api/chat-tts/settings', requireAuth, (req, res) => {
  const chatTtsSettings = req.tenant.queueManager.updateChatTtsSettings(req.body || {});
  res.json({ ok: true, chatTtsSettings });
});

app.post('/api/chat-tts/test', requireAuth, async (req, res) => {
  try {
    const body = req.body || {};
    const text = String(body.text || 'สวัสดีครับ ทดสอบระบบอ่านแชทสด').trim().slice(0, 220);
    if (!text) return res.status(400).json({ ok: false, error: 'กรุณากรอกข้อความทดสอบ' });
    const rawVoice = req.tenant.queueManager.getRawVoiceSettings();
    const chatTts = req.tenant.queueManager.getRawChatTtsSettings();
    const merged = {
      ...rawVoice,
      ...chatTts,
      ...(body.provider ? { provider: body.provider } : {}),
      ...(body.language ? { language: body.language } : {}),
      ...(body.voice ? { geminiVoice: body.voice } : {}),
      ...(body.randomVoice !== undefined ? { randomVoice: Boolean(body.randomVoice) } : {}),
      ...(body.rate !== undefined ? { browserRate: Number(body.rate) } : {}),
      ...(body.pitch !== undefined ? { browserPitch: Number(body.pitch) } : {}),
      ...(body.volume !== undefined ? { volume: Number(body.volume) } : {}),
      ...(body.chime !== undefined ? { chime: Boolean(body.chime) } : {}),
    };
    const announcement = await synthesizeAnnouncement(text, merged);
    res.json({ ok: true, announcement });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/voice/test', requireAuth, async (req, res) => {
  try {
    const rawVoice = req.tenant.queueManager.getRawVoiceSettings();
    // Allow testing unsaved form overrides cleanly without overwriting saved API keys unless supplied
    const body = req.body || {};
    const testCfg = {
      ...rawVoice,
      ...(body.provider ? { provider: body.provider } : {}),
      ...(body.template ? { template: body.template } : {}),
      ...(body.browserRate !== undefined ? { browserRate: Number(body.browserRate) } : {}),
      ...(body.browserPitch !== undefined ? { browserPitch: Number(body.browserPitch) } : {}),
      ...(body.volume !== undefined ? { volume: Number(body.volume) } : {}),
      ...(body.chime !== undefined ? { chime: Boolean(body.chime) } : {}),
      ...(body.includeNote !== undefined ? { includeNote: Boolean(body.includeNote) } : {}),
      ...(body.geminiVoice ? { geminiVoice: body.geminiVoice } : {}),
      ...(body.geminiStylePrompt !== undefined ? { geminiStylePrompt: body.geminiStylePrompt } : {}),
      ...(body.geminiApiKey ? { geminiApiKey: String(body.geminiApiKey).trim() } : {}),
      ...(body.elevenLabsApiKey ? { elevenLabsApiKey: String(body.elevenLabsApiKey).trim() } : {}),
      ...(body.elevenLabsVoiceId ? { elevenLabsVoiceId: String(body.elevenLabsVoiceId).trim() } : {}),
      ...(body.elevenLabsModel ? { elevenLabsModel: String(body.elevenLabsModel).trim() } : {}),
      ...(body.elevenLabsStability !== undefined ? { elevenLabsStability: Number(body.elevenLabsStability) } : {}),
      ...(body.elevenLabsStyle !== undefined ? { elevenLabsStyle: Number(body.elevenLabsStyle) } : {}),
    };
    const sampleItem = {
      id: 'test-sample',
      source: 'gift',
      nickname: body.sampleUser || 'น้องเฟิร์น',
      uniqueId: 'nong_fern_14',
      giftName: body.sampleGift || 'Rose',
      repeatCount: Number(body.sampleCount) || 5,
      totalCoins: 5,
      note: body.sampleNote !== undefined ? body.sampleNote : 'อยากทราบเรื่องคู่ครองและการงานช่วงนี้ค่ะ',
    };
    const text = buildAnnouncementText(sampleItem, testCfg, false);
    const announcement = await synthesizeAnnouncement(text, testCfg);
    if (body.broadcastOverlay) {
      req.tenant.emit('queue:announce', { ...announcement, isTest: true, timestamp: new Date().toISOString() });
    }
    res.json({ ok: true, announcement });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/queue/skip', requireAuth, (req, res) => {
  const state = req.tenant.queueManager.skipCurrent();
  res.json({ ok: true, state });
});

app.post('/api/queue/finish-current', requireAuth, (req, res) => {
  const state = req.tenant.queueManager.finishCurrentOnly();
  res.json({ ok: true, state });
});

app.post('/api/queue/pause', requireAuth, (req, res) => {
  const state = req.tenant.queueManager.setPaused(Boolean(req.body?.isPaused));
  res.json({ ok: true, state });
});

app.post('/api/queue/clear', requireAuth, (req, res) => {
  const state = req.tenant.queueManager.clearWaiting();
  res.json({ ok: true, state });
});

app.post('/api/queue/clear-history', requireAuth, (req, res) => {
  const state = req.tenant.queueManager.clearHistory();
  res.json({ ok: true, state });
});

app.delete('/api/queue/waiting/:id', requireAuth, (req, res) => {
  const state = req.tenant.queueManager.removeWaiting(req.params.id);
  res.json({ ok: true, state });
});

app.put('/api/queue/item/:id/note', requireAuth, (req, res) => {
  const item = req.tenant.queueManager.updateItemNote(req.params.id, req.body?.note);
  if (!item) return res.status(404).json({ ok: false, error: 'ไม่พบคิวนี้' });
  res.json({ ok: true, item });
});

app.post('/api/queue/waiting/:id/move', requireAuth, (req, res) => {
  const direction = req.body?.direction === 'down' ? 'down' : 'up';
  const state = req.tenant.queueManager.moveWaiting(req.params.id, direction);
  res.json({ ok: true, state });
});

app.post('/api/queue/simulate', requireAuth, async (req, res) => {
  const { queueManager, tiktokService, overlayHub, tik59Hub, emit } = req.tenant;
  const body = req.body || {};
  const uniqueId = String(body.uniqueId || 'viewer_test').trim().replace(/^@+/, '');
  const giftName = String(body.giftName || 'Rose').trim();
  await tiktokService.loadGiftCatalog().catch(() => {});
  const catalogGift = tiktokService.findGiftCatalogEntry(giftName);
  const gift = {
    userId: uniqueId,
    uniqueId,
    nickname: String(body.nickname || uniqueId).trim(),
    profilePictureUrl: '',
    giftId: catalogGift?.id || 0,
    giftName,
    giftPictureUrl: catalogGift?.imageUrl || '',
    diamondCount: Number(body.diamondCount ?? catalogGift?.diamondCount ?? 1),
    repeatCount: Number(body.repeatCount ?? 1),
    isManual: true,
  };

  const result = queueManager.enqueueGift(gift);
  queueManager.recordJarGift(gift);
  overlayHub.handleGift(gift);
  tik59Hub.handleGift(gift);
  emit('gift:received', {
    gift,
    added: result.added,
    reason: result.reason || null,
    item: result.item || null,
    timestamp: new Date().toISOString(),
  });

  res.json({ ok: result.added, ...result });
});

app.put('/api/settings', requireAuth, (req, res) => {
  const state = req.tenant.queueManager.updateSettings(req.body || {});
  res.json({ ok: true, state });
});

app.post('/api/jar/reset', requireAuth, (req, res) => {
  const state = req.tenant.queueManager.resetGiftJar();
  req.tenant.emit('jar:reset');
  res.json({ ok: true, state });
});

// Package Management APIs
app.post('/api/packages', requireAuth, (req, res) => {
  const pkg = req.tenant.queueManager.addPackage(req.body || {});
  res.json({ ok: true, package: pkg });
});

app.put('/api/packages/:id', requireAuth, (req, res) => {
  const pkg = req.tenant.queueManager.updatePackage(req.params.id, req.body || {});
  if (!pkg) return res.status(404).json({ ok: false, error: 'ไม่พบแพคเกจ' });
  res.json({ ok: true, package: pkg });
});

app.delete('/api/packages/:id', requireAuth, (req, res) => {
  const ok = req.tenant.queueManager.deletePackage(req.params.id);
  res.json({ ok });
});

// Payment Settings & Pending Slip Approval APIs
app.put('/api/payment-settings', requireAuth, (req, res) => {
  const paymentSettings = req.tenant.queueManager.updatePaymentSettings(req.body || {});
  res.json({ ok: true, paymentSettings });
});

app.post('/api/slips/:id/approve', requireAuth, (req, res) => {
  const item = req.tenant.queueManager.approvePendingSlip(req.params.id);
  if (!item) return res.status(404).json({ ok: false, error: 'ไม่พบสลิปที่รออนุมัติ' });
  req.tenant.emit('transfer:queued', { item });
  res.json({ ok: true, item });
});

app.post('/api/slips/:id/reject', requireAuth, (req, res) => {
  const state = req.tenant.queueManager.rejectPendingSlip(req.params.id);
  res.json({ ok: true, state });
});

// Free Queue APIs
app.post('/api/free-queue/join', requireAuth, (req, res) => {
  const { uniqueId, nickname, question } = req.body || {};
  const result = req.tenant.queueManager.enqueueFree({
    userId: uniqueId,
    uniqueId,
    nickname: nickname || uniqueId,
    question,
  });
  if (result.added) {
    req.tenant.emit('free:joined', {
      uniqueId: result.item.uniqueId,
      added: true,
      item: result.item,
    });
  }
  res.status(result.added ? 200 : 400).json({ ok: result.added, ...result });
});

app.put('/api/free-queue/settings', requireAuth, (req, res) => {
  const state = req.tenant.queueManager.updateFreeQueueSettings(req.body || {});
  res.json({ ok: true, state });
});

app.post('/api/free-queue/next', requireAuth, (req, res) => {
  const state = req.tenant.queueManager.nextFreeQueue();
  if (state?.freeQueue?.current) {
    triggerQueueAnnouncement(req.tenant, state.freeQueue.current, true);
  }
  res.json({ ok: true, state });
});

app.post('/api/free-queue/finish-current', requireAuth, (req, res) => {
  const state = req.tenant.queueManager.finishFreeCurrentOnly();
  res.json({ ok: true, state });
});

app.delete('/api/free-queue/waiting/:id', requireAuth, (req, res) => {
  const state = req.tenant.queueManager.removeFreeWaiting(req.params.id);
  res.json({ ok: true, state });
});

app.post('/api/free-queue/clear', requireAuth, (req, res) => {
  const state = req.tenant.queueManager.clearFreeWaiting();
  res.json({ ok: true, state });
});

app.post('/api/free-queue/reset-used', requireAuth, (req, res) => {
  const state = req.tenant.queueManager.resetFreeQueueUsed();
  res.json({ ok: true, state });
});

app.put('/api/free-queue/item/:id/note', requireAuth, (req, res) => {
  const item = req.tenant.queueManager.updateFreeNote(req.params.id, req.body?.note);
  if (!item) return res.status(404).json({ ok: false, error: 'ไม่พบคิวฟรีนี้' });
  res.json({ ok: true, item });
});

// ==========================================
// TikFinity Overlays Module APIs
// ==========================================
app.get('/api/overlays/state', resolvePublicTenant, (req, res) => {
  res.json({
    ok: true,
    overlays: req.tenant.overlayHub.getPublicState(),
    queue: req.tenant.queueManager.getState(),
    tiktok: req.tenant.tiktokService.getStatus(),
  });
});

app.put('/api/overlays/widget/:id', requireAuth, (req, res) => {
  const cfg = req.tenant.overlayHub.updateWidgetConfig(req.params.id, req.body || {});
  res.json({ ok: true, config: cfg });
});

app.post('/api/overlays/test/:id', requireAuth, async (req, res) => {
  await req.tenant.tiktokService.loadGiftCatalog().catch(() => {});
  req.tenant.overlayHub.triggerTest(req.params.id, (name) => req.tenant.tiktokService.findGiftCatalogEntry(name));
  res.json({ ok: true });
});

app.post('/api/overlays/reset-stats', requireAuth, (req, res) => {
  const state = req.tenant.overlayHub.resetStreamStats();
  res.json({ ok: true, overlays: state });
});

app.put('/api/overlays/followers-base', requireAuth, (req, res) => {
  req.tenant.overlayHub.setBaseFollowers(req.body?.baseFollowers);
  res.json({ ok: true, overlays: req.tenant.overlayHub.getPublicState() });
});

app.put('/api/overlays/goals/:type', requireAuth, (req, res) => {
  const goal = req.tenant.overlayHub.updateGoal(req.params.type, req.body || {});
  if (!goal) return res.status(404).json({ ok: false, error: 'Invalid goal type' });
  res.json({ ok: true, goal });
});

app.post('/api/overlays/goals/:type/reset', requireAuth, (req, res) => {
  const goal = req.tenant.overlayHub.resetGoal(req.params.type);
  if (!goal) return res.status(404).json({ ok: false, error: 'Invalid goal type' });
  res.json({ ok: true, goal });
});

app.put('/api/overlays/counters', requireAuth, (req, res) => {
  const state = req.tenant.overlayHub.updateCounters(req.body || {});
  res.json({ ok: true, overlays: state });
});

app.post('/api/overlays/counters/reset', requireAuth, (req, res) => {
  const state = req.tenant.overlayHub.resetCounters();
  res.json({ ok: true, overlays: state });
});

app.post('/api/overlays/timer/action', requireAuth, (req, res) => {
  const state = req.tenant.overlayHub.controlTimer(req.body || {});
  res.json({ ok: true, overlays: state });
});

app.post('/api/overlays/coinmatch/action', requireAuth, (req, res) => {
  const state = req.tenant.overlayHub.controlCoinMatch(req.body || {});
  res.json({ ok: true, overlays: state });
});

app.put('/api/overlays/wheel', requireAuth, (req, res) => {
  const wheel = req.tenant.overlayHub.updateWheel(req.body || {});
  res.json({ ok: true, wheel });
});

app.post('/api/overlays/wheel/spin', requireAuth, (req, res) => {
  const spin = req.tenant.overlayHub.spinWheel(req.body?.triggeredBy || 'Admin');
  res.json({ ok: true, spin });
});

app.put('/api/overlays/penalty', requireAuth, (req, res) => {
  const state = req.tenant.overlayHub.updatePenalty(req.body || {});
  res.json({ ok: true, overlays: state });
});

app.post('/api/overlays/penalty/reset', requireAuth, (req, res) => {
  const state = req.tenant.overlayHub.resetPenalty();
  res.json({ ok: true, overlays: state });
});

app.put('/api/overlays/socials', requireAuth, (req, res) => {
  const socials = req.tenant.overlayHub.updateSocials(req.body || {});
  res.json({ ok: true, socialRotator: socials });
});

app.put('/api/overlays/actions', requireAuth, (req, res) => {
  const rules = req.tenant.overlayHub.updateActions(req.body?.rules || []);
  res.json({ ok: true, actionRules: rules });
});

// ==========================================
// FivePoint9 (tik59) Studio APIs
// ==========================================
app.get('/api/tik59/state', resolvePublicTenant, (req, res) => {
  res.json({
    ok: true,
    tik59: req.tenant.tik59Hub.getState(),
    overlays: req.tenant.overlayHub.getPublicState(),
    tiktok: req.tenant.tiktokService.getStatus(),
  });
});

app.put('/api/tik59/master', requireAuth, (req, res) => {
  const state = req.tenant.tik59Hub.updateMaster(req.body || {});
  res.json({ ok: true, tik59: state });
});

app.put('/api/tik59/settings/:gameId', requireAuth, (req, res) => {
  const settings = req.tenant.tik59Hub.updateGameSettings(req.params.gameId, req.body || {});
  res.json({ ok: true, settings });
});

app.post('/api/tik59/action/:gameId', requireAuth, (req, res) => {
  req.tenant.tik59Hub.triggerAction(req.params.gameId, req.body?.action || 'ping', req.body?.payload || {});
  res.json({ ok: true });
});

app.post('/api/tik59/simulate', requireAuth, async (req, res) => {
  const { tiktokService, overlayHub, tik59Hub } = req.tenant;
  const { eventType = 'gift', uniqueId = 'vj_fan_99', nickname, giftName = 'Rose', diamondCount = 1, repeatCount = 1, comment = 'สวัสดีค่าา วีเจคนสวย 💖✨', likeCount = 30 } = req.body || {};
  const cleanId = String(uniqueId).trim().replace(/^@+/, '') || 'vj_fan_99';
  const cleanNick = String(nickname || cleanId).trim();
  const avatar = `https://api.dicebear.com/9.x/adventurer/svg?seed=${encodeURIComponent(cleanId)}`;

  if (eventType === 'chat') {
    const c = { userId: cleanId, uniqueId: cleanId, nickname: cleanNick, profilePictureUrl: avatar, comment, emoteUrls: [] };
    overlayHub.handleChat(c);
    tik59Hub.handleChat(c);
  } else if (eventType === 'like') {
    const l = { userId: cleanId, uniqueId: cleanId, nickname: cleanNick, profilePictureUrl: avatar, likeCount: Number(likeCount) || 25 };
    overlayHub.handleLike(l);
    tik59Hub.handleLike(l);
  } else if (eventType === 'follow') {
    const f = { userId: cleanId, uniqueId: cleanId, nickname: cleanNick, profilePictureUrl: avatar };
    overlayHub.handleFollow(f);
    tik59Hub.handleFollow(f);
  } else if (eventType === 'share') {
    const s = { userId: cleanId, uniqueId: cleanId, nickname: cleanNick, profilePictureUrl: avatar };
    overlayHub.handleShare(s);
    tik59Hub.handleShare(s);
  } else if (eventType === 'member') {
    const m = { userId: cleanId, uniqueId: cleanId, nickname: cleanNick, profilePictureUrl: avatar };
    overlayHub.handleMember(m);
    tik59Hub.handleMember(m);
  } else {
    await tiktokService.loadGiftCatalog().catch(() => {});
    const cat = tiktokService.findGiftCatalogEntry(giftName);
    const g = {
      userId: cleanId,
      uniqueId: cleanId,
      nickname: cleanNick,
      profilePictureUrl: avatar,
      giftId: cat?.id || 0,
      giftName,
      giftPictureUrl: cat?.imageUrl || '',
      diamondCount: Number(diamondCount ?? cat?.diamondCount ?? 1),
      repeatCount: Number(repeatCount ?? 1),
      isManual: true,
    };
    overlayHub.handleGift(g);
    tik59Hub.handleGift(g);
  }
  res.json({ ok: true });
});

app.post('/api/tik59/subtitle', requireAuth, (req, res) => {
  const sub = req.tenant.tik59Hub.publishSubtitle(req.body || {});
  res.json({ ok: true, subtitle: sub });
});

app.post('/api/tik59/sound-queue/:action', requireAuth, (req, res) => {
  const state = req.tenant.tik59Hub.controlSoundQueue(req.params.action, req.body?.id);
  res.json({ ok: true, tik59: state });
});

app.post('/api/tik59/import-tfc', requireAuth, (req, res) => {
  const count = req.tenant.tik59Hub.importTikFinityConfig(req.body || {});
  res.json({ ok: true, count });
});

// ==========================================
// Per-Tenant Socket.IO Room Binding
// ==========================================
io.on('connection', async (socket) => {
  try {
    const key = socket.handshake.query?.key || socket.handshake.auth?.key || '';
    const slug = socket.handshake.query?.u || socket.handshake.auth?.u || '';
    const cookies = parseCookies(socket.handshake.headers?.cookie || '');
    const token = socket.handshake.auth?.token || cookies.aqt_token || null;
    const refreshToken = cookies.aqt_refresh || null;

    const userId = await tenantManager.resolveUserIdFromRequest({ key, slug, token, refreshToken });
    const tenant = await tenantManager.getTenant(userId);
    socket.join(tenant.room);

    socket.emit('state:update', tenant.queueManager.getState());
    socket.emit('tiktok:status', tenant.tiktokService.getStatus());
    socket.emit('overlays:state', tenant.overlayHub.getPublicState());
    socket.emit('tik59:state', tenant.tik59Hub.getState());
  } catch (err) {
    console.error('[Socket.IO] Connection setup error:', err.message);
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n==================================================`);
  console.log(`  RunQue Multi-Tenant Studio running on port ${PORT}!`);
  console.log(`  Supabase Mode   : ${isSupabaseConfigured() ? 'CONNECTED (' + SUPABASE_URL + ')' : 'LOCAL FALLBACK (set SUPABASE_ANON_KEY & SUPABASE_SERVICE_ROLE_KEY)'}`);
  console.log(`  Login Page      : http://localhost:${PORT}/login`);
  console.log(`  Admin Dashboard : http://localhost:${PORT}`);
  console.log(`  Viewer Payment  : http://localhost:${PORT}/pay`);
  console.log(`==================================================\n`);
});
