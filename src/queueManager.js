const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  DEFAULT_VOICE_SETTINGS,
  VALID_VOICE_PROVIDERS,
  GEMINI_VOICES,
  DEFAULT_CHAT_TTS_SETTINGS,
  VALID_CHAT_COMMENT_MODES,
} = require('./ttsService');

const DATA_DIR = path.join(__dirname, '..', 'data');
const STATE_FILE = path.join(DATA_DIR, 'queue-state.json');
const MAX_HISTORY = 100;
const MAX_GIFT_LOGS = 1000;
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

const DEFAULT_PACKAGES = [
  { id: 'pkg-1', name: 'ตอบสั้น', price: 15, enabled: true, activeDays: [...ALL_DAYS] },
  { id: 'pkg-2', name: 'ตอบละเอียด', price: 50, enabled: true, activeDays: [...ALL_DAYS] },
  { id: 'pkg-3', name: 'ถามทางปลอดภัย', price: 150, enabled: true, activeDays: [...ALL_DAYS] },
  { id: 'pkg-4', name: 'Celtic Coss', price: 350, enabled: true, activeDays: [...ALL_DAYS] },
  { id: 'pkg-5', name: 'ตอบ 1 เรื่อง', price: 499, enabled: true, activeDays: [...ALL_DAYS] },
  { id: 'pkg-6', name: 'พื้นดวง,ดวงจร', price: 999, enabled: true, activeDays: [...ALL_DAYS] },
  { id: 'pkg-7', name: 'ดวงคู่สมพงศ์', price: 1299, enabled: true, activeDays: [...ALL_DAYS] },
];

const VALID_SORT_MODES = ['gift_price', 'transfer_price', 'time'];

const DEFAULT_SETTINGS = {
  minCoins: 1,
  allowedGifts: [],
  allowDuplicateUser: true,
  autoStartFirst: true,
  sortByPrice: true,
  sortMode: 'transfer_price', // 'gift_price' | 'transfer_price' | 'time'
  captureChatQuestions: true,
  showGiftJarAnimation: true,
  overlayTheme: 'default', // 'default' | 'pixar' | 'shinchan' | 'royal_arcane' | 'marmot'
  overlayLayout: 'horizontal', // 'horizontal' | 'vertical'
  overlayNoteSize: 'xlarge', // 'normal' | 'large' | 'xlarge' | 'xxlarge'
};

const VALID_OVERLAY_THEMES = ['default', 'pixar', 'shinchan', 'royal_arcane', 'marmot', 'marmotto'];
const VALID_OVERLAY_LAYOUTS = ['horizontal', 'vertical'];
const VALID_OVERLAY_NOTE_SIZES = ['normal', 'large', 'xlarge', 'xxlarge'];

const DEFAULT_PAYMENT_SETTINGS = {
  bankName: 'ธนาคารกสิกรไทย',
  accountNumber: '1953448161',
  accountName: 'พิชาญเมธ ไชยชะนาญ',
  promptPayId: '',
  slipApiProvider: 'none', // 'none' | 'slipok' | 'easyslip'
  slipApiBranchId: '',
  slipApiKey: '',
};

const DEFAULT_FREE_QUEUE = {
  enabled: false,
  keyword: '!คิว, ขอคิว, คิวฟรี',
  autoStartFirst: true,
  current: null,
  waiting: [],
  usedUsers: [], // { userId, uniqueId, nickname, question, usedAt }
};

function getBangkokDayOfWeek() {
  const now = new Date();
  const bangkokStr = now.toLocaleString('en-US', { timeZone: 'Asia/Bangkok' });
  return new Date(bangkokStr).getDay(); // 0 = Sun ... 6 = Sat
}

class QueueManager {
  constructor(onChange, options = {}) {
    this.onChange = typeof onChange === 'function' ? onChange : () => {};
    this.storageDir = options.storageDir || DATA_DIR;
    this.stateFile = path.join(this.storageDir, 'queue-state.json');
    this.initialState = options.initialState || null;
    this.onPersist = typeof options.onPersist === 'function' ? options.onPersist : null;
    this.recentChats = new Map(); // userKey -> { comment, timestamp }
    this.state = {
      current: null,
      waiting: [],
      history: [],
      isPaused: false,
      settings: { ...DEFAULT_SETTINGS },
      voiceSettings: { ...DEFAULT_VOICE_SETTINGS },
      chatTtsSettings: { ...DEFAULT_CHAT_TTS_SETTINGS },
      packages: DEFAULT_PACKAGES.map((p) => ({ ...p, activeDays: [...p.activeDays] })),
      comboRules: [],
      comboProgress: {},
      paymentSettings: { ...DEFAULT_PAYMENT_SETTINGS },
      pendingSlips: [],
      usedTransRefs: [],
      freeQueue: {
        ...DEFAULT_FREE_QUEUE,
        waiting: [],
        usedUsers: [],
      },
      giftLogs: [],
      giftJar: {
        totalCount: 0,
        recentGifts: [],
        topSenders: {},
      },
    };
    this._load();
  }

  _load() {
    try {
      let parsed = null;
      if (this.initialState && typeof this.initialState === 'object' && Object.keys(this.initialState).length > 0) {
        parsed = this.initialState;
      } else if (fs.existsSync(this.stateFile)) {
        const raw = fs.readFileSync(this.stateFile, 'utf8');
        parsed = JSON.parse(raw);
      }
      if (parsed) {
        this.state = {
          current: parsed.current || null,
          waiting: Array.isArray(parsed.waiting) ? parsed.waiting : [],
          history: Array.isArray(parsed.history) ? parsed.history : [],
          isPaused: Boolean(parsed.isPaused),
          settings: {
            ...DEFAULT_SETTINGS,
            ...(parsed.settings || {}),
            sortMode: VALID_SORT_MODES.includes(parsed.settings?.sortMode)
              ? parsed.settings.sortMode
              : parsed.settings?.sortByPrice === false
                ? 'time'
                : 'transfer_price',
          },
          packages:
            Array.isArray(parsed.packages) && parsed.packages.length > 0
              ? parsed.packages
              : DEFAULT_PACKAGES.map((p) => ({ ...p, activeDays: [...p.activeDays] })),
          comboRules: Array.isArray(parsed.comboRules) ? parsed.comboRules : [],
          comboProgress: parsed.comboProgress && typeof parsed.comboProgress === 'object' ? parsed.comboProgress : {},
          paymentSettings: {
            ...DEFAULT_PAYMENT_SETTINGS,
            ...(parsed.paymentSettings || {}),
          },
          voiceSettings: {
            ...DEFAULT_VOICE_SETTINGS,
            ...(parsed.voiceSettings || {}),
          },
          chatTtsSettings: {
            ...DEFAULT_CHAT_TTS_SETTINGS,
            ...(parsed.chatTtsSettings || {}),
          },
          pendingSlips: Array.isArray(parsed.pendingSlips) ? parsed.pendingSlips : [],
          usedTransRefs: Array.isArray(parsed.usedTransRefs) ? parsed.usedTransRefs : [],
          freeQueue: {
            ...DEFAULT_FREE_QUEUE,
            ...(parsed.freeQueue || {}),
            waiting: Array.isArray(parsed.freeQueue?.waiting) ? parsed.freeQueue.waiting : [],
            usedUsers: Array.isArray(parsed.freeQueue?.usedUsers) ? parsed.freeQueue.usedUsers : [],
          },
          giftLogs: Array.isArray(parsed.giftLogs) ? parsed.giftLogs : [],
          giftJar: {
            totalCount: Number(parsed.giftJar?.totalCount) || 0,
            recentGifts: Array.isArray(parsed.giftJar?.recentGifts) ? parsed.giftJar.recentGifts : [],
            topSenders: parsed.giftJar?.topSenders && typeof parsed.giftJar.topSenders === 'object'
              ? parsed.giftJar.topSenders
              : {},
          },
        };
      }
    } catch (err) {
      console.error('[QueueManager] Failed to load state:', err.message);
    }
  }

