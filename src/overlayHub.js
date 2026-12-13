const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = path.join(__dirname, '..', 'data');
const OVERLAYS_FILE = path.join(DATA_DIR, 'overlays-state.json');

const SAMPLE_AVATARS = [
  'https://api.dicebear.com/9.x/adventurer/svg?seed=Luna',
  'https://api.dicebear.com/9.x/adventurer/svg?seed=Milo',
  'https://api.dicebear.com/9.x/adventurer/svg?seed=Nori',
  'https://api.dicebear.com/9.x/adventurer/svg?seed=Kira',
  'https://api.dicebear.com/9.x/adventurer/svg?seed=Zane',
];

const DEFAULT_GOALS = {
  likes: {
    title: 'เป้าหมายหัวใจ (Like Goal)',
    current: 0,
    target: 5000,
    autoStep: 5000,
    progressColor: '#fe2c55',
    remainingColor: '#1f2937',
    fontColor: '#ffffff',
    parallelogram: false,
  },
  shares: {
    title: 'เป้าหมายแชร์ไลฟ์ (Share Goal)',
    current: 0,
    target: 50,
    autoStep: 50,
    progressColor: '#25f4ee',
    remainingColor: '#1f2937',
    fontColor: '#ffffff',
    parallelogram: false,
  },
  follows: {
    title: 'เป้าหมายผู้ติดตามใหม่ (Follow Goal)',
    current: 0,
    target: 30,
    autoStep: 30,
    progressColor: '#10b981',
    remainingColor: '#1f2937',
    fontColor: '#ffffff',
    parallelogram: false,
  },
  coins: {
    title: 'เป้าหมายเหรียญของขวัญ (Coin Goal)',
    current: 0,
    target: 1000,
    autoStep: 1000,
    progressColor: '#f59e0b',
    remainingColor: '#1f2937',
    fontColor: '#ffffff',
    parallelogram: false,
  },
};

const DEFAULT_COUNTERS = [
  { id: 'cnt-1', title: 'Rose Counter', giftName: 'Rose', count: 0, goal: 50, iconUrl: '' },
  { id: 'cnt-2', title: 'All Gifts', giftName: '', count: 0, goal: 100, iconUrl: '' },
];

const DEFAULT_SOCIALS = [
  { id: 'soc-1', platform: 'tiktok', username: '@mychannel', label: 'Follow on TikTok' },
  { id: 'soc-2', platform: 'instagram', username: '@mychannel.ig', label: 'Instagram' },
  { id: 'soc-3', platform: 'line', username: '@myline', label: 'จองคิวแอด LINE' },
];

const DEFAULT_WHEEL = {
  enabled: true,
  title: 'วงล้อเสี่ยงโชค (Wheel of Fortune)',
  triggerMode: 'manual_or_gift', // 'manual' | 'manual_or_gift' | 'command'
  triggerGift: '', // empty = any gift >= minCoins
  minCoins: 10,
  command: '!spin',
  spinDurationSec: 5,
  segments: [
    { id: 'seg-1', text: 'เปิดไพ่ฟรี 1 ใบ ✨', color: '#fe2c55' },
    { id: 'seg-2', text: 'คำอวยพรพิเศษ 🌟', color: '#25f4ee' },
    { id: 'seg-3', text: 'ถามเพิ่มได้ 1 ข้อ 🔮', color: '#f59e0b' },
    { id: 'seg-4', text: 'ขอบคุณที่ซัพพอร์ต ❤️', color: '#8b5cf6' },
    { id: 'seg-5', text: 'ลัดคิว VIP 🚀', color: '#10b981' },
    { id: 'seg-6', text: 'หมุนใหม่อีกครั้ง 🎲', color: '#ec4899' },
  ],
};

const DEFAULT_TIMER = {
  title: 'เวลาไลฟ์ (Stream Timer)',
  running: false,
  initialSec: 3600,
  remainingSec: 3600,
  endAt: null,
  addSecondsPerCoin: 2,
};

const DEFAULT_COIN_MATCH = {
  active: false,
  title: 'ประมูลของขวัญ (Coin Match)',
  countdownSec: 120,
  endAt: null,
  snipeMode: true,
  minimumBid: 1,
  maxParticipants: 8,
  showParticipantCount: true,
  showTitle: true,
  showWinners: true,
  participants: {},
  lastWinner: null,
};

const DEFAULT_PENALTY = {
  enabled: true,
  triggerGift: '', // '' = any gift
  minCoins: 1,
  saveChance: 35, // %
  shotsMode: 'combo', // 'single' | 'combo'
  maxComboShots: 5,
  keeperFromChat: true,
  celebration: true,
  sfx: true,
  theme: 'glass', // 'dark' | 'glass' | 'light'
  accentColor: '#10b981',
  leaderboard: {},
};

const DEFAULT_ACTION_RULES = [
  {
    id: 'act-1',
    name: 'ต้อนรับผู้ติดตามใหม่',
    enabled: true,
    screen: 1,
    triggerType: 'follow', // 'gift' | 'follow' | 'share' | 'like' | 'subscribe' | 'command'
    giftName: '',
    minCoins: 1,
    minLikes: 50,
    command: '!hello',
    textTemplate: '🎉 ยินดีต้อนรับ {user} ขอบคุณที่กดติดตาม!',
    imageUrl: '',
    soundType: 'chime', // 'none' | 'chime' | 'fanfare' | 'pop' | 'laser'
    ttsEnabled: false,
    durationSec: 4,
    animation: 'pop',
  },
  {
    id: 'act-2',
    name: 'ของขวัญใหญ่ (Big Gift Alert)',
    enabled: true,
    screen: 1,
    triggerType: 'gift',
    giftName: '',
    minCoins: 30,
    minLikes: 1,
    command: '',
    textTemplate: '💎 {user} ส่ง {gift} x{count} ({coins} เหรียญ)!',
    imageUrl: '',
    soundType: 'fanfare',
    ttsEnabled: false,
    durationSec: 5,
    animation: 'bounce',
  },
];

