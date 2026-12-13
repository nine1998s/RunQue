const http = require('http');
const path = require('path');
const express = require('express');
const multer = require('multer');
const { Server } = require('socket.io');
const QueueManager = require('./src/queueManager');
const TikTokService = require('./src/tiktokService');
const OverlayHub = require('./src/overlayHub');
const Tik59Hub = require('./src/tik59Hub');
const { generatePromptPayQR, verifySlip } = require('./src/paymentService');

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

const queueManager = new QueueManager((queueState) => {
  io.emit('state:update', queueState);
});

const overlayHub = new OverlayHub({
  onBroadcast: (event, payload) => {
    io.emit(event, payload);
  },
});

const tik59Hub = new Tik59Hub({
  onBroadcast: (event, payload) => {
    io.emit(event, payload);
  },
});

const tiktokService = new TikTokService({
  onGift: (gift) => {
    const result = queueManager.enqueueGift(gift);
    queueManager.recordJarGift(gift);
    overlayHub.handleGift(gift);
    tik59Hub.handleGift(gift);
    io.emit('gift:received', {
      gift,
      added: result.added,
      reason: result.reason || null,
      item: result.item || null,
      timestamp: new Date().toISOString(),
    });
  },
  onGiftStreak: (gift) => {
    overlayHub.handleGiftStreak(gift);
  },
  onChat: (chat) => {
    queueManager.attachChatQuestion(chat);
    overlayHub.handleChat(chat);
    tik59Hub.handleChat(chat);
    const freeRes = queueManager.handleFreeQueueChat(chat);
    if (freeRes.matched) {
      io.emit('free:joined', {
        uniqueId: chat.uniqueId,
        added: freeRes.added,
        reason: freeRes.reason || null,
        item: freeRes.item || null,
      });
    }
  },
  onLike: (like) => {
    overlayHub.handleLike(like);
    tik59Hub.handleLike(like);
  },
  onFollow: (follow) => {
    overlayHub.handleFollow(follow);
    tik59Hub.handleFollow(follow);
  },
  onShare: (share) => {
    overlayHub.handleShare(share);
    tik59Hub.handleShare(share);
  },
  onMember: (member) => {
    overlayHub.handleMember(member);
    tik59Hub.handleMember(member);
  },
  onSubscribe: (sub) => {
    overlayHub.handleSubscribe(sub);
  },
  onStatus: (status) => {
    overlayHub.handleStatus(status);
    io.emit('tiktok:status', status);
  },
});

tiktokService.loadGiftCatalog().catch(() => {});

// Page Routes
app.get('/health', (_req, res) => {
  res.status(200).json({ ok: true });
});

app.get(['/overlay', '/overlay-jar', '/overlay-queue'], (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'overlay.html'));
});

app.get('/overlay-queue-list', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'overlay-queue-list.html'));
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

app.get('/pay', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'pay.html'));
});

// Public Payment APIs (for viewers)
app.get('/api/pay/info', (_req, res) => {
  res.json(queueManager.getPublicPaymentInfo());
});