  _save() {
    this._saveDirty = true;
    if (this._saveTimer) return;
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      if (!this._saveDirty) return;
      this._saveDirty = false;
      this._writeDiskAsync();
    }, 800);
  }

  _writeDiskAsync() {
    if (this._writingDisk) {
      this._saveDirty = true;
      return;
    }
    this._writingDisk = true;
    const payload = JSON.stringify(this.state);
    fs.promises
      .mkdir(this.storageDir, { recursive: true })
      .then(() => fs.promises.writeFile(this.stateFile, payload, 'utf8'))
      .catch((err) => {
        console.error('[QueueManager] Failed to save state:', err.message);
      })
      .finally(() => {
        this._writingDisk = false;
        if (this._saveDirty && !this._saveTimer) {
          this._save();
        }
      });
    if (this.onPersist) {
      try {
        this.onPersist(this.state);
      } catch (err) {
        console.error('[QueueManager] onPersist error:', err.message);
      }
    }
  }

  _emit() {
    this._save();
    const now = Date.now();
    const elapsed = now - (this._lastEmitAt || 0);
    if (elapsed >= 60) {
      if (this._emitTimer) {
        clearTimeout(this._emitTimer);
        this._emitTimer = null;
      }
      this._lastEmitAt = now;
      this.onChange(this.getState());
      return;
    }
    if (!this._emitTimer) {
      this._emitTimer = setTimeout(() => {
        this._emitTimer = null;
        this._lastEmitAt = Date.now();
        this.onChange(this.getState());
      }, Math.max(16, 60 - elapsed));
    }
  }

  _sortWaiting() {
    const mode = VALID_SORT_MODES.includes(this.state.settings.sortMode)
      ? this.state.settings.sortMode
      : this.state.settings.sortByPrice === false
        ? 'time'
        : 'transfer_price';

    this.state.waiting.sort((a, b) => {
      if (mode === 'gift_price') {
        const coinsA = Number(a.totalCoins) || 0;
        const coinsB = Number(b.totalCoins) || 0;
        if (coinsB !== coinsA) return coinsB - coinsA;
      } else if (mode === 'transfer_price') {
        const priceA = Number(a.amountBaht) || 0;
        const priceB = Number(b.amountBaht) || 0;
        if (priceB !== priceA) return priceB - priceA;
      }
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });
  }

  getState() {
    return {
      current: this.state.current,
      waiting: this.state.waiting,
      history: this.state.history,
      isPaused: this.state.isPaused,
      settings: this.state.settings,
      packages: this.state.packages,
      comboRules: this.state.comboRules || [],
      comboProgress: this.state.comboProgress || {},
      paymentSettings: {
        ...this.state.paymentSettings,
        // Mask API key slightly when sending to public? Admin needs it, public /api/pay/info will use separate endpoint
      },
      voiceSettings: this.getPublicVoiceSettings(),
      chatTtsSettings: this.getRawChatTtsSettings(),
      pendingSlips: this.state.pendingSlips,
      freeQueue: this.state.freeQueue,
      giftLogs: this.state.giftLogs || [],
      giftJar: {
        totalCount: this.state.giftJar?.totalCount || 0,
        recentGifts: this.state.giftJar?.recentGifts || [],
        topSenders: this.getTopGiftSenders(50),
      },
    };
  }

  getTopGiftSenders(limit = 5) {
    const map = this.state.giftJar?.topSenders || {};
    return Object.values(map)
      .sort((a, b) => {
        if ((b.totalCoins || 0) !== (a.totalCoins || 0)) {
          return (b.totalCoins || 0) - (a.totalCoins || 0);
        }
        return (b.giftCount || 0) - (a.giftCount || 0);
      })
      .slice(0, limit);
  }

  recordJarGift(gift) {
    if (!gift) return;
    if (!this.state.giftJar) {
      this.state.giftJar = { totalCount: 0, recentGifts: [], topSenders: {} };
    }
    const repeat = Math.max(1, Number(gift.repeatCount) || 1);
    const coins = (Number(gift.diamondCount) || 0) * repeat;
    const uniqueId = String(gift.uniqueId || gift.nickname || 'viewer').trim();
    const nickname = String(gift.nickname || uniqueId).trim();
    const key = String(gift.userId || uniqueId).toLowerCase();

    this.state.giftJar.totalCount = (this.state.giftJar.totalCount || 0) + repeat;

    const dropCount = Math.min(repeat, 6);
    for (let i = 0; i < dropCount; i += 1) {
      this.state.giftJar.recentGifts.push({
        giftName: String(gift.giftName || 'Gift'),
        giftPictureUrl: gift.giftPictureUrl || '',
      });
    }
    if (this.state.giftJar.recentGifts.length > 48) {
      this.state.giftJar.recentGifts = this.state.giftJar.recentGifts.slice(-48);
    }

    const existing = this.state.giftJar.topSenders[key] || {
      userId: String(gift.userId || uniqueId),
      uniqueId,
      nickname,
      totalCoins: 0,
      giftCount: 0,
    };
    existing.uniqueId = uniqueId;
    existing.nickname = nickname;
    existing.totalCoins += coins;
    existing.giftCount += repeat;
    this.state.giftJar.topSenders[key] = existing;

    if (!Array.isArray(this.state.giftLogs)) {
      this.state.giftLogs = [];
    }
    this.state.giftLogs.unshift({
      id: crypto.randomUUID(),
      userId: String(gift.userId || uniqueId),
      uniqueId,
      nickname,
      giftId: gift.giftId || null,
      giftName: String(gift.giftName || 'Gift'),
      giftPictureUrl: gift.giftPictureUrl || '',
      diamondCount: Number(gift.diamondCount) || 0,
      repeatCount: repeat,
      totalCoins: coins,
      createdAt: new Date().toISOString(),
    });
    if (this.state.giftLogs.length > MAX_GIFT_LOGS) {
      this.state.giftLogs = this.state.giftLogs.slice(0, MAX_GIFT_LOGS);
    }

    this._emit();
  }

  clearGiftLogs() {
    this.state.giftLogs = [];
    this._emit();
    return this.getState();
  }

  resetGiftJar() {
    this.state.giftJar = {
      totalCount: 0,
      recentGifts: [],
      topSenders: {},
    };
    this._emit();
    return this.getState();
  }

  getPublicPaymentInfo() {
    const today = getBangkokDayOfWeek();
    const activePackages = this.state.packages
      .filter((p) => p.enabled && Array.isArray(p.activeDays) && p.activeDays.includes(today))
      .sort((a, b) => a.price - b.price);

    return {
      todayDay: today,
      isPaused: this.state.isPaused,
      packages: activePackages,
      bankName: this.state.paymentSettings.bankName,
      accountNumber: this.state.paymentSettings.accountNumber,
      accountName: this.state.paymentSettings.accountName,
      hasPromptPay: Boolean(this.state.paymentSettings.promptPayId),
      hasAutoVerify:
        this.state.paymentSettings.slipApiProvider !== 'none' &&
        Boolean(this.state.paymentSettings.slipApiKey),
      freeQueueEnabled: Boolean(this.state.freeQueue.enabled),
      freeQueueKeyword: this.state.freeQueue.keyword,
    };
  }

  isTransRefUsed(transRef) {
    if (!transRef) return false;
    return this.state.usedTransRefs.includes(String(transRef));
  }

  markTransRefUsed(transRef) {
    if (!transRef) return;
    const ref = String(transRef);
    if (!this.state.usedTransRefs.includes(ref)) {
      this.state.usedTransRefs.push(ref);
      if (this.state.usedTransRefs.length > 1000) {
        this.state.usedTransRefs = this.state.usedTransRefs.slice(-1000);
      }
    }
  }

  enqueueGift(gift) {
    if (this.state.isPaused) {
      return { added: false, reason: 'Queue is currently paused' };
    }

    const repeatCount = Math.max(1, Number(gift.repeatCount) || 1);
    const totalCoins = (Number(gift.diamondCount) || 0) * repeatCount;
    const { minCoins, allowedGifts, allowDuplicateUser, autoStartFirst } = this.state.settings;
    const uniqueId = String(gift.uniqueId || gift.nickname || 'unknown');
    const giftNameLower = String(gift.giftName || '').trim().toLowerCase();

    // Check Gift Combo Rules first (e.g. Heart Me + Whale = Queue!)
    const activeRules = (this.state.comboRules || []).filter((r) => r && r.enabled && Array.isArray(r.requirements) && r.requirements.length > 0);
    const matchingRules = activeRules.filter((r) =>
      r.requirements.some((req) => String(req.giftName || '').trim().toLowerCase() === giftNameLower)
    );

    if (matchingRules.length > 0) {
      if (!this.state.comboProgress || typeof this.state.comboProgress !== 'object') {
        this.state.comboProgress = {};
      }
      const userKey = String(gift.userId || uniqueId).trim().toLowerCase();
      if (!this.state.comboProgress[userKey]) {
        this.state.comboProgress[userKey] = {
          uniqueId,
          nickname: String(gift.nickname || uniqueId),
          rules: {},
        };
      }
      const userProg = this.state.comboProgress[userKey];
      userProg.uniqueId = uniqueId;
      userProg.nickname = String(gift.nickname || uniqueId);

      let completedRule = null;
      let completedCoins = totalCoins;
      let progressText = '';

      for (const rule of matchingRules) {
        if (!userProg.rules[rule.id]) {
          userProg.rules[rule.id] = { counts: {}, coinsAcc: 0, updatedAt: new Date().toISOString() };
        }
        const rp = userProg.rules[rule.id];
        rp.counts[giftNameLower] = (Number(rp.counts[giftNameLower]) || 0) + repeatCount;
        rp.coinsAcc = (Number(rp.coinsAcc) || 0) + totalCoins;
        rp.updatedAt = new Date().toISOString();

        const allMet = rule.requirements.every((req) => {
          const rk = String(req.giftName || '').trim().toLowerCase();
          return (Number(rp.counts[rk]) || 0) >= Math.max(1, Number(req.count) || 1);
        });

        if (allMet && !completedRule) {
          for (const req of rule.requirements) {
            const rk = String(req.giftName || '').trim().toLowerCase();
            rp.counts[rk] = Math.max(0, (Number(rp.counts[rk]) || 0) - Math.max(1, Number(req.count) || 1));
          }
          completedCoins = Math.max(totalCoins, Number(rp.coinsAcc) || 0);
          rp.coinsAcc = 0;
          completedRule = rule;
        } else if (!progressText) {
          progressText = rule.requirements
            .map((req) => {
              const rk = String(req.giftName || '').trim().toLowerCase();
              const cur = Math.min(Number(rp.counts[rk]) || 0, Math.max(1, Number(req.count) || 1));
              return `${req.giftName} ${cur}/${Math.max(1, Number(req.count) || 1)}`;
            })
            .join(' + ');
        }
      }

      if (!completedRule) {
        this._emit();
        return {
          added: false,
          comboProgress: true,
          reason: `สะสมคอมโบ (${progressText})`,
        };
      }

      if (!allowDuplicateUser) {
        const inCurrent =
          this.state.current &&
          this.state.current.uniqueId.toLowerCase() === uniqueId.toLowerCase();
        const inWaiting = this.state.waiting.some(
          (item) => item.uniqueId.toLowerCase() === uniqueId.toLowerCase()
        );
        if (inCurrent || inWaiting) {
          return {
            added: false,
            reason: `User @${uniqueId} is already in the queue`,
          };
        }
      }

      let initialNote = gift.note ? String(gift.note).trim() : '';
      let noteSource = initialNote ? 'manual' : null;
      if (!initialNote && this.state.settings.captureChatQuestions) {
        const now = Date.now();
        const keys = [String(gift.userId || '').toLowerCase(), String(uniqueId || '').toLowerCase()].filter(Boolean);
        for (const k of keys) {
          const rec = this.recentChats.get(k);
          if (rec && now - rec.timestamp <= 2 * 60 * 1000) {
            initialNote = rec.comment;
            noteSource = 'pre_gift';
            break;
          }
        }
      }

      const comboSummary = completedRule.requirements
        .map((r) => `${r.giftName}${Number(r.count) > 1 ? ` x${r.count}` : ''}`)
        .join(' + ');
      const comboItem = {
        id: crypto.randomUUID(),
        source: 'tiktok',
        userId: String(gift.userId || uniqueId),
        uniqueId,
        nickname: String(gift.nickname || uniqueId),
        profilePictureUrl: gift.profilePictureUrl || '',
        giftId: gift.giftId || null,
        giftName: `🎯 ${completedRule.name} (${comboSummary})`,
        giftPictureUrl: gift.giftPictureUrl || '',
        repeatCount: 1,
        diamondCount: completedCoins,
        totalCoins: completedCoins,
        isCombo: true,
        comboRuleName: completedRule.name,
        packageName: null,
        amountBaht: 0,
        note: initialNote,
        noteSource,
        isManual: Boolean(gift.isManual),
        createdAt: new Date().toISOString(),
        startedAt: null,
        finishedAt: null,
        status: 'waiting',
      };

      if (autoStartFirst && !this.state.current) {
        comboItem.status = 'active';
        comboItem.startedAt = new Date().toISOString();
        this.state.current = comboItem;
      } else {
        this.state.waiting.push(comboItem);
        this._sortWaiting();
      }

      this._emit();
      return { added: true, item: comboItem, comboCompleted: completedRule.name };
    }

    if (totalCoins < (Number(minCoins) || 0)) {
      return {
        added: false,
        reason: `Gift coins (${totalCoins}) below minimum (${minCoins})`,
      };
    }

    if (Array.isArray(allowedGifts) && allowedGifts.length > 0) {
      const matched = allowedGifts.some(
        (g) => String(g).trim().toLowerCase() === giftNameLower
      );
      if (!matched) {
        return {
          added: false,
          reason: `Gift "${gift.giftName}" is not in allowed gifts list`,
        };
      }
    }

    if (!allowDuplicateUser) {
      const inCurrent =
        this.state.current &&
        this.state.current.uniqueId.toLowerCase() === uniqueId.toLowerCase();
      const inWaiting = this.state.waiting.some(
        (item) => item.uniqueId.toLowerCase() === uniqueId.toLowerCase()
      );
      if (inCurrent || inWaiting) {
        return {
          added: false,
          reason: `User @${uniqueId} is already in the queue`,
        };
      }
    }

    let initialNote = gift.note ? String(gift.note).trim() : '';
    let noteSource = initialNote ? 'manual' : null;
    if (!initialNote && this.state.settings.captureChatQuestions) {
      const now = Date.now();
      const keys = [
        String(gift.userId || '').toLowerCase(),
        String(uniqueId || '').toLowerCase(),
      ].filter(Boolean);
      for (const k of keys) {
        const rec = this.recentChats.get(k);
        if (rec && now - rec.timestamp <= 2 * 60 * 1000) {
          initialNote = rec.comment;
          noteSource = 'pre_gift';
          break;
        }
      }
    }

    const item = {
      id: crypto.randomUUID(),
      source: 'tiktok',
      userId: String(gift.userId || uniqueId),
      uniqueId,
      nickname: String(gift.nickname || uniqueId),
      profilePictureUrl: gift.profilePictureUrl || '',
      giftId: gift.giftId || null,
      giftName: String(gift.giftName || 'Gift'),
      giftPictureUrl: gift.giftPictureUrl || '',
      repeatCount: Number(gift.repeatCount) || 1,
      diamondCount: Number(gift.diamondCount) || 0,
      totalCoins,
      packageName: null,
      amountBaht: 0,
      note: initialNote,
      noteSource,
      isManual: Boolean(gift.isManual),
      createdAt: new Date().toISOString(),
      startedAt: null,
      finishedAt: null,
      status: 'waiting',
    };

    if (autoStartFirst && !this.state.current) {
      item.status = 'active';
      item.startedAt = new Date().toISOString();
      this.state.current = item;
    } else {
      this.state.waiting.push(item);
      this._sortWaiting();
    }

    this._emit();
    return { added: true, item };
  }

  attachChatQuestion({ userId, uniqueId, comment }) {
    if (!this.state.settings.captureChatQuestions) return false;
    const text = String(comment || '').trim();
    if (!text) return false;

    const now = Date.now();
    const uIdKey = String(userId || '').trim().toLowerCase();
    const uNameKey = String(uniqueId || '').trim().toLowerCase();
    if (uIdKey) this.recentChats.set(uIdKey, { comment: text, timestamp: now });
    if (uNameKey) this.recentChats.set(uNameKey, { comment: text, timestamp: now });

    // Prune stale recentChats entries occasionally
    if (this.recentChats.size > 300) {
      for (const [k, v] of this.recentChats.entries()) {
        if (now - v.timestamp > 5 * 60 * 1000) this.recentChats.delete(k);
      }
    }

    const matchesUser = (item) => {
      if (!item) return false;
      const itemUid = String(item.userId || '').toLowerCase();
      const itemName = String(item.uniqueId || '').toLowerCase();
      return (uIdKey && itemUid === uIdKey) || (uNameKey && itemName === uNameKey);
    };

    const targets = [];
    if (matchesUser(this.state.current)) targets.push(this.state.current);
    for (const w of this.state.waiting) {
      if (matchesUser(w)) targets.push(w);
    }

    if (targets.length === 0) return false;

    let changed = false;
    for (const item of targets) {
      if (item.noteSource === 'manual') continue;
      if (!item.note || item.noteSource === 'pre_gift') {
        item.note = text;
        item.noteSource = 'chat';
        changed = true;
      } else {
        const lines = String(item.note).split('\n').map((l) => l.trim()).filter(Boolean);
        if (!lines.includes(text)) {
          lines.push(text);
          while (lines.length > 6 || lines.join('\n').length > 400) {
            if (lines.length <= 1) break;
            lines.shift();
          }
          item.note = lines.join('\n');
          item.noteSource = 'chat';
          changed = true;
        }
      }
    }

    if (changed) {
      this._emit();
    }
    return changed;
  }

  updateItemNote(id, note) {
    const cleanNote = String(note || '').trim();
    const targets = [this.state.current, ...this.state.waiting].filter(Boolean);
    const item = targets.find((x) => x.id === id);
    if (!item) return null;
    item.note = cleanNote;
    item.noteSource = cleanNote ? 'manual' : null;
    this._emit();
    return item;
  }

  enqueueTransfer({
    uniqueId,
    nickname,
    packageId,
    packageName,
    amountBaht,
    transRef,
    verifiedBy,
    note,
  }) {
    const cleanId = String(uniqueId || nickname || 'guest').trim().replace(/^@+/, '');
    const cleanNick = String(nickname || cleanId).trim();
    const price = Number(amountBaht) || 0;

    if (transRef) {
      this.markTransRefUsed(transRef);
    }

    const item = {
      id: crypto.randomUUID(),
      source: 'transfer',
      userId: cleanId,
      uniqueId: cleanId,
      nickname: cleanNick,
      profilePictureUrl: '',
      giftId: null,
      giftName: String(packageName || 'โอนชำระ'),
      giftPictureUrl: '',
      repeatCount: 1,
      diamondCount: 0,
      totalCoins: 0,
      packageId: packageId || null,
      packageName: String(packageName || 'โอนชำระ'),
      amountBaht: price,
      transRef: transRef || null,
      verifiedBy: verifiedBy || 'admin',
      note: note ? String(note).trim() : '',
      isManual: false,
      createdAt: new Date().toISOString(),
      startedAt: null,
      finishedAt: null,
      status: 'waiting',
    };

    if (this.state.settings.autoStartFirst && !this.state.current) {
      item.status = 'active';
      item.startedAt = new Date().toISOString();
      this.state.current = item;
    } else {
      this.state.waiting.push(item);
      this._sortWaiting();
    }

    this._emit();
    return item;
  }

  addPendingSlip(slip) {
    const record = {
      id: crypto.randomUUID(),
      uniqueId: String(slip.uniqueId || '').trim().replace(/^@+/, ''),
      nickname: String(slip.nickname || slip.uniqueId || '').trim(),
      packageId: slip.packageId,
      packageName: slip.packageName,
      amountBaht: Number(slip.amountBaht) || 0,
      transRef: slip.transRef || null,
      qrPayload: slip.qrPayload || null,
      slipImageDataUrl: slip.slipImageDataUrl || '',
      note: slip.note || '',
      verifyMessage: slip.verifyMessage || 'รอแอดมินตรวจสอบสลิป',
      createdAt: new Date().toISOString(),
    };
    this.state.pendingSlips.unshift(record);
    this._emit();
    return record;
  }

  approvePendingSlip(id) {
    const idx = this.state.pendingSlips.findIndex((s) => s.id === id);
    if (idx === -1) return null;
    const slip = this.state.pendingSlips.splice(idx, 1)[0];
    const item = this.enqueueTransfer({
      uniqueId: slip.uniqueId,
      nickname: slip.nickname,
      packageId: slip.packageId,
      packageName: slip.packageName,
      amountBaht: slip.amountBaht,
      transRef: slip.transRef,
      verifiedBy: 'admin_manual',
      note: slip.note,
    });
    return item;
  }

  rejectPendingSlip(id) {
    const before = this.state.pendingSlips.length;
    this.state.pendingSlips = this.state.pendingSlips.filter((s) => s.id !== id);
    if (this.state.pendingSlips.length !== before) {
      this._emit();
    }
    return this.getState();
  }

  // Package Management
  addPackage({ name, price, enabled = true, activeDays = ALL_DAYS }) {
    const pkg = {
      id: `pkg-${crypto.randomUUID().slice(0, 8)}`,
      name: String(name || 'แพคเกจใหม่').trim(),
      price: Math.max(1, Number(price) || 1),
      enabled: Boolean(enabled),
      activeDays: Array.isArray(activeDays)
        ? activeDays.map(Number).filter((d) => d >= 0 && d <= 6)
        : [...ALL_DAYS],
    };
    this.state.packages.push(pkg);
    this.state.packages.sort((a, b) => a.price - b.price);
    this._emit();
    return pkg;
  }

  updatePackage(id, partial) {
    const pkg = this.state.packages.find((p) => p.id === id);
    if (!pkg) return null;
    if (partial.name !== undefined) pkg.name = String(partial.name).trim();
    if (partial.price !== undefined) pkg.price = Math.max(1, Number(partial.price) || 1);
    if (partial.enabled !== undefined) pkg.enabled = Boolean(partial.enabled);
    if (Array.isArray(partial.activeDays)) {
      pkg.activeDays = partial.activeDays.map(Number).filter((d) => d >= 0 && d <= 6);
    }
    this.state.packages.sort((a, b) => a.price - b.price);
    this._emit();
    return pkg;
  }

  deletePackage(id) {
    const before = this.state.packages.length;
    this.state.packages = this.state.packages.filter((p) => p.id !== id);
    if (this.state.packages.length !== before) {
      this._emit();
      return true;
    }
    return false;
  }

  getPublicVoiceSettings() {
    const v = { ...DEFAULT_VOICE_SETTINGS, ...(this.state.voiceSettings || {}) };
    return {
      enabled: Boolean(v.enabled),
      provider: VALID_VOICE_PROVIDERS.includes(v.provider) ? v.provider : 'browser',
      template: v.template,
      transferTemplate: v.transferTemplate,
      freeTemplate: v.freeTemplate,
      playOnDashboard: v.playOnDashboard !== false,
      playOnOverlay: v.playOnOverlay !== false,
      chime: v.chime !== false,
      includeNote: v.includeNote !== false,
      randomVoice: Boolean(v.randomVoice),
      volume: Number(v.volume ?? 1),
      browserRate: Number(v.browserRate ?? 1.08),
      browserPitch: Number(v.browserPitch ?? 1.15),
      geminiVoice: GEMINI_VOICES.includes(v.geminiVoice) ? v.geminiVoice : 'Puck',
      geminiStylePrompt: v.geminiStylePrompt,
      hasGeminiKey: Boolean(v.geminiApiKey),
      elevenLabsVoiceId: v.elevenLabsVoiceId || '',
      elevenLabsModel: v.elevenLabsModel || 'eleven_multilingual_v2',
      elevenLabsStability: Number(v.elevenLabsStability ?? 0.4),
      elevenLabsStyle: Number(v.elevenLabsStyle ?? 0.7),
      hasElevenLabsKey: Boolean(v.elevenLabsApiKey),
    };
  }

  getRawVoiceSettings() {
    return { ...DEFAULT_VOICE_SETTINGS, ...(this.state.voiceSettings || {}) };
  }

  updateVoiceSettings(partial = {}) {
    const cur = this.getRawVoiceSettings();
    if (partial.enabled !== undefined) cur.enabled = Boolean(partial.enabled);
    if (VALID_VOICE_PROVIDERS.includes(partial.provider)) cur.provider = partial.provider;
    if (partial.template !== undefined) cur.template = String(partial.template).trim().slice(0, 220) || DEFAULT_VOICE_SETTINGS.template;
    if (partial.transferTemplate !== undefined) cur.transferTemplate = String(partial.transferTemplate).trim().slice(0, 220) || DEFAULT_VOICE_SETTINGS.transferTemplate;
    if (partial.freeTemplate !== undefined) cur.freeTemplate = String(partial.freeTemplate).trim().slice(0, 220) || DEFAULT_VOICE_SETTINGS.freeTemplate;
    if (partial.playOnDashboard !== undefined) cur.playOnDashboard = Boolean(partial.playOnDashboard);
    if (partial.playOnOverlay !== undefined) cur.playOnOverlay = Boolean(partial.playOnOverlay);
    if (partial.chime !== undefined) cur.chime = Boolean(partial.chime);
    if (partial.includeNote !== undefined) cur.includeNote = Boolean(partial.includeNote);
    if (partial.randomVoice !== undefined) cur.randomVoice = Boolean(partial.randomVoice);
    if (partial.volume !== undefined) cur.volume = Math.max(0, Math.min(1, Number(partial.volume) || 1));
    if (partial.browserRate !== undefined) cur.browserRate = Math.max(0.6, Math.min(1.6, Number(partial.browserRate) || 1.08));
    if (partial.browserPitch !== undefined) cur.browserPitch = Math.max(0.5, Math.min(1.8, Number(partial.browserPitch) || 1.15));
    if (GEMINI_VOICES.includes(partial.geminiVoice)) cur.geminiVoice = partial.geminiVoice;
    if (partial.geminiStylePrompt !== undefined) cur.geminiStylePrompt = String(partial.geminiStylePrompt).trim().slice(0, 260);
    if (partial.clearGeminiKey) cur.geminiApiKey = '';
    else if (partial.geminiApiKey !== undefined && String(partial.geminiApiKey).trim()) {
      cur.geminiApiKey = String(partial.geminiApiKey).trim();
    }
    if (partial.clearElevenLabsKey) cur.elevenLabsApiKey = '';
    else if (partial.elevenLabsApiKey !== undefined && String(partial.elevenLabsApiKey).trim()) {
      cur.elevenLabsApiKey = String(partial.elevenLabsApiKey).trim();
    }
    if (partial.elevenLabsVoiceId !== undefined) cur.elevenLabsVoiceId = String(partial.elevenLabsVoiceId).trim().slice(0, 80);
    if (partial.elevenLabsModel !== undefined) cur.elevenLabsModel = String(partial.elevenLabsModel).trim().slice(0, 60) || 'eleven_multilingual_v2';
    if (partial.elevenLabsStability !== undefined) cur.elevenLabsStability = Math.max(0, Math.min(1, Number(partial.elevenLabsStability)));
    if (partial.elevenLabsStyle !== undefined) cur.elevenLabsStyle = Math.max(0, Math.min(1, Number(partial.elevenLabsStyle)));

    this.state.voiceSettings = cur;
    this._emit();
    return this.getPublicVoiceSettings();
  }

  getRawChatTtsSettings() {
    return { ...DEFAULT_CHAT_TTS_SETTINGS, ...(this.state.chatTtsSettings || {}) };
  }

  updateChatTtsSettings(partial = {}) {
    const cur = this.getRawChatTtsSettings();
    if (partial.enabled !== undefined) cur.enabled = Boolean(partial.enabled);
    if (partial.language === 'en' || partial.language === 'th') cur.language = partial.language;
    if (VALID_VOICE_PROVIDERS.includes(partial.provider)) cur.provider = partial.provider;
    if (partial.voice !== undefined) cur.voice = String(partial.voice || 'Puck').trim();
    if (partial.randomVoice !== undefined) cur.randomVoice = Boolean(partial.randomVoice);
    if (partial.rate !== undefined) cur.rate = Math.max(0.6, Math.min(1.6, Number(partial.rate) || 1.08));
    if (partial.pitch !== undefined) cur.pitch = Math.max(0.5, Math.min(1.8, Number(partial.pitch) || 1.12));
    if (partial.volume !== undefined) cur.volume = Math.max(0, Math.min(1, Number(partial.volume) ?? 1));
    if (partial.chime !== undefined) cur.chime = Boolean(partial.chime);
    if (partial.readSenderName !== undefined) cur.readSenderName = Boolean(partial.readSenderName);
    if (partial.playOnDashboard !== undefined) cur.playOnDashboard = Boolean(partial.playOnDashboard);
    if (partial.playOnOverlay !== undefined) cur.playOnOverlay = Boolean(partial.playOnOverlay);

    if (partial.allowAll !== undefined) cur.allowAll = Boolean(partial.allowAll);
    if (partial.allowFollowers !== undefined) cur.allowFollowers = Boolean(partial.allowFollowers);
    if (partial.allowSubscribers !== undefined) cur.allowSubscribers = Boolean(partial.allowSubscribers);
    if (partial.allowModerators !== undefined) cur.allowModerators = Boolean(partial.allowModerators);
    if (partial.allowTeamMembers !== undefined) cur.allowTeamMembers = Boolean(partial.allowTeamMembers);
    if (partial.minTeamLevel !== undefined) cur.minTeamLevel = Math.max(1, Number(partial.minTeamLevel) || 1);
    if (partial.allowTopGifters !== undefined) cur.allowTopGifters = Boolean(partial.allowTopGifters);
    if (partial.topGifterLimit !== undefined) cur.topGifterLimit = Math.max(1, Math.min(50, Number(partial.topGifterLimit) || 3));
    if (partial.allowCustomList !== undefined) cur.allowCustomList = Boolean(partial.allowCustomList);

    const parseList = (v) => (Array.isArray(v) ? v : String(v || '').split(/[,\n]+/))
      .map((x) => String(x).trim().replace(/^@+/, '').toLowerCase())
      .filter(Boolean);

    if (partial.allowedUsers !== undefined) cur.allowedUsers = parseList(partial.allowedUsers);
    if (VALID_CHAT_COMMENT_MODES.includes(partial.commentMode)) cur.commentMode = partial.commentMode;
    if (partial.commandPrefix !== undefined) cur.commandPrefix = String(partial.commandPrefix || '!tts').trim() || '!tts';
    if (partial.blockedUsers !== undefined) cur.blockedUsers = parseList(partial.blockedUsers);

    if (partial.customUserVoices !== undefined) {
      if (typeof partial.customUserVoices === 'string') {
        const map = {};
        partial.customUserVoices.split(/\r?\n/).forEach((line) => {
          const [u, v] = line.split('=').map((s) => String(s || '').trim());
          if (u && v) map[u.replace(/^@+/, '').toLowerCase()] = v;
        });
        cur.customUserVoices = map;
      } else if (partial.customUserVoices && typeof partial.customUserVoices === 'object') {
        cur.customUserVoices = partial.customUserVoices;
      }
    }

    this.state.chatTtsSettings = cur;
    this._emit();
    return this.getRawChatTtsSettings();
  }

  updatePaymentSettings(partial) {
    const cur = this.state.paymentSettings;
    if (partial.bankName !== undefined) cur.bankName = String(partial.bankName).trim();
    if (partial.accountNumber !== undefined) cur.accountNumber = String(partial.accountNumber).trim();
    if (partial.accountName !== undefined) cur.accountName = String(partial.accountName).trim();
    if (partial.promptPayId !== undefined) cur.promptPayId = String(partial.promptPayId).trim().replace(/[^0-9]/g, '');
    if (partial.slipApiProvider !== undefined) cur.slipApiProvider = String(partial.slipApiProvider);
    if (partial.slipApiBranchId !== undefined) cur.slipApiBranchId = String(partial.slipApiBranchId).trim();
    if (partial.slipApiKey !== undefined) cur.slipApiKey = String(partial.slipApiKey).trim();
    this._emit();
    return cur;
  }

  nextQueue() {
    if (this.state.current) {
      const finished = {
        ...this.state.current,
        status: 'completed',
        finishedAt: new Date().toISOString(),
      };
      this.state.history.unshift(finished);
      if (this.state.history.length > MAX_HISTORY) {
        this.state.history = this.state.history.slice(0, MAX_HISTORY);
      }
      this.state.current = null;
    }

    if (this.state.waiting.length > 0) {
      const next = this.state.waiting.shift();
      next.status = 'active';
      next.startedAt = new Date().toISOString();
      this.state.current = next;
    }

    this._emit();
    return this.getState();
  }

  undoFinishQueue() {
    if (!Array.isArray(this.state.history) || this.state.history.length === 0) {
      return { restored: false, state: this.getState() };
    }

    const lastFinished = this.state.history.shift();
    if (this.state.current) {
      const demoted = {
        ...this.state.current,
        status: 'waiting',
        startedAt: null,
      };
      this.state.waiting.unshift(demoted);
    }

    this.state.current = {
      ...lastFinished,
      status: 'active',
      finishedAt: null,
      startedAt: lastFinished.startedAt || new Date().toISOString(),
    };

    this._emit();
    return { restored: true, item: this.state.current, state: this.getState() };
  }

  addComboRule({ name, requirements }) {
    const cleanName = String(name || '').trim();
    const cleanReqs = Array.isArray(requirements)
      ? requirements
          .map((r) => ({
            giftName: String(r.giftName || '').trim(),
            count: Math.max(1, Number(r.count) || 1),
          }))
          .filter((r) => r.giftName)
      : [];
    if (!cleanName || cleanReqs.length === 0) {
      throw new Error('กรุณาระบุชื่อคอมโบและของขวัญอย่างน้อย 1 รายการ');
    }
    if (!Array.isArray(this.state.comboRules)) this.state.comboRules = [];
    const rule = {
      id: `combo-${crypto.randomUUID()}`,
      name: cleanName,
      enabled: true,
      requirements: cleanReqs,
    };
    this.state.comboRules.push(rule);
    this._emit();
    return rule;
  }

  toggleComboRule(id, enabled) {
    const rule = (this.state.comboRules || []).find((r) => r.id === id);
    if (!rule) return null;
    rule.enabled = Boolean(enabled);
    this._emit();
    return rule;
  }

  deleteComboRule(id) {
    const before = (this.state.comboRules || []).length;
    this.state.comboRules = (this.state.comboRules || []).filter((r) => r.id !== id);
    if (this.state.comboRules.length !== before) {
      this._emit();
    }
    return this.state.comboRules;
  }

  resetComboProgress() {
    this.state.comboProgress = {};
    this._emit();
    return this.getState();
  }

  skipCurrent() {
    if (!this.state.current || this.state.waiting.length === 0) {
      return this.getState();
    }

    const skippedItem = {
      ...this.state.current,
      status: 'waiting',
      startedAt: null,
    };

    const next = this.state.waiting.shift();
    next.status = 'active';
    next.startedAt = new Date().toISOString();
    this.state.current = next;
    this.state.waiting.unshift(skippedItem);

    this._emit();
    return this.getState();
  }

  finishCurrentOnly() {
    if (!this.state.current) {
      return this.getState();
    }
    const finished = {
      ...this.state.current,
      status: 'completed',
      finishedAt: new Date().toISOString(),
    };
    this.state.history.unshift(finished);
    if (this.state.history.length > MAX_HISTORY) {
      this.state.history = this.state.history.slice(0, MAX_HISTORY);
    }
    this.state.current = null;
    this._emit();
    return this.getState();
  }

  removeWaiting(id) {
    const before = this.state.waiting.length;
    this.state.waiting = this.state.waiting.filter((item) => item.id !== id);
    if (this.state.waiting.length !== before) {
      this._emit();
    }
    return this.getState();
  }

  moveWaiting(id, direction) {
    const idx = this.state.waiting.findIndex((item) => item.id === id);
    if (idx === -1) return this.getState();

    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= this.state.waiting.length) {
      return this.getState();
    }

    const temp = this.state.waiting[idx];
    this.state.waiting[idx] = this.state.waiting[targetIdx];
    this.state.waiting[targetIdx] = temp;
    this._emit();
    return this.getState();
  }

  clearWaiting() {
    this.state.waiting = [];
    this._emit();
    return this.getState();
  }

  clearHistory() {
    this.state.history = [];
    this._emit();
    return this.getState();
  }

  setPaused(isPaused) {
    this.state.isPaused = Boolean(isPaused);
    this._emit();
    return this.getState();
  }

  updateSettings(partial) {
    const next = { ...this.state.settings };
    if (partial.minCoins !== undefined) {
      next.minCoins = Math.max(0, Number(partial.minCoins) || 0);
    }
    if (partial.allowedGifts !== undefined) {
      if (Array.isArray(partial.allowedGifts)) {
        next.allowedGifts = partial.allowedGifts
          .map((g) => String(g).trim())
          .filter(Boolean);
      } else if (typeof partial.allowedGifts === 'string') {
        next.allowedGifts = partial.allowedGifts
          .split(',')
          .map((g) => g.trim())
          .filter(Boolean);
      }
    }
    if (partial.allowDuplicateUser !== undefined) {
      next.allowDuplicateUser = Boolean(partial.allowDuplicateUser);
    }
    if (partial.autoStartFirst !== undefined) {
      next.autoStartFirst = Boolean(partial.autoStartFirst);
    }
    if (partial.sortMode !== undefined && VALID_SORT_MODES.includes(partial.sortMode)) {
      next.sortMode = partial.sortMode;
      next.sortByPrice = partial.sortMode !== 'time';
    } else if (partial.sortByPrice !== undefined) {
      next.sortByPrice = Boolean(partial.sortByPrice);
      next.sortMode = next.sortByPrice ? 'transfer_price' : 'time';
    }
    if (partial.captureChatQuestions !== undefined) {
      next.captureChatQuestions = Boolean(partial.captureChatQuestions);
    }
    if (partial.showGiftJarAnimation !== undefined) {
      next.showGiftJarAnimation = Boolean(partial.showGiftJarAnimation);
    }
    if (VALID_OVERLAY_THEMES.includes(partial.overlayTheme)) {
      next.overlayTheme = partial.overlayTheme;
    }
    if (VALID_OVERLAY_LAYOUTS.includes(partial.overlayLayout)) {
      next.overlayLayout = partial.overlayLayout;
    }
    if (VALID_OVERLAY_NOTE_SIZES.includes(partial.overlayNoteSize)) {
      next.overlayNoteSize = partial.overlayNoteSize;
    }

    this.state.settings = next;
    this._sortWaiting();
    this._emit();
    return this.getState();
  }

  // ==========================================
  // Free Queue (1 time per Live, isolated from Paid Queue)
  // ==========================================

  hasUsedFreeQueue(userId, uniqueId) {
    const uid = String(userId || '').trim().toLowerCase();
    const uname = String(uniqueId || '').trim().toLowerCase();
    return this.state.freeQueue.usedUsers.some((u) => {
      const uUid = String(u.userId || '').toLowerCase();
      const uName = String(u.uniqueId || '').toLowerCase();
      return (uid && uUid === uid) || (uname && uName === uname);
    });
  }

  enqueueFree({ userId, uniqueId, nickname, question }) {
    const fq = this.state.freeQueue;
    if (!fq.enabled) {
      return { added: false, reason: 'ระบบคิวฟรีปิดอยู่' };
    }

    const cleanUniqueId = String(uniqueId || nickname || 'guest').trim().replace(/^@+/, '');
    const cleanUserId = String(userId || cleanUniqueId).trim();
    const cleanNick = String(nickname || cleanUniqueId).trim();

    if (!cleanUniqueId) {
      return { added: false, reason: 'กรุณาระบุชื่อผู้ใช้' };
    }

    if (this.hasUsedFreeQueue(cleanUserId, cleanUniqueId)) {
      return {
        added: false,
        reason: `@${cleanUniqueId} ใช้สิทธิ์คิวฟรีในไลฟ์นี้ไปแล้ว (จำกัด 1 ครั้ง/ไลฟ์)`,
      };
    }

    const cleanQuestion = String(question || '').trim();
    const item = {
      id: `free-${crypto.randomUUID()}`,
      source: 'free',
      userId: cleanUserId,
      uniqueId: cleanUniqueId,
      nickname: cleanNick,
      note: cleanQuestion,
      createdAt: new Date().toISOString(),
      startedAt: null,
      status: 'waiting',
    };

    fq.usedUsers.unshift({
      userId: cleanUserId,
      uniqueId: cleanUniqueId,
      nickname: cleanNick,
      question: cleanQuestion,
      usedAt: item.createdAt,
    });

    if (fq.autoStartFirst && !fq.current) {
      item.status = 'active';
      item.startedAt = new Date().toISOString();
      fq.current = item;
    } else {
      fq.waiting.push(item);
    }

    this._emit();
    return { added: true, item };
  }

  handleFreeQueueChat({ userId, uniqueId, nickname, comment }) {
    const fq = this.state.freeQueue;
    if (!fq.enabled) return { matched: false };

    const text = String(comment || '').trim();
    if (!text) return { matched: false };

    const keywords = String(fq.keyword || '')
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);

    const textLower = text.toLowerCase();
    let matchedKeyword = null;
    for (const kw of keywords) {
      if (textLower.startsWith(kw.toLowerCase())) {
        matchedKeyword = kw;
        break;
      }
    }

    if (matchedKeyword) {
      const question = text.slice(matchedKeyword.length).trim().replace(/^[:\-]\s*/, '');
      const res = this.enqueueFree({ userId, uniqueId, nickname, question });
      return { matched: true, ...res };
    }

    // If user is already in freeQueue current/waiting, attach follow-up chat as question
    const uid = String(userId || '').toLowerCase();
    const uname = String(uniqueId || '').toLowerCase();
    const matchesUser = (item) => {
      if (!item) return false;
      return (
        (uid && String(item.userId || '').toLowerCase() === uid) ||
        (uname && String(item.uniqueId || '').toLowerCase() === uname)
      );
    };

    const targets = [fq.current, ...fq.waiting].filter(matchesUser);
    if (targets.length > 0) {
      let changed = false;
      for (const t of targets) {
        if (!t.note) {
          t.note = text;
          changed = true;
        } else if (t.note !== text && !t.note.includes(text)) {
          const combined = `${t.note} • ${text}`;
          t.note = combined.length <= 180 ? combined : text;
          changed = true;
        }
      }
      if (changed) {
        // Sync question to usedUsers record too
        const usedRec = fq.usedUsers.find(
          (u) =>
            (uid && String(u.userId || '').toLowerCase() === uid) ||
            (uname && String(u.uniqueId || '').toLowerCase() === uname)
        );
        if (usedRec && targets[0]) usedRec.question = targets[0].note;
        this._emit();
      }
    }

    return { matched: false };
  }

  nextFreeQueue() {
    const fq = this.state.freeQueue;
    fq.current = null;
    if (fq.waiting.length > 0) {
      const next = fq.waiting.shift();
      next.status = 'active';
      next.startedAt = new Date().toISOString();
      fq.current = next;
    }
    this._emit();
    return this.getState();
  }

  finishFreeCurrentOnly() {
    this.state.freeQueue.current = null;
    this._emit();
    return this.getState();
  }

  removeFreeWaiting(id) {
    const fq = this.state.freeQueue;
    const before = fq.waiting.length;
    fq.waiting = fq.waiting.filter((item) => item.id !== id);
    if (fq.waiting.length !== before) {
      this._emit();
    }
    return this.getState();
  }

  clearFreeWaiting() {
    this.state.freeQueue.waiting = [];
    this._emit();
    return this.getState();
  }

  resetFreeQueueUsed() {
    this.state.freeQueue.usedUsers = [];
    this._emit();
    return this.getState();
  }

  updateFreeNote(id, note) {
    const fq = this.state.freeQueue;
    const target = [fq.current, ...fq.waiting].find((x) => x && x.id === id);
    if (!target) return null;
    target.note = String(note || '').trim();
    this._emit();
    return target;
  }

  updateFreeQueueSettings(partial) {
    const fq = this.state.freeQueue;
    if (partial.enabled !== undefined) fq.enabled = Boolean(partial.enabled);
    if (partial.keyword !== undefined) fq.keyword = String(partial.keyword).trim() || '!คิว';
    if (partial.autoStartFirst !== undefined) fq.autoStartFirst = Boolean(partial.autoStartFirst);
    this._emit();
    return this.getState();
  }
}

module.exports = QueueManager;
