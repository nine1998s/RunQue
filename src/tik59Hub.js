const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = path.join(__dirname, '..', 'data');
const TIK59_FILE = path.join(DATA_DIR, 'tik59-state.json');

const DEFAULT_MASTER_LAYERS = [
  { id: 'layer-1', gameId: 'jar-gift-v1', enabled: true, x: 20, y: 20, width: 500, height: 500, scale: 0.85, opacity: 1, zIndex: 10 },
  { id: 'layer-2', gameId: 'challenge', enabled: false, x: 560, y: 20, width: 420, height: 220, scale: 1, opacity: 1, zIndex: 20 },
];

const DEFAULT_GAME_SETTINGS = {
  'jar-v1': { bladeScale: 1, likePower: 2, chatPower: 5, giftPowerMultiplier: 15 },
  'jar-gift-v0': {
    giftSizeLevel: 6,
    giftShape: 'image',
    jarSkin: 'jar-classic-v0',
    waterEnabled: true,
    waterColor: 'auto',
    mergeCoinLimit: 30,
    autoShakeEnabled: true,
    jarStickers: {},
    soundOutput: 'panel',
  },
  'jar-gift-v1': {
    giftSizeLevel: 6,
    giftShape: 'image',
    jarSkin: 'jar-classic',
    waterEnabled: true,
    waterColor: 'auto',
    mergeCoinLimit: 30,
    autoShakeEnabled: true,
    jarStickers: {},
    queueDistance: 45,
    diveChance: 25,
    soundOutput: 'panel',
  },
  'jar-gift-v2': {
    giftSizeLevel: 6,
    enabledVehicles: [
      'plane', 'rocket', 'ship', 'motorcycle', 'paramotor',
      'superman', 'tuktuk', 'aladin', 'ufo', 'tesla',
      'frankenstein', 'witch', 'bat', 'santa', 'gingerbread',
      'snowman', 'elf',
    ],
    vehicleTGap: 1,
    vehicleSizes: {
      plane: 130, rocket: 140, ship: 150, motorcycle: 200, paramotor: 250,
      superman: 200, tuktuk: 200, aladin: 200, ufo: 180, tesla: 200,
      frankenstein: 200, bat: 200, witch: 200, santa: 150, gingerbread: 200,
      snowman: 200, elf: 200,
    },
    vehicleSpeeds: {
      plane: 5, rocket: 5, ship: 5, motorcycle: 5, paramotor: 5,
      superman: 5, tuktuk: 5, aladin: 5, ufo: 5, tesla: 5,
      frankenstein: 5, bat: 5, witch: 5, santa: 5, gingerbread: 5,
      snowman: 5, elf: 5,
    },
    waterEnabled: true,
    waterColor: 'auto',
    jarSkin: 'jar-songkran',
    mergeCoinLimit: 30,
    giftShape: 'image',
    autoShakeEnabled: true,
    shakeGesture: '',
    jarStickers: {},
    soundOutput: 'panel',
  },
  'jar-gift-v3': {
    giftSizeLevel: 6,
    giftShape: 'image',
    jarSkin: 'jar-classic',
    waterEnabled: true,
    waterColor: 'auto',
    mergeCoinLimit: 30,
    autoShakeEnabled: true,
    jarStickers: {},
    teamSize: 5,
    passSpeed: 1,
    soundOutput: 'panel',
  },
  'crane-game': { winRate: 40, minCoins: 1, triggerGift: '', prizeText: 'ได้รางวัลพิเศษ! 🎁', soundOutput: 'panel' },
  'hit-the-box': { character: 'plumber', minCoins: 1 },
  'gifts-show': { maxShelves: 3, growthPerRepeat: 8 },
  'gift-tree': { treeTheme: 'sakura', soundOutput: 'panel' },
  'snow-globe': { snowDensity: 60, autoShakeCoins: 30 },
  'space': { gravityGift: 'Galaxy', gravityMinCoins: 100 },
  'gift-parachute': { mode: 'mixed', maxGroundItems: 28, soundOutput: 'panel' },
  'gift-machine': { styleMode: 'yarn', speed: 1 }, // 'yarn' | 'pencil' | 'neon' | 'pixel' | 'gold'
  'ranking': { mode: 'coins', maxRanks: 5, title: '🏆 อันดับผู้ซัพพอร์ตสูงสุด' },
  'drone-gift': { formationText: 'LOVE VJ 💖', minCoins: 1 },
  'gift-firework': { shape: 'mixed', soundOutput: 'panel' }, // 'mixed' | 'heart' | 'star' | 'ring'
  'air-dance': { model: 'classic_red', inflatePerLike: 8, deflateRate: 2.5 },
  'loy-krathong': { allowRockThrow: true, diverKidChance: 30, soundOutput: 'panel' },
  'spin': {
    minCoins: 1,
    triggerGift: '',
    soundOutput: 'panel',
    slices: [
      { id: 's1', label: 'เต้น 1 เพลง 💃', weight: 20, color: '#e83e96' },
      { id: 's2', label: 'บอกรักคนส่ง 💖', weight: 25, color: '#a855f7' },
      { id: 's3', label: 'วิิดพื้น 5 ที 💪', weight: 15, color: '#06b6d4' },
      { id: 's4', label: 'ร้องเพลงสด 🎤', weight: 20, color: '#f59e0b' },
      { id: 's5', label: 'รอดตัวไป! 😅', weight: 20, color: '#10b981' },
    ],
  },
  'rot-hae': { scene: 1, vipMinCoins: 99, baseDanceSec: 8 },
  'img-widgets': {
    soundOutput: 'panel',
    rules: [
      { id: 'iw-1', enabled: true, event: 'gift', minCoins: 1, caption: 'ขอบคุณ {user} สำหรับ {gift}!', emoji: '🎉', sound: 'fanfare', durationSec: 4 },
      { id: 'iw-2', enabled: true, event: 'follow', minCoins: 0, caption: 'ยินดีต้อนรับผู้ติดตามใหม่ {user}!', emoji: '💖', sound: 'chime', durationSec: 3 },
    ],
  },
  'gifts-train': { trainSpeed: 1.2, maxCars: 8 },
  'pixel-screen': { gridSize: 16, presetArt: 'heart' },
  'throw-gift': { effectMode: 'random', minCoins: 1, soundOutput: 'panel' },
  'challenge': {
    title: 'ลุกนั่ง 10 ครั้ง 💪',
    mode: 'gift_count', // 'gift_count' | 'coins_timer'
    giftName: '',
    current: 0,
    target: 10,
    timerSec: 180,
    addSecPerGift: 15,
    soundOutput: 'panel',
  },
  'kaiten-sushi': { omakaseMinCoins: 99, soundOutput: 'panel' },
  'gift-swap': { boardSize: 7, soundOutput: 'panel' },
  'siri': {
    enabled: false,
    soundOutput: 'panel',
    readChat: true,
    readGift: true,
    readFollow: true,
    readJoin: false,
    voicePreset: 'siri_standard',
    pitch: 1.0,
    rate: 1.05,
    volume: 90,
    vipVoices: {}, // uniqueId -> voicePreset
  },
  'translator': {
    sourceLang: 'th-TH',
    targetLangs: ['en', 'zh', 'ja'],
    style: 'neon_pink',
    profanityFilter: true,
  },
  'gift-sound': {
    soundOutput: 'panel',
    mappings: [
      { id: 'gs-1', enabled: true, event: 'gift', giftName: 'Rose', minCoins: 1, soundId: 'wow', label: 'เสียงร้องว้าว!' },
      { id: 'gs-2', enabled: true, event: 'gift', giftName: '', minCoins: 30, soundId: 'airhorn', label: 'แตรสามช่าชุดใหญ่' },
      { id: 'gs-3', enabled: true, event: 'follow', giftName: '', minCoins: 0, soundId: 'chime', label: 'กริ่งต้อนรับ' },
    ],
  },
  'sound': {
    volume: 85,
    customPads: [],
  },
  'hand-tracker': {
    enabled: false,
    gestures: {
      thumb_up: '🎆 จุดพลุฉลอง',
      victory: '💖 โปรยหัวใจ',
      open_palm: '📢 แตรรถแห่',
      mini_heart: '✨ ออร่าสีชมพู',
    },
  },
};