function extractUnicodeEmojis(str) {
  if (!str) return [];
  try {
    const matches = String(str).match(/\p{Extended_Pictographic}/gu);
    return matches ? matches.slice(0, 12) : [];
  } catch (_) {
    return [];
  }
}

class OverlayHub {
  constructor(optionsOrBroadcast = {}) {
    const opts = typeof optionsOrBroadcast === 'function' ? { onBroadcast: optionsOrBroadcast } : (optionsOrBroadcast || {});
    this.emit = typeof opts.onBroadcast === 'function' ? opts.onBroadcast : () => {};
    this.storageDir = opts.storageDir || DATA_DIR;
    this.overlaysFile = path.join(this.storageDir, 'overlays-state.json');
    this.initialState = opts.initialState || null;
    this.onPersist = typeof opts.onPersist === 'function' ? opts.onPersist : null;
    this.state = {
      baseFollowers: 0,
      liveFollowerCount: null,
      viewerCount: 0,
      stats: {
        totalGifts: 0,
        totalCoins: 0,
        totalLikes: 0,
        totalShares: 0,
        totalFollows: 0,
      },
      lastEvents: {
        lastFollower: null,
        lastGifter: null,
        lastLiker: null,
        lastSharer: null,
        lastSubscriber: null,
      },
      topGifters: {},
      topLikers: {},
      topGift: null,
      topStreak: null,
      giftFeed: [],
      chatFeed: [],
      recentChatters: [],
      goals: JSON.parse(JSON.stringify(DEFAULT_GOALS)),
      giftCounters: JSON.parse(JSON.stringify(DEFAULT_COUNTERS)),
      counterPollReset: false,
      socialRotator: {
        displaySec: 6,
        pauseSec: 3,
        items: JSON.parse(JSON.stringify(DEFAULT_SOCIALS)),
      },
      wheel: JSON.parse(JSON.stringify(DEFAULT_WHEEL)),
      timer: JSON.parse(JSON.stringify(DEFAULT_TIMER)),
      coinMatch: JSON.parse(JSON.stringify(DEFAULT_COIN_MATCH)),
      penaltyBattle: JSON.parse(JSON.stringify(DEFAULT_PENALTY)),
      actionRules: JSON.parse(JSON.stringify(DEFAULT_ACTION_RULES)),
      widgetConfigs: {},
    };

    this._load();
    this._tickInterval = setInterval(() => this._tick(), 1000);
  }

  _load() {
    try {
      let parsed = null;
      if (this.initialState && typeof this.initialState === 'object' && Object.keys(this.initialState).length > 0) {
        parsed = this.initialState;
      } else if (fs.existsSync(this.overlaysFile)) {
        parsed = JSON.parse(fs.readFileSync(this.overlaysFile, 'utf8'));
      }
      if (!parsed) return;
      if (typeof parsed.baseFollowers === 'number') this.state.baseFollowers = parsed.baseFollowers;
      if (parsed.goals) {
        for (const k of Object.keys(DEFAULT_GOALS)) {
          if (parsed.goals[k]) {
            this.state.goals[k] = { ...DEFAULT_GOALS[k], ...parsed.goals[k] };
          }
        }
      }
      if (Array.isArray(parsed.giftCounters)) this.state.giftCounters = parsed.giftCounters;
      if (parsed.counterPollReset !== undefined) this.state.counterPollReset = Boolean(parsed.counterPollReset);
      if (parsed.socialRotator) {
        this.state.socialRotator = {
          ...this.state.socialRotator,
          ...parsed.socialRotator,
          items: Array.isArray(parsed.socialRotator.items) ? parsed.socialRotator.items : DEFAULT_SOCIALS,
        };
      }
      if (parsed.wheel) {
        this.state.wheel = {
          ...DEFAULT_WHEEL,
          ...parsed.wheel,
          segments: Array.isArray(parsed.wheel.segments) && parsed.wheel.segments.length > 0
            ? parsed.wheel.segments
            : DEFAULT_WHEEL.segments,
        };
      }
      if (parsed.timer) {
        this.state.timer = {
          ...DEFAULT_TIMER,
          ...parsed.timer,
          running: false,
          endAt: null,
        };
      }
      if (parsed.coinMatch) {
        this.state.coinMatch = {
          ...DEFAULT_COIN_MATCH,
          ...parsed.coinMatch,
          active: false,
          endAt: null,
          participants: {},
        };
      }
      if (parsed.penaltyBattle) {
        this.state.penaltyBattle = {
          ...DEFAULT_PENALTY,
          ...parsed.penaltyBattle,
          leaderboard: parsed.penaltyBattle.leaderboard || {},
        };
      }
      if (Array.isArray(parsed.actionRules)) this.state.actionRules = parsed.actionRules;
      if (parsed.widgetConfigs && typeof parsed.widgetConfigs === 'object') {
        this.state.widgetConfigs = parsed.widgetConfigs;
      }
    } catch (err) {
      console.error('[OverlayHub] Failed to load state:', err.message);
    }
  }

