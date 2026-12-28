/* ARMKANGHORA • Hybrid 2-Layer 3D Gift Animation Engine
 * Layer 1: Custom 3D-rendered Spritesheets (from gift-manifest.json)
 * Layer 2: Universal 3D-Stage Wrapper for all 1,000+ TikTok LIVE gifts
 */
(function (root) {
  'use strict';

  class Gift3DEngine {
    constructor(stageEl, options = {}) {
      this.stageEl = stageEl;
      this.manifestUrl = options.manifestUrl || '/gifts3d/gift-manifest.json';
      this.soundEnabled = Boolean(options.sound);
      this.onPlayStart = typeof options.onPlayStart === 'function' ? options.onPlayStart : null;
      this.onPlayEnd = typeof options.onPlayEnd === 'function' ? options.onPlayEnd : null;

      this.manifest = { tiers: {}, gifts: {} };
      this.queue = [];
      this.active = null;
      this.spriteRaf = null;
      this.endTimer = null;
      this.exitTimer = null;
      this.particles = [];
      this.particleRaf = null;
      this.audioCtx = null;

      this._buildDom();
      this._loadManifest();
    }

    _buildDom() {
      this.stageEl.classList.add('gift3d-stage');
      this.canvas = document.createElement('canvas');
      this.canvas.className = 'gift3d-canvas';
      this.ctx = this.canvas.getContext('2d');

      this.slotEl = document.createElement('div');
      this.slotEl.className = 'gift3d-slot';

      this.stageEl.innerHTML = '';
      this.stageEl.appendChild(this.canvas);
      this.stageEl.appendChild(this.slotEl);
      this._resizeCanvas();
      window.addEventListener('resize', () => this._resizeCanvas());
    }

    _resizeCanvas() {
      const rect = this.canvas.getBoundingClientRect();
      this.canvas.width = Math.max(300, Math.round(rect.width || 340));
      this.canvas.height = Math.max(300, Math.round(rect.height || 360));
    }

    async _loadManifest() {
      try {
        const res = await fetch(this.manifestUrl);
        if (res.ok) {
          this.manifest = await res.json();
        }
      } catch (err) {
        console.warn('[Gift3DEngine] Manifest load skipped:', err.message);
      }
    }

    _resolveTier(coins) {
      const c = Math.max(1, Number(coins) || 1);
      if (c >= 3000) return 5;
      if (c >= 500) return 4;
      if (c >= 100) return 3;
      if (c >= 11) return 2;
      return 1;
    }

    _resolveGiftConfig(gift) {
      const nameKey = String(gift.giftName || '').trim().toLowerCase();
      const giftsMap = this.manifest?.gifts || {};
      let custom = giftsMap[nameKey] || null;
      if (custom && custom.alias && giftsMap[custom.alias]) {
        custom = { ...giftsMap[custom.alias], ...custom };
      }
      const totalCoins = Number(gift.totalCoins) ||
        (Number(gift.diamondCount || 1) * Math.max(1, Number(gift.repeatCount || 1)));
      const tierNum = custom?.tier || this._resolveTier(totalCoins);
      const tierCfg = this.manifest?.tiers?.[String(tierNum)] || {
        durationMs: 3000,
        accent: '#f5d061',
        glow: 'rgba(245, 208, 97, 0.5)',
        particleColors: ['#f5d061', '#ffffff'],
        particleCount: 24,
        marmottoAction: 'jumping',
        marmottoRepeat: 1,
        celebrateAura: true,
        sound: 'charm',
      };
      return { custom, tierNum, tierCfg, totalCoins };
    }

    enqueue(gift) {
      if (!gift) return;
      const sender = gift.nickname || gift.uniqueId || 'คุณลูกค้า';
      const giftName = gift.giftName || 'Gift';
      const repeatCount = Math.max(1, Number(gift.repeatCount) || 1);
      const { custom, tierNum, tierCfg, totalCoins } = this._resolveGiftConfig(gift);

      // Combo Merge: if same sender + same gift is currently playing, extend & increment combo!
      const comboKey = `${String(sender).toLowerCase()}::${String(giftName).toLowerCase()}`;
      if (this.active && this.active.comboKey === comboKey) {
        this.active.repeatCount += repeatCount;
        this.active.totalCoins += totalCoins;
        const comboEl = this.slotEl.querySelector('.gift3d-combo');
        if (comboEl) {
          comboEl.textContent = `x${this.active.repeatCount}`;
          comboEl.classList.remove('pop');
          void comboEl.offsetWidth;
          comboEl.classList.add('pop');
        }
        this._spawnParticles(tierCfg.particleColors, Math.min(24, tierCfg.particleCount));
        clearTimeout(this.endTimer);
        this.endTimer = setTimeout(() => this._finishActive(), Math.min(tierCfg.durationMs, 3500));
        return;
      }

      // Also merge if same comboKey is already queued
      const queuedSame = this.queue.find((q) => q.comboKey === comboKey);
      if (queuedSame) {
        queuedSame.repeatCount += repeatCount;
        queuedSame.totalCoins += totalCoins;
        return;
      }

      const job = {
        comboKey,
        sender,
        giftName,
        repeatCount,
        totalCoins,
        giftPictureUrl: gift.giftPictureUrl || '',
        custom,
        tierNum,
        tierCfg,
      };

      // High-tier gifts (Tier 4 & 5) jump ahead of small gifts in queue
      if (tierNum >= 4) {
        const insertIdx = this.queue.findIndex((q) => q.tierNum < 4);
        if (insertIdx === -1) this.queue.push(job);
        else this.queue.splice(insertIdx, 0, job);
      } else {
        this.queue.push(job);
      }

      if (!this.active) {
        this._playNext();
      }
    }

    _playNext() {
      if (this.queue.length === 0) {
        this.active = null;
        return;
      }
      const job = this.queue.shift();
      this.active = job;

      const { custom, tierNum, tierCfg } = job;
      const accent = custom?.accent || tierCfg.accent || '#f5d061';
      const glow = tierCfg.glow || 'rgba(245, 208, 97, 0.5)';

      this._stopSpriteAnim();
      clearTimeout(this.endTimer);
      clearTimeout(this.exitTimer);

      this.slotEl.className = `gift3d-slot tier-${tierNum}`;
      this.slotEl.style.setProperty('--gift-accent', accent);
      this.slotEl.style.setProperty('--gift-glow', glow);

      const scale = custom?.scale || (tierNum >= 4 ? 1.18 : tierNum === 3 ? 1.08 : 1);
      const baseSize = Math.round(170 * scale);
      this.slotEl.style.setProperty('--gift-size', `${baseSize}px`);

      const safeSender = this._esc(job.sender);
      const safeName = this._esc(job.giftName);

      // Layer 1 (Custom 3D Spritesheet) vs Layer 2 (Universal 3D Stage)
      let visualHtml = '';
      if (custom && custom.spriteUrl) {
        visualHtml = `<div class="gift3d-sprite" id="g3dSpriteNode"></div>`;
      } else {
        const inner = job.giftPictureUrl
          ? `<img src="${this._esc(job.giftPictureUrl)}" referrerpolicy="no-referrer" alt="${safeName}" onerror="this.outerHTML='<span class=\\'gift3d-universal-emoji\\'>🎁</span>'" />`
          : `<span class="gift3d-universal-emoji">${custom?.emoji || '🎁'}</span>`;
        visualHtml = `<div class="gift3d-universal"><div class="gift3d-universal-pedestal">${inner}</div></div>`;
      }

      this.slotEl.innerHTML = `
        <div class="gift3d-aura"></div>
        <div class="gift3d-ring"></div>
        ${visualHtml}
        <div class="gift3d-shadow"></div>
        <div class="gift3d-plaque">
          <span class="gift3d-sender">${safeSender}</span>
          <span class="gift3d-name">${safeName}</span>
          <span class="gift3d-combo pop">x${job.repeatCount}</span>
        </div>
      `;

      // Start Layer 1 spritesheet animation if custom sprite exists
      if (custom && custom.spriteUrl) {
        const spriteNode = this.slotEl.querySelector('#g3dSpriteNode');
        this._startSpriteAnim(spriteNode, custom);
      }

      // Animate in
      requestAnimationFrame(() => {
        this.slotEl.classList.add('is-active');
      });

      this._spawnParticles(tierCfg.particleColors, tierCfg.particleCount);
      if (this.soundEnabled) this._playSynthSound(tierCfg.sound || 'spark');

      if (this.onPlayStart) {
        this.onPlayStart(job);
      }

      this.endTimer = setTimeout(() => this._finishActive(), tierCfg.durationMs || 3200);
    }

    _finishActive() {
      const doneJob = this.active;
      this.slotEl.classList.remove('is-active');
      this.slotEl.classList.add('is-exit');
      this.exitTimer = setTimeout(() => {
        this._stopSpriteAnim();
        this.slotEl.classList.remove('is-exit');
        this.slotEl.innerHTML = '';
        this.active = null;
        if (this.onPlayEnd && doneJob) this.onPlayEnd(doneJob);
        this._playNext();
      }, 340);
    }

    _startSpriteAnim(el, cfg) {
      const cols = cfg.cols || 4;
      const rows = cfg.rows || 2;
      const frames = cfg.frames || (cols * rows);
      const fps = cfg.fps || 8;
      el.style.backgroundImage = `url(${JSON.stringify(cfg.spriteUrl)})`;
      el.style.backgroundSize = `${cols * 100}% ${rows * 100}%`;

      const start = performance.now();
      let last = -1;
      const tick = (now) => {
        const idx = Math.floor(((now - start) * fps) / 1000) % frames;
        if (idx !== last) {
          const c = idx % cols;
          const r = Math.floor(idx / cols);
          const px = cols > 1 ? (c / (cols - 1)) * 100 : 0;
          const py = rows > 1 ? (r / (rows - 1)) * 100 : 0;
          el.style.backgroundPosition = `${px}% ${py}%`;
          last = idx;
        }
        this.spriteRaf = requestAnimationFrame(tick);
      };
      this.spriteRaf = requestAnimationFrame(tick);
    }

    _stopSpriteAnim() {
      if (this.spriteRaf !== null) {
        cancelAnimationFrame(this.spriteRaf);
        this.spriteRaf = null;
      }
    }

    _spawnParticles(colors, count = 24) {
      const cx = this.canvas.width / 2;
      const cy = this.canvas.height * 0.48;
      const palette = Array.isArray(colors) && colors.length ? colors : ['#f5d061', '#ffffff'];
      for (let i = 0; i < count; i += 1) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
        const speed = 1.6 + Math.random() * 4.4;
        this.particles.push({
          x: cx + (Math.random() - 0.5) * 30,
          y: cy + (Math.random() - 0.5) * 30,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 1.2,
          size: 2.5 + Math.random() * 4.5,
          life: 1,
          decay: 0.014 + Math.random() * 0.016,
          color: palette[i % palette.length],
          star: Math.random() > 0.45,
        });
      }
      if (!this.particleRaf) this._tickParticles();
    }

    _tickParticles() {
      const ctx = this.ctx;
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      for (let i = this.particles.length - 1; i >= 0; i -= 1) {
        const p = this.particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.06;
        p.life -= p.decay;
        if (p.life <= 0) {
          this.particles.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.fillStyle = p.color;
        ctx.shadowBlur = 8;
        ctx.shadowColor = p.color;
        ctx.beginPath();
        if (p.star) {
          ctx.translate(p.x, p.y);
          ctx.moveTo(0, -p.size);
          ctx.lineTo(p.size * 0.32, -p.size * 0.32);
          ctx.lineTo(p.size, 0);
          ctx.lineTo(p.size * 0.32, p.size * 0.32);
          ctx.lineTo(0, p.size);
          ctx.lineTo(-p.size * 0.32, p.size * 0.32);
          ctx.lineTo(-p.size, 0);
          ctx.lineTo(-p.size * 0.32, -p.size * 0.32);
          ctx.closePath();
        } else {
          ctx.arc(p.x, p.y, p.size * 0.65, 0, Math.PI * 2);
        }
        ctx.fill();
        ctx.restore();
      }
      if (this.particles.length > 0) {
        this.particleRaf = requestAnimationFrame(() => this._tickParticles());
      } else {
        this.particleRaf = null;
      }
    }

    _playSynthSound(kind) {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        if (!this.audioCtx) this.audioCtx = new AC();
        if (this.audioCtx.state === 'suspended') this.audioCtx.resume();
        const now = this.audioCtx.currentTime;
        const notes = {
          spark: [659, 880],
          charm: [523, 659, 784],
          radiance: [523, 659, 784, 1046],
          astral: [440, 554, 659, 880, 1108],
          sovereign: [392, 523, 659, 784, 1046, 1318],
        }[kind] || [659, 880];
        notes.forEach((freq, idx) => {
          const osc = this.audioCtx.createOscillator();
          const gain = this.audioCtx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, now + idx * 0.075);
          gain.gain.setValueAtTime(0.0001, now + idx * 0.075);
          gain.gain.exponentialRampToValueAtTime(0.11, now + idx * 0.075 + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.075 + 0.32);
          osc.connect(gain);
          gain.connect(this.audioCtx.destination);
          osc.start(now + idx * 0.075);
          osc.stop(now + idx * 0.075 + 0.35);
        });
      } catch (_) {}
    }

    _esc(str) {
      return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }
  }

  root.Gift3DEngine = Gift3DEngine;
})(window);
