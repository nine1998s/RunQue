const path = require('path');
const QueueManager = require('./queueManager');
const TikTokService = require('./tiktokService');
const OverlayHub = require('./overlayHub');
const Tik59Hub = require('./tik59Hub');
const { evaluateChatTts, synthesizeAnnouncement } = require('./ttsService');

const DATA_DIR = path.join(__dirname, '..', 'data');

class TenantManager {
  constructor({ io, supabaseStore }) {
    this.io = io;
    this.store = supabaseStore;
    this.tenants = new Map(); // userId -> TenantContext
    this.pendingLoads = new Map(); // userId -> Promise<TenantContext>
  }

  roomName(userId) {
    return `tenant:${userId || 'default'}`;
  }

  async getTenant(userId = 'default') {
    const cleanId = String(userId || 'default').trim() || 'default';
    if (this.tenants.has(cleanId)) return this.tenants.get(cleanId);
    if (this.pendingLoads.has(cleanId)) return this.pendingLoads.get(cleanId);

    const p = this._createTenant(cleanId).finally(() => {
      this.pendingLoads.delete(cleanId);
    });
    this.pendingLoads.set(cleanId, p);
    return p;
  }

  async _createTenant(userId) {
    const room = this.roomName(userId);
    const emitToTenant = (event, payload) => {
      this.io.to(room).emit(event, payload);
    };

    const storageDir = userId === 'default'
      ? DATA_DIR
      : path.join(DATA_DIR, 'tenants', userId.replace(/[^a-zA-Z0-9_-]/g, '_'));

    const sbRow = await this.store.loadTenantState(userId).catch(() => null);

    // Debounced Supabase sync so rapid gift bursts don't overwhelm PostgREST
    let saveTimer = null;
    const pendingPatch = {};
    const schedulePersist = (field, value) => {
      if (userId === 'default') return;
      pendingPatch[field] = value;
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        const snapshot = { ...pendingPatch };
        Object.keys(pendingPatch).forEach((k) => delete pendingPatch[k]);
        this.store.saveTenantState(userId, snapshot);
      }, 600);
    };

    const queueManager = new QueueManager(
      (queueState) => emitToTenant('state:update', queueState),
      {
        storageDir,
        initialState: sbRow?.queue_state || null,
        onPersist: (st) => schedulePersist('queue_state', st),
      }
    );

    const overlayHub = new OverlayHub({
      storageDir,
      initialState: sbRow?.overlays_state || null,
      onPersist: (st) => schedulePersist('overlays_state', st),
      onBroadcast: (event, payload) => emitToTenant(event, payload),
    });

    const tik59Hub = new Tik59Hub({
      storageDir,
      initialState: sbRow?.tik59_state || null,
      onPersist: (st) => schedulePersist('tik59_state', st),
      onBroadcast: (event, payload) => emitToTenant(event, payload),
    });

    const tiktokService = new TikTokService({
      onGift: (gift) => {
        const result = queueManager.enqueueGift(gift);
        queueManager.recordJarGift(gift);
        overlayHub.handleGift(gift);
        tik59Hub.handleGift(gift);
        emitToTenant('gift:received', {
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
          emitToTenant('free:joined', {
            uniqueId: chat.uniqueId,
            added: freeRes.added,
            reason: freeRes.reason || null,
            item: freeRes.item || null,
          });
        }
        const chatTts = queueManager.getRawChatTtsSettings();
        if (chatTts.enabled) {
          const evalRes = evaluateChatTts(chat, chatTts, queueManager.getTopGiftSenders(50));
          if (evalRes.shouldSpeak) {
            const rawVoice = queueManager.getRawVoiceSettings();
            const mergedCfg = {
              ...rawVoice,
              ...chatTts,
              geminiVoice: evalRes.voiceOverride || chatTts.voice || rawVoice.geminiVoice,
              browserRate: chatTts.rate,
              browserPitch: chatTts.pitch,
              randomVoice: false,
            };
            synthesizeAnnouncement(evalRes.text, mergedCfg)
              .then((payload) => {
                emitToTenant('chat:tts', {
                  ...payload,
                  uniqueId: chat.uniqueId,
                  timestamp: new Date().toISOString(),
                });
              })
              .catch(() => {});
          }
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
        emitToTenant('tiktok:status', status);
      },
    });

    tiktokService.loadGiftCatalog().catch(() => {});

    const ctx = {
      userId,
      room,
      emit: emitToTenant,
      queueManager,
      overlayHub,
      tik59Hub,
      tiktokService,
    };
    this.tenants.set(userId, ctx);
    return ctx;
  }

  async resolveUserIdFromRequest({ key, slug, token, refreshToken }) {
    if (key) {
      const p = await this.store.getProfileByOverlayKey(key);
      if (p?.user_id) return p.user_id;
    }
    if (slug) {
      const p = await this.store.getProfileBySlug(slug);
      if (p?.user_id) return p.user_id;
    }
    if (token) {
      const u = await this.store.verifyToken(token);
      if (u?.id) return u.id;
    }
    if (refreshToken) {
      const refreshed = await this.store.refreshSession(refreshToken);
      if (refreshed?.user?.id) return refreshed.user.id;
    }
    return 'default';
  }
}

module.exports = TenantManager;