class Tik59Hub {
  constructor(opts = {}) {
    this.emit = typeof opts.onBroadcast === 'function' ? opts.onBroadcast : () => {};
    this.storageDir = opts.storageDir || DATA_DIR;
    this.tik59File = path.join(this.storageDir, 'tik59-state.json');
    this.initialState = opts.initialState || null;
    this.onPersist = typeof opts.onPersist === 'function' ? opts.onPersist : null;
    this.state = {
      masterLocked: false,
      masterLayers: JSON.parse(JSON.stringify(DEFAULT_MASTER_LAYERS)),
      gameSettings: JSON.parse(JSON.stringify(DEFAULT_GAME_SETTINGS)),
      soundQueue: [],
      soundQueuePaused: false,
      lastSubtitle: null,
    };
    this._load();
  }

  _load() {
    try {
      let parsed = null;
      if (this.initialState && typeof this.initialState === 'object' && Object.keys(this.initialState).length > 0) {
        parsed = this.initialState;
      } else if (fs.existsSync(this.tik59File)) {
        parsed = JSON.parse(fs.readFileSync(this.tik59File, 'utf8'));
      }
      if (!parsed) return;
      if (typeof parsed.masterLocked === 'boolean') this.state.masterLocked = parsed.masterLocked;
      if (Array.isArray(parsed.masterLayers)) this.state.masterLayers = parsed.masterLayers;
      if (parsed.gameSettings && typeof parsed.gameSettings === 'object') {
        for (const [k, defVal] of Object.entries(DEFAULT_GAME_SETTINGS)) {
          const saved = parsed.gameSettings[k] || {};
          this.state.gameSettings[k] = { ...defVal, ...saved };
        }
        // Migrate legacy jar-gift-v2 vehicle list ('sailboat' / 'helicopter') to full 17 vehicles
        const v2Def = DEFAULT_GAME_SETTINGS['jar-gift-v2'];
        const v2Cur = this.state.gameSettings['jar-gift-v2'];
        if (v2Cur) {
          v2Cur.vehicleSizes = { ...v2Def.vehicleSizes, ...(v2Cur.vehicleSizes || {}) };
          v2Cur.vehicleSpeeds = { ...v2Def.vehicleSpeeds, ...(v2Cur.vehicleSpeeds || {}) };
          const validSet = new Set(v2Def.enabledVehicles);
          const hasLegacy = Array.isArray(v2Cur.enabledVehicles) && v2Cur.enabledVehicles.some((v) => !validSet.has(v));
          if (!Array.isArray(v2Cur.enabledVehicles) || v2Cur.enabledVehicles.length === 0 || hasLegacy) {
            v2Cur.enabledVehicles = [...v2Def.enabledVehicles];
          }
        }
      }
    } catch (err) {
      console.error('[Tik59Hub] Load error:', err.message);
    }
  }