  _save() {
    try {
      if (!fs.existsSync(this.storageDir)) fs.mkdirSync(this.storageDir, { recursive: true });
      const persist = {
        baseFollowers: this.state.baseFollowers,
        goals: this.state.goals,
        giftCounters: this.state.giftCounters,
        counterPollReset: this.state.counterPollReset,
        socialRotator: this.state.socialRotator,
        wheel: this.state.wheel,
        timer: {
          title: this.state.timer.title,
          initialSec: this.state.timer.initialSec,
          remainingSec: this.getTimerRemainingSec(),
          addSecondsPerCoin: this.state.timer.addSecondsPerCoin,
        },
        coinMatch: {
          title: this.state.coinMatch.title,
          countdownSec: this.state.coinMatch.countdownSec,
          snipeMode: this.state.coinMatch.snipeMode,
          minimumBid: this.state.coinMatch.minimumBid,
          maxParticipants: this.state.coinMatch.maxParticipants,
          showParticipantCount: this.state.coinMatch.showParticipantCount,
          showTitle: this.state.coinMatch.showTitle,
          showWinners: this.state.coinMatch.showWinners,
        },
        penaltyBattle: this.state.penaltyBattle,
        actionRules: this.state.actionRules,
        widgetConfigs: this.state.widgetConfigs,
      };
      fs.writeFileSync(this.overlaysFile, JSON.stringify(persist, null, 2), 'utf8');
      if (this.onPersist) this.onPersist(persist);
    } catch (err) {
      console.error('[OverlayHub] Failed to save state:', err.message);
    }
  }

  _broadcastState() {
    this.emit('overlays:state', this.getPublicState());
  }

  _tick() {
    const now = Date.now();
    let changed = false;

    if (this.state.timer.running && this.state.timer.endAt) {
      const rem = Math.max(0, Math.ceil((this.state.timer.endAt - now) / 1000));
      this.state.timer.remainingSec = rem;
      if (rem <= 0) {
        this.state.timer.running = false;
        this.state.timer.endAt = null;
        changed = true;
      }
    }

    if (this.state.coinMatch.active && this.state.coinMatch.endAt && now >= this.state.coinMatch.endAt) {
      this._finishCoinMatch();
      changed = true;
    }

    if (changed) this._broadcastState();
  }

  getTimerRemainingSec() {
    if (this.state.timer.running && this.state.timer.endAt) {
      return Math.max(0, Math.ceil((this.state.timer.endAt - Date.now()) / 1000));
    }
    return Math.max(0, Number(this.state.timer.remainingSec) || 0);
  }

  getPublicState() {
    const topGifters = Object.values(this.state.topGifters)
      .sort((a, b) => (b.coins || 0) - (a.coins || 0))
      .slice(0, 25);

    const topLikers = Object.values(this.state.topLikers)
      .sort((a, b) => (b.likes || 0) - (a.likes || 0))
      .slice(0, 25);

    const coinMatchParticipants = Object.values(this.state.coinMatch.participants)
      .sort((a, b) => (b.coins || 0) - (a.coins || 0))
      .slice(0, this.state.coinMatch.maxParticipants || 10);

    const penaltyLeaderboard = Object.values(this.state.penaltyBattle.leaderboard)
      .sort((a, b) => (b.goals || 0) - (a.goals || 0))
      .slice(0, 15);

    const followerCount =
      this.state.liveFollowerCount !== null
        ? this.state.liveFollowerCount
        : (Number(this.state.baseFollowers) || 0) + (this.state.stats.totalFollows || 0);

    return {
      viewerCount: this.state.viewerCount,
      followerCount,
      baseFollowers: this.state.baseFollowers,
      stats: this.state.stats,
      lastEvents: this.state.lastEvents,
      topGifters,
      topLikers,
      topGift: this.state.topGift,
      topStreak: this.state.topStreak,
      giftFeed: this.state.giftFeed,
      chatFeed: this.state.chatFeed,
      goals: this.state.goals,
      giftCounters: this.state.giftCounters,
      counterPollReset: this.state.counterPollReset,
      socialRotator: this.state.socialRotator,
      wheel: this.state.wheel,
      timer: {
        ...this.state.timer,
        remainingSec: this.getTimerRemainingSec(),
      },
      coinMatch: {
        ...this.state.coinMatch,
        participants: coinMatchParticipants,
      },
      penaltyBattle: {
        ...this.state.penaltyBattle,
        leaderboard: penaltyLeaderboard,
      },
      actionRules: this.state.actionRules,
      widgetConfigs: this.state.widgetConfigs,
    };
  }

  _incrementGoal(key, delta) {
    const g = this.state.goals[key];
    if (!g || delta <= 0) return;
    g.current = (Number(g.current) || 0) + delta;
    if (g.autoStep > 0 && g.current >= g.target) {
      while (g.current >= g.target) {
        g.target += Number(g.autoStep) || 100;
      }
      this.emit('overlays:event', { type: 'goal_reached', goalKey: key, goal: g });
    }
  }

