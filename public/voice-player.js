/* RunQue Sequential Voice Announcer & Live Chat TTS Player
 * Plays chime + Gemini WAV / ElevenLabs MP3 / Google Free MP3 / Free Browser TTS
 * Uses an internal sequential queue so queue announcements and live chat never overlap.
 */
(function (root) {
  'use strict';

  let audioCtx = null;
  let currentAudio = null;
  const playQueue = [];
  let isPlaying = false;
  const MAX_QUEUE = 12;

  function playChime(volume = 0.8) {
    return new Promise((resolve) => {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return resolve();
        if (!audioCtx) audioCtx = new AC();
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const now = audioCtx.currentTime;
        const notes = [587.33, 880, 1174.66];
        notes.forEach((freq, i) => {
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, now + i * 0.085);
          gain.gain.setValueAtTime(0.0001, now + i * 0.085);
          gain.gain.exponentialRampToValueAtTime(0.16 * volume, now + i * 0.085 + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.085 + 0.34);
          osc.connect(gain);
          gain.connect(audioCtx.destination);
          osc.start(now + i * 0.085);
          osc.stop(now + i * 0.085 + 0.36);
        });
        setTimeout(resolve, 300);
      } catch (_) {
        resolve();
      }
    });
  }

  function speakBrowserTTS(text, { rate = 1.08, pitch = 1.15, volume = 1.0, language = 'th' } = {}) {
    return new Promise((resolve) => {
      try {
        if (!('speechSynthesis' in window)) return resolve();
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(String(text || ''));
        const isEn = language === 'en';
        utter.lang = isEn ? 'en-US' : 'th-TH';
        utter.rate = Math.max(0.6, Math.min(1.6, Number(rate) || 1.08));
        utter.pitch = Math.max(0.5, Math.min(1.8, Number(pitch) || 1.15));
        utter.volume = Math.max(0, Math.min(1, Number(volume) ?? 1));
        const voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
        const matchedVoice = isEn
          ? voices.find((v) => /en[-_]US/i.test(v.lang))
          : (voices.find((v) => /th[-_]TH/i.test(v.lang)) || voices.find((v) => /thai/i.test(v.name)));
        if (matchedVoice) utter.voice = matchedVoice;
        utter.onend = () => resolve();
        utter.onerror = () => resolve();
        setTimeout(resolve, 14000);
        window.speechSynthesis.speak(utter);
      } catch (_) {
        resolve();
      }
    });
  }

  async function runSingleItem(payload) {
    const vol = Math.max(0, Math.min(1, Number(payload.volume ?? 1)));
    if (payload.chime) {
      await playChime(vol);
    }

    if (payload.audioBase64 && payload.mimeType) {
      const played = await new Promise((resolve) => {
        try {
          if (currentAudio) {
            currentAudio.pause();
            currentAudio = null;
          }
          const audio = new Audio(`data:${payload.mimeType};base64,${payload.audioBase64}`);
          audio.volume = vol;
          if (payload.provider === 'google_free' && payload.browserRate) {
            audio.playbackRate = Math.max(0.85, Math.min(1.45, Number(payload.browserRate) || 1.1));
          }
          currentAudio = audio;
          const done = (ok) => {
            if (currentAudio === audio) currentAudio = null;
            resolve(ok);
          };
          audio.onended = () => done(true);
          audio.onerror = () => done(false);
          audio.play().catch(() => done(false));
          setTimeout(() => done(true), 18000);
        } catch (_) {
          resolve(false);
        }
      });
      if (played) return;
    }

    await speakBrowserTTS(payload.text, {
      rate: payload.browserRate,
      pitch: payload.browserPitch,
      volume: vol,
      language: payload.language || 'th',
    });
  }

  async function pumpQueue() {
    if (isPlaying) return;
    isPlaying = true;
    try {
      while (playQueue.length > 0) {
        const next = playQueue.shift();
        await runSingleItem(next);
      }
    } finally {
      isPlaying = false;
    }
  }

  function playAnnouncement(payload, surface = 'dashboard') {
    if (!payload || !payload.text) return;
    if (surface === 'dashboard' && payload.playOnDashboard === false && !payload.forceLocal) return;
    if (surface === 'overlay' && payload.playOnOverlay === false) return;

    if (payload.priority) {
      // Queue announcements jump to front of chat TTS queue
      playQueue.unshift(payload);
    } else {
      if (playQueue.length >= MAX_QUEUE) playQueue.shift();
      playQueue.push(payload);
    }
    pumpQueue();
  }

  function stopAll() {
    playQueue.length = 0;
    if (currentAudio) {
      try { currentAudio.pause(); } catch (_) {}
      currentAudio = null;
    }
    if ('speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch (_) {}
    }
  }

  root.RunQueVoicePlayer = { playAnnouncement, playChime, speakBrowserTTS, stopAll };
})(window);
