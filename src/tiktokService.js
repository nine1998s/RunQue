let _tiktokModulePromise = null;
function loadTikTokModule() {
  if (!_tiktokModulePromise) {
    _tiktokModulePromise = import('tiktok-live-connector');
  }
  return _tiktokModulePromise;
}

const GIFT_LIST_URL = 'https://webcast.tiktok.com/webcast/gift/list/?aid=1988&app_name=tiktok_web';
const GIFT_CATALOG_TTL_MS = 6 * 60 * 60 * 1000;

function pickImageUrl(img) {
  if (!img) return '';
  const list = img.urlList || img.url_list || img.url || [];
  if (!Array.isArray(list) || list.length === 0) return '';
  return list.find((u) => typeof u === 'string' && u && !/\.heic(\?|$)/i.test(u)) || list[0] || '';
}

class TikTokService {
  constructor({
    onGift,
    onGiftStreak,
    onChat,
    onLike,
    onFollow,
    onShare,
    onMember,
    onSubscribe,
    onStatus,
  }) {
    this.onGift = typeof onGift === 'function' ? onGift : () => {};
    this.onGiftStreak = typeof onGiftStreak === 'function' ? onGiftStreak : () => {};
    this.onChat = typeof onChat === 'function' ? onChat : () => {};
    this.onLike = typeof onLike === 'function' ? onLike : () => {};
    this.onFollow = typeof onFollow === 'function' ? onFollow : () => {};
    this.onShare = typeof onShare === 'function' ? onShare : () => {};
    this.onMember = typeof onMember === 'function' ? onMember : () => {};
    this.onSubscribe = typeof onSubscribe === 'function' ? onSubscribe : () => {};
    this.onStatus = typeof onStatus === 'function' ? onStatus : () => {};
    this.connection = null;
    this.giftCatalogById = new Map();
    this.giftCatalogByName = new Map();
    this.giftCatalogLoadedAt = 0;
    this.giftCatalogPromise = null;
    this.status = {
      state: 'disconnected', // 'disconnected' | 'connecting' | 'connected' | 'error'
      username: '',
      roomId: null,
      viewerCount: 0,
      followerCount: null,
      error: null,
      connectedAt: null,
    };
  }