  _checkActions(triggerType, ctx) {
    for (const rule of this.state.actionRules) {
      if (!rule.enabled || rule.triggerType !== triggerType) continue;
      if (triggerType === 'gift') {
        if ((ctx.totalCoins || 0) < (Number(rule.minCoins) || 0)) continue;
        if (rule.giftName && String(ctx.giftName || '').toLowerCase() !== rule.giftName.toLowerCase()) {
          continue;
        }
      } else if (triggerType === 'like') {
        if ((ctx.likeCount || 0) < (Number(rule.minLikes) || 1)) continue;
      } else if (triggerType === 'command') {
        const cmd = String(rule.command || '').trim().toLowerCase();
        if (!cmd || !String(ctx.comment || '').toLowerCase().startsWith(cmd)) continue;
      }

      const text = String(rule.textTemplate || '{user}')
        .replace(/\{user\}/g, ctx.nickname || ctx.uniqueId || 'Viewer')
        .replace(/\{gift\}/g, ctx.giftName || 'Gift')
        .replace(/\{count\}/g, String(ctx.repeatCount || 1))
        .replace(/\{coins\}/g, String(ctx.totalCoins || 0));

      this.emit('overlays:action', {
        id: crypto.randomUUID(),
        ruleId: rule.id,
        screen: Number(rule.screen) || 1,
        text,
        imageUrl: rule.imageUrl || ctx.giftPictureUrl || ctx.profilePictureUrl || '',
        avatarUrl: ctx.profilePictureUrl || '',
        soundType: rule.soundType || 'chime',
        ttsEnabled: Boolean(rule.ttsEnabled),
        durationSec: Math.max(1, Number(rule.durationSec) || 4),
        animation: rule.animation || 'pop',
      });
    }
  }

  // ==========================================
  // Live Event Ingestion
  // ==========================================

  handleStatus(status) {
    let changed = false;
    if (typeof status.viewerCount === 'number' && status.viewerCount !== this.state.viewerCount) {
      this.state.viewerCount = status.viewerCount;
      changed = true;
    }
    if (typeof status.followerCount === 'number' && status.followerCount !== this.state.liveFollowerCount) {
      this.state.liveFollowerCount = status.followerCount;
      changed = true;
    }
    if (changed) this._broadcastState();
  }

  handleMember(member) {
    if (!member?.uniqueId) return;
    this._rememberChatter(member);
  }

  _rememberChatter(u) {
    const key = String(u.uniqueId || u.userId || '').toLowerCase();
    if (!key) return;
    this.state.recentChatters = [
      {
        userId: u.userId || u.uniqueId,
        uniqueId: u.uniqueId,
        nickname: u.nickname || u.uniqueId,
        profilePictureUrl: u.profilePictureUrl || '',
      },
      ...this.state.recentChatters.filter((c) => c.uniqueId.toLowerCase() !== key),
    ].slice(0, 30);
  }

  handleGiftStreak(gift) {
    const repeat = Number(gift.repeatCount) || 1;
    if (!this.state.topStreak || repeat > (this.state.topStreak.repeatCount || 0)) {
      this.state.topStreak = {
        uniqueId: gift.uniqueId,
        nickname: gift.nickname || gift.uniqueId,
        profilePictureUrl: gift.profilePictureUrl || '',
        giftName: gift.giftName,
        giftPictureUrl: gift.giftPictureUrl || '',
        repeatCount: repeat,
        totalCoins: (Number(gift.diamondCount) || 0) * repeat,
        at: new Date().toISOString(),
      };
      this._broadcastState();
    }
  }