  _save() {
    try {
      if (!fs.existsSync(this.storageDir)) fs.mkdirSync(this.storageDir, { recursive: true });
      const persist = {
        masterLocked: this.state.masterLocked,
        masterLayers: this.state.masterLayers,
        gameSettings: this.state.gameSettings,
      };
      fs.writeFileSync(
        this.tik59File,
        JSON.stringify(persist, null, 2),
        'utf8'
      );
      if (this.onPersist) this.onPersist(persist);
    } catch (err) {
      console.error('[Tik59Hub] Save error:', err.message);
    }
  }

  getState() {
    return this.state;
  }

  _broadcast() {
    this.emit('tik59:state', this.getState());
  }

  updateMaster({ masterLocked, masterLayers }) {
    if (typeof masterLocked === 'boolean') this.state.masterLocked = masterLocked;
    if (Array.isArray(masterLayers)) this.state.masterLayers = masterLayers;
    this._save();
    this._broadcast();
    return this.getState();
  }

  updateGameSettings(gameId, partial) {
    const cur = this.state.gameSettings[gameId] || {};
    this.state.gameSettings[gameId] = { ...cur, ...partial };
    this._save();
    this._broadcast();
    return this.state.gameSettings[gameId];
  }

  _enqueueGiftSound(eventType, payload) {
    const gs = this.state.gameSettings['gift-sound'];
    if (!gs || !Array.isArray(gs.mappings)) return;
    for (const m of gs.mappings) {
      if (!m.enabled || m.event !== eventType) continue;
      if (eventType === 'gift') {
        const coins = (Number(payload.diamondCount) || 0) * (Number(payload.repeatCount) || 1);
        if (coins < (Number(m.minCoins) || 0)) continue;
        if (m.giftName && String(payload.giftName || '').toLowerCase() !== m.giftName.toLowerCase()) {
          continue;
        }
      }
      const qItem = {
        id: crypto.randomUUID(),
        soundId: m.soundId || 'chime',
        label: m.label || m.soundId,
        user: payload.nickname || payload.uniqueId || 'Viewer',
        giftName: payload.giftName || eventType,
        at: new Date().toISOString(),
      };
      this.state.soundQueue.push(qItem);
      if (this.state.soundQueue.length > 40) this.state.soundQueue = this.state.soundQueue.slice(-40);
      this.emit('tik59:sound', qItem);
    }
  }