app.get('/api/pay/qr', async (req, res) => {
  try {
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

    const qr = await generatePromptPayQR(paymentSettings.promptPayId, targetAmount);
    res.json({
      ok: true,
      hasPromptPay: true,
      amount: targetAmount,
      package: pkg,
      qrDataUrl: qr.qrDataUrl,
      bankName: paymentSettings.bankName,
      accountNumber: paymentSettings.accountNumber,
      accountName: paymentSettings.accountName,
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/pay/submit-slip', upload.single('slip'), async (req, res) => {
  try {
    const { uniqueId, packageId, note } = req.body || {};
    if (!uniqueId || !String(uniqueId).trim()) {
      return res.status(400).json({ ok: false, error: 'กรุณากรอกชื่อผู้ใช้ TikTok (@username) หรือชื่อเล่น' });
    }
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ ok: false, error: 'กรุณาแนบรูปสลิปการโอนเงิน' });
    }

    const publicInfo = queueManager.getPublicPaymentInfo();
    if (publicInfo.isPaused) {
      return res.status(400).json({ ok: false, error: 'ขณะนี้แอดมินพักรับคิวชั่วคราว กรุณารอสักครู่' });
    }

    const pkg = publicInfo.packages.find((p) => p.id === packageId);
    if (!pkg) {
      return res.status(400).json({ ok: false, error: 'แพคเกจที่เลือกไม่พร้อมใช้งานในวันนี้' });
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

      io.emit('transfer:queued', { item });
      return res.json({
        ok: true,
        autoApproved: true,
        message: 'ตรวจสอบสลิปสำเร็จ! นำเข้าคิวเรียบร้อยแล้ว',
        item,
      });
    }

    // Manual verification mode (when no Slip API key is configured)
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

    io.emit('slip:pending', { pending });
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

// Admin APIs
app.get('/api/state', (_req, res) => {
  res.json({
    queue: queueManager.getState(),
    tiktok: tiktokService.getStatus(),
  });
});

app.post('/api/tiktok/connect', async (req, res) => {
  try {
    const status = await tiktokService.connect(req.body?.username);
    res.json({ ok: true, status });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/tiktok/disconnect', async (_req, res) => {
  const status = await tiktokService.disconnect();
  res.json({ ok: true, status });
});

app.post('/api/queue/next', (_req, res) => {
  const state = queueManager.nextQueue();
  res.json({ ok: true, state });
});

app.post('/api/queue/skip', (_req, res) => {
  const state = queueManager.skipCurrent();
  res.json({ ok: true, state });
});

app.post('/api/queue/finish-current', (_req, res) => {
  const state = queueManager.finishCurrentOnly();
  res.json({ ok: true, state });
});

app.post('/api/queue/pause', (req, res) => {
  const state = queueManager.setPaused(Boolean(req.body?.isPaused));
  res.json({ ok: true, state });
});

app.post('/api/queue/clear', (_req, res) => {
  const state = queueManager.clearWaiting();
  res.json({ ok: true, state });
});

app.post('/api/queue/clear-history', (_req, res) => {
  const state = queueManager.clearHistory();
  res.json({ ok: true, state });
});

app.delete('/api/queue/waiting/:id', (req, res) => {
  const state = queueManager.removeWaiting(req.params.id);
  res.json({ ok: true, state });
});

app.put('/api/queue/item/:id/note', (req, res) => {
  const item = queueManager.updateItemNote(req.params.id, req.body?.note);
  if (!item) return res.status(404).json({ ok: false, error: 'ไม่พบคิวนี้' });
  res.json({ ok: true, item });
});

app.post('/api/queue/waiting/:id/move', (req, res) => {
  const direction = req.body?.direction === 'down' ? 'down' : 'up';
  const state = queueManager.moveWaiting(req.params.id, direction);
  res.json({ ok: true, state });
});

app.post('/api/queue/simulate', async (req, res) => {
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
  io.emit('gift:received', {
    gift,
    added: result.added,
    reason: result.reason || null,
    item: result.item || null,
    timestamp: new Date().toISOString(),
  });

  res.json({ ok: result.added, ...result });
});

app.put('/api/settings', (req, res) => {
  const state = queueManager.updateSettings(req.body || {});
  res.json({ ok: true, state });
});

app.post('/api/jar/reset', (_req, res) => {
  const state = queueManager.resetGiftJar();
  io.emit('jar:reset');
  res.json({ ok: true, state });
});

// Package Management APIs
app.post('/api/packages', (req, res) => {
  const pkg = queueManager.addPackage(req.body || {});
  res.json({ ok: true, package: pkg });
});

app.put('/api/packages/:id', (req, res) => {
  const pkg = queueManager.updatePackage(req.params.id, req.body || {});
  if (!pkg) return res.status(404).json({ ok: false, error: 'ไม่พบแพคเกจ' });
  res.json({ ok: true, package: pkg });
});

app.delete('/api/packages/:id', (req, res) => {
  const ok = queueManager.deletePackage(req.params.id);
  res.json({ ok });
});

// Payment Settings & Pending Slip Approval APIs
app.put('/api/payment-settings', (req, res) => {
  const paymentSettings = queueManager.updatePaymentSettings(req.body || {});
  res.json({ ok: true, paymentSettings });
});

app.post('/api/slips/:id/approve', (req, res) => {
  const item = queueManager.approvePendingSlip(req.params.id);
  if (!item) return res.status(404).json({ ok: false, error: 'ไม่พบสลิปที่รออนุมัติ' });
  io.emit('transfer:queued', { item });
  res.json({ ok: true, item });
});

app.post('/api/slips/:id/reject', (req, res) => {
  const state = queueManager.rejectPendingSlip(req.params.id);
  res.json({ ok: true, state });
});

// Free Queue APIs
app.post('/api/free-queue/join', (req, res) => {
  const { uniqueId, nickname, question } = req.body || {};
  const result = queueManager.enqueueFree({
    userId: uniqueId,
    uniqueId,
    nickname: nickname || uniqueId,
    question,
  });
  if (result.added) {
    io.emit('free:joined', {
      uniqueId: result.item.uniqueId,
      added: true,
      item: result.item,
    });
  }
  res.status(result.added ? 200 : 400).json({ ok: result.added, ...result });
});

app.put('/api/free-queue/settings', (req, res) => {
  const state = queueManager.updateFreeQueueSettings(req.body || {});
  res.json({ ok: true, state });
});

app.post('/api/free-queue/next', (_req, res) => {
  const state = queueManager.nextFreeQueue();
  res.json({ ok: true, state });
});

app.post('/api/free-queue/finish-current', (_req, res) => {
  const state = queueManager.finishFreeCurrentOnly();
  res.json({ ok: true, state });
});

app.delete('/api/free-queue/waiting/:id', (req, res) => {
  const state = queueManager.removeFreeWaiting(req.params.id);
  res.json({ ok: true, state });
});

app.post('/api/free-queue/clear', (_req, res) => {
  const state = queueManager.clearFreeWaiting();
  res.json({ ok: true, state });
});

app.post('/api/free-queue/reset-used', (_req, res) => {
  const state = queueManager.resetFreeQueueUsed();
  res.json({ ok: true, state });
});

app.put('/api/free-queue/item/:id/note', (req, res) => {
  const item = queueManager.updateFreeNote(req.params.id, req.body?.note);
  if (!item) return res.status(404).json({ ok: false, error: 'ไม่พบคิวฟรีนี้' });
  res.json({ ok: true, item });
});

// ==========================================
// TikFinity Overlays Module APIs
// ==========================================
app.get('/api/overlays/state', (_req, res) => {
  res.json({
    ok: true,
    overlays: overlayHub.getPublicState(),
    queue: queueManager.getState(),
    tiktok: tiktokService.getStatus(),
  });
});

app.put('/api/overlays/widget/:id', (req, res) => {
  const cfg = overlayHub.updateWidgetConfig(req.params.id, req.body || {});
  res.json({ ok: true, config: cfg });
});

app.post('/api/overlays/test/:id', async (req, res) => {
  await tiktokService.loadGiftCatalog().catch(() => {});
  overlayHub.triggerTest(req.params.id, (name) => tiktokService.findGiftCatalogEntry(name));
  res.json({ ok: true });
});

app.post('/api/overlays/reset-stats', (_req, res) => {
  const state = overlayHub.resetStreamStats();
  res.json({ ok: true, overlays: state });
});

app.put('/api/overlays/followers-base', (req, res) => {
  overlayHub.setBaseFollowers(req.body?.baseFollowers);
  res.json({ ok: true, overlays: overlayHub.getPublicState() });
});

app.put('/api/overlays/goals/:type', (req, res) => {
  const goal = overlayHub.updateGoal(req.params.type, req.body || {});
  if (!goal) return res.status(404).json({ ok: false, error: 'Invalid goal type' });
  res.json({ ok: true, goal });
});

app.post('/api/overlays/goals/:type/reset', (req, res) => {
  const goal = overlayHub.resetGoal(req.params.type);
  if (!goal) return res.status(404).json({ ok: false, error: 'Invalid goal type' });
  res.json({ ok: true, goal });
});

app.put('/api/overlays/counters', (req, res) => {
  const state = overlayHub.updateCounters(req.body || {});
  res.json({ ok: true, overlays: state });
});

app.post('/api/overlays/counters/reset', (_req, res) => {
  const state = overlayHub.resetCounters();
  res.json({ ok: true, overlays: state });
});

app.post('/api/overlays/timer/action', (req, res) => {
  const state = overlayHub.controlTimer(req.body || {});
  res.json({ ok: true, overlays: state });
});

app.post('/api/overlays/coinmatch/action', (req, res) => {
  const state = overlayHub.controlCoinMatch(req.body || {});
  res.json({ ok: true, overlays: state });
});

app.put('/api/overlays/wheel', (req, res) => {
  const wheel = overlayHub.updateWheel(req.body || {});
  res.json({ ok: true, wheel });
});

app.post('/api/overlays/wheel/spin', (req, res) => {
  const spin = overlayHub.spinWheel(req.body?.triggeredBy || 'Admin');
  res.json({ ok: true, spin });
});

app.put('/api/overlays/penalty', (req, res) => {
  const state = overlayHub.updatePenalty(req.body || {});
  res.json({ ok: true, overlays: state });
});

app.post('/api/overlays/penalty/reset', (_req, res) => {
  const state = overlayHub.resetPenalty();
  res.json({ ok: true, overlays: state });
});

app.put('/api/overlays/socials', (req, res) => {
  const socials = overlayHub.updateSocials(req.body || {});
  res.json({ ok: true, socialRotator: socials });
});

app.put('/api/overlays/actions', (req, res) => {
  const rules = overlayHub.updateActions(req.body?.rules || []);
  res.json({ ok: true, actionRules: rules });
});

// ==========================================
// FivePoint9 (tik59) Studio APIs
// ==========================================
app.get('/api/tik59/state', (_req, res) => {
  res.json({
    ok: true,
    tik59: tik59Hub.getState(),
    overlays: overlayHub.getPublicState(),
    tiktok: tiktokService.getStatus(),
  });
});

app.put('/api/tik59/master', (req, res) => {
  const state = tik59Hub.updateMaster(req.body || {});
  res.json({ ok: true, tik59: state });
});

app.put('/api/tik59/settings/:gameId', (req, res) => {
  const settings = tik59Hub.updateGameSettings(req.params.gameId, req.body || {});
  res.json({ ok: true, settings });
});

app.post('/api/tik59/action/:gameId', (req, res) => {
  tik59Hub.triggerAction(req.params.gameId, req.body?.action || 'ping', req.body?.payload || {});
  res.json({ ok: true });
});

app.post('/api/tik59/simulate', async (req, res) => {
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

app.post('/api/tik59/subtitle', (req, res) => {
  const sub = tik59Hub.publishSubtitle(req.body || {});
  res.json({ ok: true, subtitle: sub });
});

app.post('/api/tik59/sound-queue/:action', (req, res) => {
  const state = tik59Hub.controlSoundQueue(req.params.action, req.body?.id);
  res.json({ ok: true, tik59: state });
});

app.post('/api/tik59/import-tfc', (req, res) => {
  const count = tik59Hub.importTikFinityConfig(req.body || {});
  res.json({ ok: true, count });
});

io.on('connection', (socket) => {
  socket.emit('state:update', queueManager.getState());
  socket.emit('tiktok:status', tiktokService.getStatus());
  socket.emit('overlays:state', overlayHub.getPublicState());
  socket.emit('tik59:state', tik59Hub.getState());
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n==================================================`);
  console.log(`  TikTok Live Gift Queue Service is running on port ${PORT}!`);
  console.log(`  Admin Dashboard : http://localhost:${PORT}`);
  console.log(`  Viewer Payment  : http://localhost:${PORT}/pay`);
  console.log(`  Studio Overlay  : http://localhost:${PORT}/overlay`);
  console.log(`==================================================\n`);
});