  handleGift(gift) {
    const repeat = Math.max(1, Number(gift.repeatCount) || 1);
    const unitCoins = Math.max(0, Number(gift.diamondCount) || 0);
    const totalCoins = unitCoins * repeat;
    const entry = {
      id: crypto.randomUUID(),
      userId: gift.userId || gift.uniqueId,
      uniqueId: gift.uniqueId || 'viewer',
      nickname: gift.nickname || gift.uniqueId || 'viewer',
      profilePictureUrl: gift.profilePictureUrl || '',
      giftName: gift.giftName || 'Gift',
      giftPictureUrl: gift.giftPictureUrl || '',
      repeatCount: repeat,
      diamondCount: unitCoins,
      totalCoins,
      at: new Date().toISOString(),
    };

    this.state.stats.totalGifts += repeat;
    this.state.stats.totalCoins += totalCoins;
    this.state.lastEvents.lastGifter = entry;

    this.state.giftFeed.unshift(entry);
    if (this.state.giftFeed.length > 30) this.state.giftFeed = this.state.giftFeed.slice(0, 30);

    // Top Gifters
    const key = String(entry.uniqueId).toLowerCase();
    const cur = this.state.topGifters[key] || {
      userId: entry.userId,
      uniqueId: entry.uniqueId,
      nickname: entry.nickname,
      profilePictureUrl: entry.profilePictureUrl,
      coins: 0,
      gifts: 0,
    };
    cur.nickname = entry.nickname;
    if (entry.profilePictureUrl) cur.profilePictureUrl = entry.profilePictureUrl;
    cur.coins += totalCoins;
    cur.gifts += repeat;
    this.state.topGifters[key] = cur;

    // Top Single Gift & Top Streak
    if (!this.state.topGift || totalCoins >= (this.state.topGift.totalCoins || 0)) {
      this.state.topGift = entry;
    }
    if (!this.state.topStreak || repeat >= (this.state.topStreak.repeatCount || 0)) {
      this.state.topStreak = entry;
    }

    // Gift Counters
    let hitPollGoal = false;
    for (const c of this.state.giftCounters) {
      const targetGift = String(c.giftName || '').trim().toLowerCase();
      if (!targetGift || targetGift === String(entry.giftName).trim().toLowerCase()) {
        c.count = (Number(c.count) || 0) + repeat;
        if (!c.iconUrl && entry.giftPictureUrl) c.iconUrl = entry.giftPictureUrl;
        if (c.goal > 0 && c.count >= c.goal && this.state.counterPollReset) {
          hitPollGoal = true;
        }
      }
    }
    if (hitPollGoal) {
      for (const c of this.state.giftCounters) c.count = 0;
    }

    // Coin Goal
    this._incrementGoal('coins', Math.max(1, totalCoins));

    // Timer Subathon extension
    if (this.state.timer.running && this.state.timer.addSecondsPerCoin > 0 && totalCoins > 0) {
      const addMs = totalCoins * Number(this.state.timer.addSecondsPerCoin) * 1000;
      this.state.timer.endAt = (this.state.timer.endAt || Date.now()) + addMs;
      this.state.timer.remainingSec = this.getTimerRemainingSec();
    }

    // Coin Match Auction
    if (this.state.coinMatch.active && totalCoins >= (Number(this.state.coinMatch.minimumBid) || 1)) {
      const p = this.state.coinMatch.participants[key] || {
        uniqueId: entry.uniqueId,
        nickname: entry.nickname,
        profilePictureUrl: entry.profilePictureUrl,
        coins: 0,
      };
      p.coins += totalCoins;
      if (entry.profilePictureUrl) p.profilePictureUrl = entry.profilePictureUrl;
      this.state.coinMatch.participants[key] = p;

      if (this.state.coinMatch.snipeMode && this.state.coinMatch.endAt) {
        const leftMs = this.state.coinMatch.endAt - Date.now();
        if (leftMs > 0 && leftMs < 10000) {
          this.state.coinMatch.endAt = Date.now() + 10000;
        }
      }
    }

    // Wheel of Fortune auto-spin on gift
    if (
      this.state.wheel.enabled &&
      this.state.wheel.triggerMode === 'manual_or_gift' &&
      totalCoins >= (Number(this.state.wheel.minCoins) || 1)
    ) {
      const reqGift = String(this.state.wheel.triggerGift || '').trim().toLowerCase();
      if (!reqGift || reqGift === entry.giftName.toLowerCase()) {
        this.spinWheel(entry.nickname);
      }
    }

    // Penalty Battle shot on gift
    if (this.state.penaltyBattle.enabled && totalCoins >= (Number(this.state.penaltyBattle.minCoins) || 1)) {
      const reqGift = String(this.state.penaltyBattle.triggerGift || '').trim().toLowerCase();
      if (!reqGift || reqGift === entry.giftName.toLowerCase()) {
        const shots = this.state.penaltyBattle.shotsMode === 'combo'
          ? Math.min(repeat, Number(this.state.penaltyBattle.maxComboShots) || 5)
          : 1;
        this._triggerPenaltyShots(entry, shots);
      }
    }

    // Custom Actions
    this._checkActions('gift', entry);

    // Emit live event for Firework, Cannon, CoinJar, StreamBuddies
    this.emit('overlays:event', { type: 'gift', data: entry });
    this._save();
    this._broadcastState();
  }

  handleChat(chat) {
    this._rememberChatter(chat);
    const msg = {
      id: crypto.randomUUID(),
      userId: chat.userId || chat.uniqueId,
      uniqueId: chat.uniqueId || 'viewer',
      nickname: chat.nickname || chat.uniqueId || 'viewer',
      profilePictureUrl: chat.profilePictureUrl || '',
      isModerator: Boolean(chat.isModerator),
      isSubscriber: Boolean(chat.isSubscriber),
      comment: String(chat.comment || ''),
      emoteUrls: Array.isArray(chat.emoteUrls) ? chat.emoteUrls : [],
      at: new Date().toISOString(),
    };

    this.state.chatFeed.push(msg);
    if (this.state.chatFeed.length > 50) {
      this.state.chatFeed = this.state.chatFeed.slice(-50);
    }

    const emojis = extractUnicodeEmojis(msg.comment);
    if (emojis.length > 0 || msg.emoteUrls.length > 0) {
      this.emit('overlays:event', {
        type: 'emojify',
        data: {
          emojis,
          emoteUrls: msg.emoteUrls,
          uniqueId: msg.uniqueId,
          nickname: msg.nickname,
        },
      });
    }

    if (
      this.state.wheel.enabled &&
      this.state.wheel.triggerMode === 'command' &&
      this.state.wheel.command &&
      msg.comment.toLowerCase().startsWith(this.state.wheel.command.toLowerCase())
    ) {
      this.spinWheel(msg.nickname);
    }

    this._checkActions('command', msg);
    this.emit('overlays:event', { type: 'chat', data: msg });
    this._broadcastState();
  }