  controlSoundQueue(action, id) {
    if (action === 'pause') this.state.soundQueuePaused = true;
    else if (action === 'resume') this.state.soundQueuePaused = false;
    else if (action === 'clear') this.state.soundQueue = [];
    else if (action === 'shift') this.state.soundQueue.shift();
    else if (action === 'remove' && id) {
      this.state.soundQueue = this.state.soundQueue.filter((x) => x.id !== id);
    }
    this._broadcast();
    return this.getState();
  }

  handleGift(gift) {
    const repeat = Math.max(1, Number(gift.repeatCount) || 1);
    const unitCoins = Math.max(0, Number(gift.diamondCount) || 0);
    const totalCoins = unitCoins * repeat;

    // Update Challenge progress if matching
    const ch = this.state.gameSettings['challenge'];
    if (ch) {
      const matchGift = !ch.giftName || ch.giftName.toLowerCase() === String(gift.giftName || '').toLowerCase();
      if (matchGift) {
        ch.current = (Number(ch.current) || 0) + (ch.mode === 'coins_timer' ? totalCoins : repeat);
        if (ch.current >= ch.target) {
          this.emit('tik59:event', { type: 'challenge_completed', data: { ...ch, by: gift.nickname || gift.uniqueId } });
          ch.current = 0;
        }
      }
    }

    // Weighted Spin result if spin overlays are active
    const sp = this.state.gameSettings['spin'];
    let spinResult = null;
    if (sp && Array.isArray(sp.slices) && sp.slices.length > 0 && totalCoins >= (Number(sp.minCoins) || 1)) {
      const reqG = String(sp.triggerGift || '').trim().toLowerCase();
      if (!reqG || reqG === String(gift.giftName || '').toLowerCase()) {
        const totalW = sp.slices.reduce((acc, s) => acc + (Number(s.weight) || 1), 0);
        let r = Math.random() * totalW;
        let winIdx = 0;
        for (let i = 0; i < sp.slices.length; i++) {
          r -= Number(sp.slices[i].weight) || 1;
          if (r <= 0) { winIdx = i; break; }
        }
        spinResult = { winnerIndex: winIdx, winner: sp.slices[winIdx], extraSpins: 5 + Math.floor(Math.random() * 3) };
      }
    }

    // Crane Game deterministic result so panel & OBS match 100%
    const cg = this.state.gameSettings['crane-game'] || { winRate: 40 };
    const craneWon = Math.random() * 100 < (Number(cg.winRate) ?? 40);

    this._enqueueGiftSound('gift', gift);
    this.emit('tik59:event', {
      type: 'gift',
      data: {
        ...gift,
        repeatCount: repeat,
        diamondCount: unitCoins,
        totalCoins,
        craneWon,
        spinResult,
      },
    });
    this._save();
    this._broadcast();
  }

  handleChat(chat) {
    this.emit('tik59:event', { type: 'chat', data: chat });
  }

  handleLike(like) {
    this.emit('tik59:event', { type: 'like', data: like });
  }

  handleFollow(follow) {
    this._enqueueGiftSound('follow', follow);
    this.emit('tik59:event', { type: 'follow', data: follow });
  }

  handleShare(share) {
    this.emit('tik59:event', { type: 'share', data: share });
  }

  handleMember(member) {
    this.emit('tik59:event', { type: 'member', data: member });
  }

  publishSubtitle({ sourceText, translations, style }) {
    const sub = {
      id: crypto.randomUUID(),
      sourceText,
      translations: translations || {},
      style: style || this.state.gameSettings['translator']?.style || 'neon_pink',
      at: new Date().toISOString(),
    };
    this.state.lastSubtitle = sub;
    this.emit('tik59:subtitle', sub);
    return sub;
  }

  triggerAction(gameId, action, payload = {}) {
    this.emit('tik59:event', { type: 'admin_action', gameId, action, payload });
  }

  importTikFinityConfig(jsonData) {
    const imported = [];
    try {
      const actions = jsonData?.actions || jsonData?.soundAlerts || jsonData?.mappings || [];
      if (Array.isArray(actions)) {
        actions.forEach((a, idx) => {
          imported.push({
            id: `imp-${Date.now()}-${idx}`,
            enabled: true,
            event: 'gift',
            giftName: a.giftName || a.triggerGift || '',
            minCoins: Number(a.minCoins || a.coins || 1),
            soundId: 'fanfare',
            label: a.name || a.label || `Imported #${idx + 1}`,
          });
        });
      }
      if (imported.length > 0) {
        this.state.gameSettings['gift-sound'].mappings.push(...imported);
        this._save();
        this._broadcast();
      }
    } catch (_) {}
    return imported.length;
  }
}

module.exports = Tik59Hub;
