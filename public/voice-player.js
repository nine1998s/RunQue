/* RunQue Multi-Provider Voice Announcer Client Player
 * Plays chime + Gemini WAV / ElevenLabs MP3 / Free Browser Thai TTS
 */
(function (root) {
  'use strict';

  let audioCtx = null;
  let currentAudio = null;

  function playChime(volume = 0.8) {
    return new Promise((resolve) => {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return resolve();
        if (!audioCtx) audioCtx = new AC();
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const now = audioCtx.currentTime;
        const notes = [587.33, 880, 1174.66]; // D5 -> A5 -> D6 bright chime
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

  function speakBrowserTTS(text, { rate = 1.08, pitch = 1.15, volume = 1.0 } = {}) {
    try {
      if (!('speechSynthesis' in window)) return;
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(String(text || ''));
      utter.lang = 'th-TH';
      utter.rate = Math.max(0.6, Math.min(1.6, Number(rate) || 1.08));
      utter.pitch = Math.max(0.5, Math.min(1.8, Number(pitch) || 1.15));
      utter.volume = Math.max(0, Math.min(1, Number(volume) ?? 1));
      const voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
      const thVoice = voices.find((v) => /th[-_]TH/i.test(v.lang)) || voices.find((v) => /thai/i.test(v.name));
      if (thVoice) utter.voice = thVoice;
      window.speechSynthesis.speak(utter);
    } catch (_) {}
  }

  async function playAnnouncement(payload, surface = 'dashboard') {
    if (!payload || !payload.text) return;
    if (surface === 'dashboard' && payload.playOnDashboard === false && !payload.forceLocal) return;
    if (surface === 'overlay' && payload.playOnOverlay === false) return;

    const vol = Math.max(0, Math.min(1, Number(payload.volume ?? 1)));
    if (payload.chime !== false) {
      await playChime(vol);
    }

    if (payload.audioBase64 && payload.mimeType) {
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
        await audio.play();
        return;
      } catch (err) {
        console.warn('[VoicePlayer] Audio playback fallback to browser TTS:', err?.message || err);
      }
    }

    speakBrowserTTS(payload.text, {
      rate: payload.browserRate,
      pitch: payload.browserPitch,
      volume: vol,
    });
  }

  root.RunQueVoicePlayer = { playAnnouncement, playChime, speakBrowserTTS };
})(window);