  handleLike(like) {
    const count = Math.max(1, Number(like.likeCount) || 1);
    const entry = {
      userId: like.userId || like.uniqueId,
      uniqueId: like.uniqueId || 'viewer',
      nickname: like.nickname || like.uniqueId || 'viewer',
      profilePictureUrl: like.profilePictureUrl || '',
      likeCount: count,
      at: new Date().toISOString(),
    };

    this.state.stats.totalLikes += count;
    this.state.lastEvents.lastLiker = entry;

    const key = String(entry.uniqueId).toLowerCase();
    const cur = this.state.topLikers[key] || {
      userId: entry.userId,
      uniqueId: entry.uniqueId,
      nickname: entry.nickname,
      profilePictureUrl: entry.profilePictureUrl,
      likes: 0,
    };
    cur.nickname = entry.nickname;
    if (entry.profilePictureUrl) cur.profilePictureUrl = entry.profilePictureUrl;
    cur.likes += count;
    this.state.topLikers[key] = cur;

    this._incrementGoal('likes', count);
    this._checkActions('like', entry);

    this.emit('overlays:event', { type: 'like', data: entry });
    this._broadcastState();
  }

  handleFollow(follow) {
    const entry = {
      userId: follow.userId || follow.uniqueId,
      uniqueId: follow.uniqueId || 'viewer',
      nickname: follow.nickname || follow.uniqueId || 'viewer',
      profilePictureUrl: follow.profilePictureUrl || '',
      at: new Date().toISOString(),
    };
    this.state.stats.totalFollows += 1;
    this.state.lastEvents.lastFollower = entry;
    this._incrementGoal('follows', 1);
    this._checkActions('follow', entry);
    this.emit('overlays:event', { type: 'follow', data: entry });
    this._broadcastState();
  }

  handleShare(share) {
    const entry = {
      userId: share.userId || share.uniqueId,
      uniqueId: share.uniqueId || 'viewer',
      nickname: share.nickname || share.uniqueId || 'viewer',
      profilePictureUrl: share.profilePictureUrl || '',
      at: new Date().toISOString(),
    };
    this.state.stats.totalShares += 1;
    this.state.lastEvents.lastSharer = entry;
    this._incrementGoal('shares', 1);
    this._checkActions('share', entry);
    this.emit('overlays:event', { type: 'share', data: entry });
    this._broadcastState();
  }

  handleSubscribe(sub) {
    const entry = {
      userId: sub.userId || sub.uniqueId,
      uniqueId: sub.uniqueId || 'viewer',
      nickname: sub.nickname || sub.uniqueId || 'viewer',
      profilePictureUrl: sub.profilePictureUrl || '',
      at: new Date().toISOString(),
    };
    this.state.lastEvents.lastSubscriber = entry;
    this._checkActions('subscribe', entry);
    this.emit('overlays:event', { type: 'subscribe', data: entry });
    this._broadcastState();
  }

  // ==========================================
  // Interactive Mini-Games & Controls
  // ==========================================

  spinWheel(triggeredBy = 'Admin') {
    const segs = this.state.wheel.segments || [];
    if (segs.length === 0) return null;
    const winnerIndex = Math.floor(Math.random() * segs.length);
    const winner = segs[winnerIndex];
    const payload = {
      id: crypto.randomUUID(),
      winnerIndex,
      winner,
      triggeredBy,
      spinDurationSec: Math.max(2, Number(this.state.wheel.spinDurationSec) || 5),
      extraRotations: 5 + Math.floor(Math.random() * 3),
    };
    this.emit('overlays:event', { type: 'wheel_spin', data: payload });
    return payload;
  }

  _triggerPenaltyShots(shooter, count) {
    const pb = this.state.penaltyBattle;
    const candidates = this.state.recentChatters.filter(
      (c) => c.uniqueId.toLowerCase() !== shooter.uniqueId.toLowerCase()
    );
    const keeper =
      pb.keeperFromChat && candidates.length > 0
        ? candidates[Math.floor(Math.random() * candidates.length)]
        : { uniqueId: 'goalkeeper_bot', nickname: 'GK Marmot 🧤', profilePictureUrl: '' };

    const results = [];
    let goalsScored = 0;
    const directions = ['left', 'center', 'right'];
    for (let i = 0; i < count; i += 1) {
      const saved = Math.random() * 100 < (Number(pb.saveChance) || 35);
      const ballDir = directions[Math.floor(Math.random() * directions.length)];
      const keeperDir = saved
        ? ballDir
        : directions.filter((d) => d !== ballDir)[Math.floor(Math.random() * 2)];
      if (!saved) goalsScored += 1;
      results.push({ isGoal: !saved, ballDir, keeperDir });
    }

    if (goalsScored > 0) {
      const key = shooter.uniqueId.toLowerCase();
      const rec = pb.leaderboard[key] || {
        uniqueId: shooter.uniqueId,
        nickname: shooter.nickname,
        profilePictureUrl: shooter.profilePictureUrl,
        goals: 0,
      };
      rec.nickname = shooter.nickname;
      rec.goals += goalsScored;
      pb.leaderboard[key] = rec;
    }

    this.emit('overlays:event', {
      type: 'penalty_shot',
      data: {
        id: crypto.randomUUID(),
        shooter: {
          uniqueId: shooter.uniqueId,
          nickname: shooter.nickname,
          profilePictureUrl: shooter.profilePictureUrl,
          giftName: shooter.giftName,
          giftPictureUrl: shooter.giftPictureUrl,
        },
        keeper,
        results,
        celebration: pb.celebration,
        sfx: pb.sfx,
      },
    });
  }

  _finishCoinMatch() {
    const cm = this.state.coinMatch;
    cm.active = false;
    cm.endAt = null;
    const sorted = Object.values(cm.participants).sort((a, b) => (b.coins || 0) - (a.coins || 0));
    cm.lastWinner = sorted[0] || null;
    this.emit('overlays:event', { type: 'coinmatch_ended', winner: cm.lastWinner });
  }