  async loadGiftCatalog(force = false) {
    const now = Date.now();
    if (!force && this.giftCatalogById.size > 0 && now - this.giftCatalogLoadedAt < GIFT_CATALOG_TTL_MS) {
      return this.giftCatalogById.size;
    }
    if (this.giftCatalogPromise) return this.giftCatalogPromise;

    this.giftCatalogPromise = (async () => {
      try {
        const res = await fetch(GIFT_LIST_URL, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          },
          signal: AbortSignal.timeout(10000),
        });
        if (!res.ok) return 0;
        const json = await res.json();
        const pages = json?.data?.pages || [];
        const gifts = json?.data?.gifts || pages.flatMap((p) => p.gifts || []);
        for (const g of gifts) {
          const imageUrl =
            pickImageUrl(g?.image) ||
            pickImageUrl(g?.icon) ||
            pickImageUrl(g?.preview_image);
          if (!imageUrl) continue;
          const entry = {
            id: g.id ? String(g.id) : null,
            name: String(g.name || '').trim(),
            diamondCount: Number(g.diamond_count ?? 0),
            imageUrl,
          };
          if (entry.id) this.giftCatalogById.set(entry.id, entry);
          if (entry.name) this.giftCatalogByName.set(entry.name.toLowerCase(), entry);
        }
        this.giftCatalogLoadedAt = Date.now();
        console.log(`[TikTokService] Loaded ${this.giftCatalogById.size} official TikTok gifts`);
        return this.giftCatalogById.size;
      } catch (err) {
        console.warn('[TikTokService] Gift catalog load skipped:', err?.message || err);
        return 0;
      } finally {
        this.giftCatalogPromise = null;
      }
    })();

    return this.giftCatalogPromise;
  }

  findGiftCatalogEntry(giftName, giftId) {
    if (giftId) {
      const byId = this.giftCatalogById.get(String(giftId));
      if (byId) return byId;
    }
    if (giftName) {
      const byName = this.giftCatalogByName.get(String(giftName).trim().toLowerCase());
      if (byName) return byName;
    }
    return null;
  }

  getStatus() {
    return { ...this.status };
  }

  _updateStatus(patch) {
    this.status = { ...this.status, ...patch };
    this.onStatus(this.getStatus());
  }

  _normalizeUser(rawData) {
    const user = rawData?.user || {};
    const uniqueId = user.displayId || user.uniqueId || rawData?.uniqueId || 'viewer';
    const nickname = user.nickname || rawData?.nickname || uniqueId;
    const userId = String(user.idStr || user.id || user.userId || rawData?.userId || uniqueId);
    const profilePictureUrl =
      rawData?.profilePictureUrl ||
      pickImageUrl(user.avatarLarge) ||
      pickImageUrl(user.avatarThumb) ||
      pickImageUrl(user.profilePicture) ||
      '';
    const badges = Array.isArray(user.badgeList) ? user.badgeList : [];
    const isModerator = Boolean(
      rawData?.isModerator || badges.some((b) => Number(b?.sceneType) === 1)
    );
    const isSubscriber = Boolean(
      rawData?.isSubscriber || badges.some((b) => [4, 7].includes(Number(b?.sceneType)))
    );
    const followStatus = Number(user?.followInfo?.followStatus ?? rawData?.followRole ?? 0);
    const isFollower = followStatus >= 1;
    let teamLevel = Number(user?.fansClub?.data?.level || rawData?.teamMemberLevel || 0);
    if (!teamLevel) {
      const fansBadge = badges.find((b) => Number(b?.sceneType) === 10 || /fans/i.test(String(b?.displayType || '')));
      teamLevel = Number(fansBadge?.privilegeLogExtra?.level || fansBadge?.level || 0);
    }
    return {
      userId,
      uniqueId,
      nickname,
      profilePictureUrl,
      isModerator,
      isSubscriber,
      isFollower,
      teamLevel,
    };
  }

  _normalizeGift(data) {
    const user = data.user || {};
    const giftDetails = data.giftDetails || data.gift || {};

    const uniqueId =
      user.displayId || user.uniqueId || data.uniqueId || 'unknown';
    const nickname = user.nickname || data.nickname || uniqueId;
    const userId = String(
      user.idStr || user.id || user.userId || data.userId || uniqueId
    );

    let profilePictureUrl = data.profilePictureUrl || '';
    if (!profilePictureUrl) {
      profilePictureUrl =
        user.avatarLarge?.urlList?.[0] ||
        user.avatarThumb?.urlList?.[0] ||
        user.profilePicture?.url?.[0] ||
        '';
    }

    const pieceGift = data.common?.displayText?.pieces?.find((p) => p?.giftValue?.gift)?.giftValue?.gift;
    const giftName =
      giftDetails.giftName ||
      giftDetails.name ||
      data.giftName ||
      pieceGift?.name ||
      `Gift #${data.giftId || ''}`;
    const diamondCount = Number(
      giftDetails.diamondCount ?? data.diamondCount ?? pieceGift?.diamondCount ?? 0
    );
    const giftType = Number(
      giftDetails.giftType ?? giftDetails.type ?? data.giftType ?? 0
    );
    const repeatCount = Math.max(1, Number(data.repeatCount ?? 1));
    const repeatEnd = Boolean(data.repeatEnd);

    let giftPictureUrl = data.giftPictureUrl || '';
    if (!giftPictureUrl) {
      giftPictureUrl =
        pickImageUrl(giftDetails.giftImage) ||
        pickImageUrl(giftDetails.image) ||
        pickImageUrl(giftDetails.icon) ||
        pickImageUrl(giftDetails.previewImage) ||
        pickImageUrl(giftDetails.giftLabelIcon) ||
        pickImageUrl(giftDetails.colorInfos?.[0]?.giftImage) ||
        pickImageUrl(data.extendedGiftInfo?.image) ||
        pickImageUrl(data.extendedGiftInfo?.icon) ||
        pickImageUrl(pieceGift?.image) ||
        pickImageUrl(pieceGift?.icon) ||
        '';
    }

    const catalogMatch = this.findGiftCatalogEntry(giftName, data.giftId);
    if (!giftPictureUrl && catalogMatch?.imageUrl) {
      giftPictureUrl = catalogMatch.imageUrl;
    } else if (giftPictureUrl) {
      const entry = {
        id: data.giftId ? String(data.giftId) : null,
        name: String(giftName || '').trim(),
        diamondCount,
        imageUrl: giftPictureUrl,
      };
      if (entry.id && !this.giftCatalogById.has(entry.id)) this.giftCatalogById.set(entry.id, entry);
      if (entry.name && !this.giftCatalogByName.has(entry.name.toLowerCase())) {
        this.giftCatalogByName.set(entry.name.toLowerCase(), entry);
      }
    }

    return {
      userId,
      uniqueId,
      nickname,
      profilePictureUrl,
      giftId: data.giftId || null,
      giftName,
      giftPictureUrl,
      diamondCount,
      repeatCount,
      giftType,
      repeatEnd,
      hasRepeatEndField: data.repeatEnd !== undefined,
    };
  }

  async connect(rawUsername) {
    const username = String(rawUsername || '')
      .trim()
      .replace(/^@+/, '');

    if (!username) {
      throw new Error('กรุณาระบุ TikTok Username (เช่น @username)');
    }

    await this.disconnect();

    this._updateStatus({
      state: 'connecting',
      username,
      roomId: null,
      viewerCount: 0,
      error: null,
      connectedAt: null,
    });

    const tiktokMod = await loadTikTokModule();
    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        return await this._connectAttempt(username, tiktokMod);
      } catch (err) {
        const rawMsg = String(err?.message || '');
        if (rawMsg.includes('DEVICE_BLOCKED') && attempt < maxAttempts) {
          console.warn(`[TikTokService] DEVICE_BLOCKED on attempt ${attempt}/${maxAttempts}, retrying with fresh device preset...`);
          await new Promise((r) => setTimeout(r, 600));
          continue;
        }
        let msg = rawMsg || 'ไม่สามารถเชื่อมต่อกับไลฟ์สดได้';
        if (msg.includes('DEVICE_BLOCKED')) {
          msg = 'TikTok ปฏิเสธการเชื่อมต่ออุปกรณ์จำลองชั่วคราว (DEVICE_BLOCKED) กรุณากดเชื่อมต่อใหม่อีกครั้ง';
        } else if (msg.includes('Failed to retrieve Room ID') || msg.includes('offline')) {
          msg = 'ไม่พบห้องไลฟ์สด (ตรวจสอบว่าช่องกำลังไลฟ์อยู่จริง หรือรอสักครู่แล้วลองเชื่อมต่อใหม่อีกครั้ง)';
        } else if (msg.includes('rate limit') || msg.includes('429')) {
          msg = 'ถูกจำกัดการเชื่อมต่อชั่วคราว (Rate Limit) กรุณารอ 1-2 นาทีแล้วลองใหม่';
        }
        this._updateStatus({
          state: 'error',
          error: msg,
          connectedAt: null,
        });
        throw new Error(msg);
      }
    }
  }

  async _connectAttempt(username, { TikTokLiveConnection, WebcastEvent, ControlEvent }) {
    const conn = new TikTokLiveConnection(username, {
      processInitialData: false,
      enableExtendedGiftInfo: false,
    });
    this.connection = conn;

    conn.on(ControlEvent.CONNECTED, (state) => {
      if (this.connection !== conn) return;
      this._updateStatus({
        state: 'connected',
        roomId: state?.roomId || null,
        error: null,
        connectedAt: new Date().toISOString(),
      });
    });

    conn.on(ControlEvent.DISCONNECTED, () => {
      if (this.connection !== conn) return;
      this._updateStatus({
        state: 'disconnected',
        connectedAt: null,
      });
    });

    conn.on(WebcastEvent.STREAM_END, () => {
      if (this.connection !== conn) return;
      this._updateStatus({
        state: 'disconnected',
        error: 'ไลฟ์สดจบลงแล้ว (Stream ended)',
        connectedAt: null,
      });
    });

    conn.on(ControlEvent.ERROR, (err) => {
      if (this.connection !== conn) return;
      console.error('[TikTokService] Connection error:', err?.message || err);
      this._updateStatus({
        state: 'error',
        error: err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ TikTok Live',
      });
    });

    conn.on(WebcastEvent.ROOM_USER, (data) => {
      if (this.connection !== conn) return;
      const count = Number(data?.viewerCount ?? data?.total);
      if (!Number.isNaN(count)) {
        this._updateStatus({ viewerCount: count });
      }
    });

    conn.on(WebcastEvent.CHAT, (rawData) => {
      if (this.connection !== conn) return;
      const u = this._normalizeUser(rawData);
      const comment = String(rawData?.content || rawData?.comment || '').trim();
      const rawEmotes = Array.isArray(rawData?.emotes) ? rawData.emotes : [];
      const emoteUrls = rawEmotes
        .map((e) => pickImageUrl(e?.emote?.image) || e?.emoteImageUrl || '')
        .filter(Boolean);
      if (!comment && emoteUrls.length === 0) return;

      this.onChat({ ...u, comment, emoteUrls });
    });

    if (WebcastEvent.EMOTE) {
      conn.on(WebcastEvent.EMOTE, (rawData) => {
        if (this.connection !== conn) return;
        const u = this._normalizeUser(rawData);
        const rawEmotes = Array.isArray(rawData?.emoteList || rawData?.emotes)
          ? (rawData.emoteList || rawData.emotes)
          : [];
        const emoteUrls = rawEmotes
          .map((e) => pickImageUrl(e?.image) || e?.emoteImageUrl || '')
          .filter(Boolean);
        if (emoteUrls.length === 0) return;
        this.onChat({ ...u, comment: '', emoteUrls });
      });
    }

    if (WebcastEvent.LIKE) {
      conn.on(WebcastEvent.LIKE, (rawData) => {
        if (this.connection !== conn) return;
        const u = this._normalizeUser(rawData);
        const likeCount = Math.max(1, Number(rawData?.likeCount ?? rawData?.count ?? 1));
        const totalLikeCount = Number(rawData?.totalLikeCount ?? rawData?.total ?? 0);
        this.onLike({ ...u, likeCount, totalLikeCount });
      });
    }

    if (WebcastEvent.FOLLOW) {
      conn.on(WebcastEvent.FOLLOW, (rawData) => {
        if (this.connection !== conn) return;
        const u = this._normalizeUser(rawData);
        const followCount = Number(rawData?.followCount ?? 0);
        if (followCount > 0) {
          this._updateStatus({ followerCount: followCount });
        }
        this.onFollow({ ...u, followCount });
      });
    }

    if (WebcastEvent.SHARE) {
      conn.on(WebcastEvent.SHARE, (rawData) => {
        if (this.connection !== conn) return;
        const u = this._normalizeUser(rawData);
        const shareCount = Number(rawData?.shareCount ?? 0);
        this.onShare({ ...u, shareCount });
      });
    }

    if (WebcastEvent.MEMBER) {
      conn.on(WebcastEvent.MEMBER, (rawData) => {
        if (this.connection !== conn) return;
        const u = this._normalizeUser(rawData);
        this.onMember({ ...u });
      });
    }

    if (WebcastEvent.SUB_NOTIFY) {
      conn.on(WebcastEvent.SUB_NOTIFY, (rawData) => {
        if (this.connection !== conn) return;
        const u = this._normalizeUser(rawData);
        this.onSubscribe({ ...u });
      });
    }

    conn.on(WebcastEvent.GIFT, (rawData) => {
      if (this.connection !== conn) return;
      const gift = this._normalizeGift(rawData);
      this.onGiftStreak(gift);
      console.log(
        `[TikTokService] Gift received: @${gift.uniqueId} -> ${gift.giftName} x${gift.repeatCount} (${gift.diamondCount} coins, type=${gift.giftType}, repeatEnd=${gift.repeatEnd})`
      );

      // For streakable gifts (giftType === 1), wait until repeatEnd is true
      // so a combo isn't added multiple times mid-streak.
      if (gift.giftType === 1 && gift.hasRepeatEndField && !gift.repeatEnd) {
        return;
      }

      this.onGift(gift);
    });

    try {
      const state = await conn.connect();
      const ownerFollowers = Number(
        state?.roomInfo?.owner?.followInfo?.followerCount ??
        state?.roomInfo?.data?.owner?.follow_info?.follower_count ??
        NaN
      );
      this._updateStatus({
        state: 'connected',
        roomId: state?.roomId || null,
        followerCount: Number.isNaN(ownerFollowers) ? this.status.followerCount : ownerFollowers,
        error: null,
        connectedAt: new Date().toISOString(),
      });
      return this.getStatus();
    } catch (err) {
      if (this.connection === conn) {
        this.connection = null;
      }
      try { conn.disconnect(); } catch (_) {}
      throw err;
    }
  }

  async disconnect() {
    if (this.connection) {
      const conn = this.connection;
      this.connection = null;
      try {
        conn.disconnect();
      } catch (_) {
        // ignore disconnect errors
      }
    }
    this._updateStatus({
      state: 'disconnected',
      roomId: null,
      viewerCount: 0,
      error: null,
      connectedAt: null,
    });
    return this.getStatus();
  }
}

module.exports = TikTokService;
