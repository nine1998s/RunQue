let _tiktokModulePromise = null;
function loadTikTokModule() {
  if (!_tiktokModulePromise) {
    _tiktokModulePromise = import('tiktok-live-connector');
  }
  return _tiktokModulePromise;
}

class TikTokService {
  constructor({ onGift, onChat, onStatus }) {
    this.onGift = typeof onGift === 'function' ? onGift : () => {};
    this.onChat = typeof onChat === 'function' ? onChat : () => {};
    this.onStatus = typeof onStatus === 'function' ? onStatus : () => {};
    this.connection = null;
    this.status = {
      state: 'disconnected', // 'disconnected' | 'connecting' | 'connected' | 'error'
      username: '',
      roomId: null,
      viewerCount: 0,
      error: null,
      connectedAt: null,
    };
  }

  getStatus() {
    return { ...this.status };
  }

  _updateStatus(patch) {
    this.status = { ...this.status, ...patch };
    this.onStatus(this.getStatus());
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

    const giftName =
      giftDetails.giftName ||
      giftDetails.name ||
      data.giftName ||
      `Gift #${data.giftId || ''}`;
    const diamondCount = Number(
      giftDetails.diamondCount ?? data.diamondCount ?? 0
    );
    const giftType = Number(
      giftDetails.giftType ?? giftDetails.type ?? data.giftType ?? 0
    );
    const repeatCount = Math.max(1, Number(data.repeatCount ?? 1));
    const repeatEnd = Boolean(data.repeatEnd);

    let giftPictureUrl = data.giftPictureUrl || '';
    if (!giftPictureUrl) {
      giftPictureUrl =
        giftDetails.giftImage?.url?.[0] ||
        giftDetails.image?.urlList?.[0] ||
        giftDetails.icon?.urlList?.[0] ||
        giftDetails.previewImage?.urlList?.[0] ||
        data.extendedGiftInfo?.image?.urlList?.[0] ||
        '';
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

    const {
      TikTokLiveConnection,
      WebcastEvent,
      ControlEvent,
    } = await loadTikTokModule();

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
      const user = rawData?.user || {};
      const uniqueId = user.displayId || user.uniqueId || rawData?.uniqueId || '';
      const userId = String(user.idStr || user.id || user.userId || uniqueId || '');
      const nickname = user.nickname || uniqueId;
      const comment = String(rawData?.content || rawData?.comment || '').trim();
      if (!comment || (!uniqueId && !userId)) return;

      this.onChat({ userId, uniqueId, nickname, comment });
    });

    conn.on(WebcastEvent.GIFT, (rawData) => {
      if (this.connection !== conn) return;
      const gift = this._normalizeGift(rawData);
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
      this._updateStatus({
        state: 'connected',
        roomId: state?.roomId || null,
        error: null,
        connectedAt: new Date().toISOString(),
      });
      return this.getStatus();
    } catch (err) {
      let msg = err?.message || 'ไม่สามารถเชื่อมต่อกับไลฟ์สดได้';
      if (msg.includes('Failed to retrieve Room ID') || msg.includes('offline')) {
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