  // ==========================================
  // Configuration & Management Mutations
  // ==========================================

  updateWidgetConfig(widgetId, partial) {
    const cur = this.state.widgetConfigs[widgetId] || {};
    this.state.widgetConfigs[widgetId] = { ...cur, ...partial };
    this._save();
    this._broadcastState();
    return this.state.widgetConfigs[widgetId];
  }

  updateGoal(type, partial) {
    if (!this.state.goals[type]) return null;
    this.state.goals[type] = { ...this.state.goals[type], ...partial };
    if (partial.target !== undefined) this.state.goals[type].target = Math.max(1, Number(partial.target) || 1);
    if (partial.current !== undefined) this.state.goals[type].current = Math.max(0, Number(partial.current) || 0);
    if (partial.autoStep !== undefined) this.state.goals[type].autoStep = Math.max(0, Number(partial.autoStep) || 0);
    this._save();
    this._broadcastState();
    return this.state.goals[type];
  }

  resetGoal(type) {
    if (!this.state.goals[type]) return null;
    this.state.goals[type].current = 0;
    this._save();
    this._broadcastState();
    return this.state.goals[type];
  }

  updateCounters({ counters, counterPollReset }) {
    if (Array.isArray(counters)) {
      this.state.giftCounters = counters.slice(0, 3).map((c, idx) => ({
        id: c.id || `cnt-${idx + 1}`,
        title: String(c.title || 'Gift Counter').trim(),
        giftName: String(c.giftName || '').trim(),
        count: Math.max(0, Number(c.count) || 0),
        goal: Math.max(0, Number(c.goal) || 0),
        iconUrl: c.iconUrl || '',
      }));
    }
    if (counterPollReset !== undefined) {
      this.state.counterPollReset = Boolean(counterPollReset);
    }
    this._save();
    this._broadcastState();
    return this.getPublicState();
  }

  resetCounters() {
    for (const c of this.state.giftCounters) c.count = 0;
    this._save();
    this._broadcastState();
    return this.getPublicState();
  }

  controlTimer({ action, seconds, title, initialSec, addSecondsPerCoin }) {
    const t = this.state.timer;
    if (title !== undefined) t.title = String(title);
    if (initialSec !== undefined) t.initialSec = Math.max(10, Number(initialSec) || 60);
    if (addSecondsPerCoin !== undefined) t.addSecondsPerCoin = Math.max(0, Number(addSecondsPerCoin) || 0);

    if (action === 'start') {
      const rem = this.getTimerRemainingSec() || t.initialSec;
      t.running = true;
      t.remainingSec = rem;
      t.endAt = Date.now() + rem * 1000;
    } else if (action === 'pause') {
      t.remainingSec = this.getTimerRemainingSec();
      t.running = false;
      t.endAt = null;
    } else if (action === 'reset') {
      t.running = false;
      t.endAt = null;
      t.remainingSec = t.initialSec;
    } else if (action === 'add') {
      const delta = Number(seconds) || 60;
      if (t.running && t.endAt) {
        t.endAt += delta * 1000;
        t.remainingSec = this.getTimerRemainingSec();
      } else {
        t.remainingSec = Math.max(0, (Number(t.remainingSec) || 0) + delta);
      }
    }
    this._save();
    this._broadcastState();
    return this.getPublicState();
  }

  controlCoinMatch({ action, ...cfg }) {
    const cm = this.state.coinMatch;
    if (cfg.title !== undefined) cm.title = String(cfg.title);
    if (cfg.countdownSec !== undefined) cm.countdownSec = Math.max(15, Number(cfg.countdownSec) || 120);
    if (cfg.snipeMode !== undefined) cm.snipeMode = Boolean(cfg.snipeMode);
    if (cfg.minimumBid !== undefined) cm.minimumBid = Math.max(1, Number(cfg.minimumBid) || 1);
    if (cfg.maxParticipants !== undefined) cm.maxParticipants = Math.max(2, Number(cfg.maxParticipants) || 8);
    if (cfg.showParticipantCount !== undefined) cm.showParticipantCount = Boolean(cfg.showParticipantCount);
    if (cfg.showTitle !== undefined) cm.showTitle = Boolean(cfg.showTitle);
    if (cfg.showWinners !== undefined) cm.showWinners = Boolean(cfg.showWinners);

    if (action === 'start') {
      cm.participants = {};
      cm.lastWinner = null;
      cm.active = true;
      cm.endAt = Date.now() + cm.countdownSec * 1000;
    } else if (action === 'end') {
      this._finishCoinMatch();
    } else if (action === 'reset') {
      cm.active = false;
      cm.endAt = null;
      cm.participants = {};
      cm.lastWinner = null;
    }
    this._save();
    this._broadcastState();
    return this.getPublicState();
  }

  updateWheel(partial) {
    this.state.wheel = {
      ...this.state.wheel,
      ...partial,
      segments: Array.isArray(partial.segments) ? partial.segments : this.state.wheel.segments,
    };
    this._save();
    this._broadcastState();
    return this.state.wheel;
  }

  updatePenalty(partial) {
    this.state.penaltyBattle = {
      ...this.state.penaltyBattle,
      ...partial,
      leaderboard: this.state.penaltyBattle.leaderboard,
    };
    this._save();
    this._broadcastState();
    return this.getPublicState();
  }

  resetPenalty() {
    this.state.penaltyBattle.leaderboard = {};
    this._save();
    this._broadcastState();
    return this.getPublicState();
  }

  updateSocials(partial) {
    this.state.socialRotator = {
      ...this.state.socialRotator,
      ...partial,
      items: Array.isArray(partial.items) ? partial.items : this.state.socialRotator.items,
    };
    this._save();
    this._broadcastState();
    return this.state.socialRotator;
  }

  updateActions(rules) {
    if (Array.isArray(rules)) {
      this.state.actionRules = rules;
      this._save();
      this._broadcastState();
    }
    return this.state.actionRules;
  }

  setBaseFollowers(count) {
    this.state.baseFollowers = Math.max(0, Number(count) || 0);
    this._save();
    this._broadcastState();
  }

  resetStreamStats() {
    this.state.stats = { totalGifts: 0, totalCoins: 0, totalLikes: 0, totalShares: 0, totalFollows: 0 };
    this.state.topGifters = {};
    this.state.topLikers = {};
    this.state.topGift = null;
    this.state.topStreak = null;
    this.state.giftFeed = [];
    this.state.chatFeed = [];
    this.state.penaltyBattle.leaderboard = {};
    this._save();
    this._broadcastState();
    return this.getPublicState();
  }

  triggerTest(widgetId, findCatalogFn) {
    const names = ['nong_fern', 'bank_gamer', 'mint_th', 'boss_live', 'khao_pun', 'ploy_99'];
    const pick = names[Math.floor(Math.random() * names.length)];
    const avatar = SAMPLE_AVATARS[Math.floor(Math.random() * SAMPLE_AVATARS.length)];
    const gifts = [
      { name: 'Rose', coins: 1, repeat: 5 },
      { name: 'Finger Heart', coins: 5, repeat: 3 },
      { name: 'Doughnut', coins: 30, repeat: 2 },
      { name: 'Galaxy', coins: 1000, repeat: 1 },
    ];
    const gPick = gifts[Math.floor(Math.random() * gifts.length)];
    const cat = typeof findCatalogFn === 'function' ? findCatalogFn(gPick.name) : null;

    if (['topliker', 'likefountain', 'goal-likes'].includes(widgetId)) {
      this.handleLike({
        userId: pick,
        uniqueId: pick,
        nickname: pick,
        profilePictureUrl: avatar,
        likeCount: 25 + Math.floor(Math.random() * 80),
      });
      return;
    }

    if (['followercount', 'goal-follows'].includes(widgetId)) {
      this.handleFollow({ userId: pick, uniqueId: pick, nickname: pick, profilePictureUrl: avatar });
      return;
    }

    if (widgetId === 'goal-shares') {
      this.handleShare({ userId: pick, uniqueId: pick, nickname: pick, profilePictureUrl: avatar });
      return;
    }

    if (widgetId === 'lastx') {
      this.handleFollow({ userId: pick, uniqueId: pick, nickname: pick, profilePictureUrl: avatar });
      this.handleShare({ userId: pick + '_s', uniqueId: pick + '_s', nickname: pick, profilePictureUrl: avatar });
      this.handleLike({ userId: pick, uniqueId: pick, nickname: pick, profilePictureUrl: avatar, likeCount: 15 });
    }

    if (['chat', 'emojify'].includes(widgetId)) {
      this.handleChat({
        userId: pick,
        uniqueId: pick,
        nickname: pick,
        profilePictureUrl: avatar,
        comment: 'สวัสดีค่าา 🔥✨💖🎉 ขอให้ปังๆ นะคะ 🥳🚀',
      });
      return;
    }

    if (widgetId === 'wheel') {
      this.spinWheel(pick);
      return;
    }

    if (widgetId === 'penaltybattle') {
      this._triggerPenaltyShots(
        {
          uniqueId: pick,
          nickname: pick,
          profilePictureUrl: avatar,
          giftName: gPick.name,
          giftPictureUrl: cat?.imageUrl || '',
        },
        2
      );
      this._broadcastState();
      return;
    }

    if (widgetId === 'myactions') {
      this.emit('overlays:action', {
        id: crypto.randomUUID(),
        screen: 1,
        text: `🎉 ทดสอบ Alert: @${pick} ส่ง ${gPick.name} x${gPick.repeat}!`,
        imageUrl: cat?.imageUrl || avatar,
        avatarUrl: avatar,
        soundType: 'fanfare',
        ttsEnabled: false,
        durationSec: 4,
        animation: 'bounce',
      });
      return;
    }

    if (widgetId === 'coinmatch' && !this.state.coinMatch.active) {
      this.controlCoinMatch({ action: 'start' });
    }

    // Default: simulate gift (triggers Gift Feed, Top Gifter, Top Gift, Top Streak, CoinJar, Firework, Cannon, StreamBuddies, CoinMatch, Counters)
    this.handleGift({
      userId: pick,
      uniqueId: pick,
      nickname: pick,
      profilePictureUrl: avatar,
      giftName: gPick.name,
      giftPictureUrl: cat?.imageUrl || '',
      diamondCount: gPick.coins,
      repeatCount: gPick.repeat,
    });

    if (widgetId === 'streambuddies') {
      this.handleChat({
        userId: pick,
        uniqueId: pick,
        nickname: pick,
        profilePictureUrl: avatar,
        comment: 'สู้ๆ นะค้าบ! 💖✨',
      });
    }
  }
}

module.exports = OverlayHub;
