/**
 * Multi-Provider Voice Announcer TTS Service (Per-Tenant BYOK)
 * Supports:
 *   1. 'browser'    — Free 100% (client Web Speech API + chime)
 *   2. 'gemini'     — Gemini 2.5 Flash TTS (30 voices + emotion/shouting prompt)
 *   3. 'elevenlabs' — ElevenLabs Voice Clone (BYOK per tenant: API Key + Voice ID)
 */

const VALID_VOICE_PROVIDERS = ['browser', 'gemini', 'elevenlabs'];

const GEMINI_VOICES = [
  'Puck', 'Kore', 'Aoede', 'Fenrir', 'Charon', 'Leda', 'Zephyr', 'Orus',
];

const DEFAULT_VOICE_SETTINGS = {
  enabled: false,
  provider: 'browser', // 'browser' | 'gemini' | 'elevenlabs'
  template: 'คิวต่อไป!! คุณ{user} ส่ง{gift} {count} ชิ้น มาแล้วจ้าาา!',
  transferTemplate: 'คิวต่อไป!! คุณ{user} แพ็กเกจ{package} {price} บาท เชิญเลยครับ!',
  freeTemplate: 'คิวฟรีต่อไป!! คุณ{user} เชิญเลยจ้าาา!',
  playOnDashboard: true,
  playOnOverlay: true,
  chime: true,
  volume: 1.0,
  // Browser TTS
  browserRate: 1.08,
  browserPitch: 1.15,
  // Gemini 2.5 Flash TTS
  geminiApiKey: '',
  geminiVoice: 'Puck',
  geminiStylePrompt: 'พูดด้วยน้ำเสียงตะโกนเชียร์สุดตื่นเต้น สนุกสนาน มีพลัง เหมือนพิธีกรไลฟ์สด TikTok',
  // ElevenLabs (BYOK per user)
  elevenLabsApiKey: '',
  elevenLabsVoiceId: '',
  elevenLabsModel: 'eleven_multilingual_v2',
  elevenLabsStability: 0.4,
  elevenLabsStyle: 0.7,
};

function buildAnnouncementText(item, voiceSettings = DEFAULT_VOICE_SETTINGS, isFree = false) {
  if (!item) return '';
  const cfg = { ...DEFAULT_VOICE_SETTINGS, ...(voiceSettings || {}) };
  const user = String(item.nickname || item.uniqueId || 'คุณลูกค้า')
    .replace(/^@+/, '')
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, '')
    .trim() || 'คุณลูกค้า';

  if (isFree || item.source === 'free') {
    return String(cfg.freeTemplate || DEFAULT_VOICE_SETTINGS.freeTemplate)
      .replace(/\{user\}/gi, user);
  }

  if (item.source === 'transfer') {
    const pkg = String(item.packageName || item.giftName || 'ดูดวง').trim();
    const price = Number(item.amountBaht || 0).toLocaleString();
    return String(cfg.transferTemplate || DEFAULT_VOICE_SETTINGS.transferTemplate)
      .replace(/\{user\}/gi, user)
      .replace(/\{package\}/gi, pkg)
      .replace(/\{gift\}/gi, pkg)
      .replace(/\{price\}/gi, price)
      .replace(/\{count\}/gi, '1');
  }

  const gift = String(item.giftName || 'ของขวัญ').trim();
  const count = Math.max(1, Number(item.repeatCount) || 1);
  return String(cfg.template || DEFAULT_VOICE_SETTINGS.template)
    .replace(/\{user\}/gi, user)
    .replace(/\{gift\}/gi, gift)
    .replace(/\{count\}/gi, String(count))
    .replace(/\{package\}/gi, gift)
    .replace(/\{price\}/gi, String(Number(item.totalCoins) || 0));
}

/**
 * Wrap raw 24kHz 16-bit mono PCM bytes from Gemini TTS into a valid WAV Buffer.
 */
function pcmToWavBuffer(pcmBuffer, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const dataSize = pcmBuffer.length;
  const header = Buffer.alloc(44);

  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmBuffer]);
}

async function synthesizeGemini(text, cfg) {
  const apiKey = String(cfg.geminiApiKey || process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('ยังไม่ได้ใส่ Gemini API Key (กรุณาใส่ในหน้าตั้งค่าเสียงหรือ GEMINI_API_KEY)');
  }
  const voiceName = GEMINI_VOICES.includes(cfg.geminiVoice) ? cfg.geminiVoice : 'Puck';
  const stylePrompt = String(cfg.geminiStylePrompt || DEFAULT_VOICE_SETTINGS.geminiStylePrompt).trim();
  const promptText = stylePrompt ? `${stylePrompt}:\n${text}` : text;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: promptText }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini TTS Error (${res.status}): ${errText.slice(0, 180)}`);
  }

  const json = await res.json();
  const part = json?.candidates?.[0]?.content?.parts?.find((p) => p?.inlineData?.data);
  if (!part?.inlineData?.data) {
    throw new Error('Gemini TTS ไม่ได้ส่งข้อมูลเสียงกลับมา');
  }

  const mime = String(part.inlineData.mimeType || 'audio/L16;rate=24000');
  const rawBuf = Buffer.from(part.inlineData.data, 'base64');
  if (mime.toLowerCase().includes('wav') || mime.toLowerCase().includes('mp3') || mime.toLowerCase().includes('mpeg')) {
    return { audioBase64: rawBuf.toString('base64'), mimeType: mime };
  }

  // Parse sample rate if provided (default 24000)
  const rateMatch = mime.match(/rate=(\d+)/i);
  const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
  const wavBuf = pcmToWavBuffer(rawBuf, sampleRate);
  return { audioBase64: wavBuf.toString('base64'), mimeType: 'audio/wav' };
}

async function synthesizeElevenLabs(text, cfg) {
  const apiKey = String(cfg.elevenLabsApiKey || '').trim();
  const voiceId = String(cfg.elevenLabsVoiceId || '').trim();
  if (!apiKey) {
    throw new Error('กรุณาใส่ ElevenLabs API Key ของคุณในหน้าตั้งค่าเสียง');
  }
  if (!voiceId) {
    throw new Error('กรุณาใส่ ElevenLabs Voice ID ของคุณในหน้าตั้งค่าเสียง');
  }

  const modelId = String(cfg.elevenLabsModel || 'eleven_multilingual_v2').trim() || 'eleven_multilingual_v2';
  const stability = Math.max(0, Math.min(1, Number(cfg.elevenLabsStability ?? 0.4)));
  const style = Math.max(0, Math.min(1, Number(cfg.elevenLabsStyle ?? 0.7)));

  const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'xi-api-key': apiKey,
      'Content-Type': 'application/json',
      Accept: 'audio/mpeg',
    },
    body: JSON.stringify({
      text,
      model_id: modelId,
      voice_settings: {
        stability,
        similarity_boost: 0.8,
        style,
        use_speaker_boost: true,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`ElevenLabs Error (${res.status}): ${errText.slice(0, 180)}`);
  }

  const arr = await res.arrayBuffer();
  return {
    audioBase64: Buffer.from(arr).toString('base64'),
    mimeType: 'audio/mpeg',
  };
}

async function synthesizeAnnouncement(text, voiceSettings) {
  const cfg = { ...DEFAULT_VOICE_SETTINGS, ...(voiceSettings || {}) };
  const provider = VALID_VOICE_PROVIDERS.includes(cfg.provider) ? cfg.provider : 'browser';

  const basePayload = {
    text,
    provider,
    volume: Math.max(0, Math.min(1, Number(cfg.volume ?? 1))),
    chime: cfg.chime !== false,
    playOnDashboard: cfg.playOnDashboard !== false,
    playOnOverlay: cfg.playOnOverlay !== false,
    browserRate: Math.max(0.6, Math.min(1.6, Number(cfg.browserRate ?? 1.08))),
    browserPitch: Math.max(0.5, Math.min(1.8, Number(cfg.browserPitch ?? 1.15))),
    audioBase64: null,
    mimeType: null,
    fallbackReason: null,
  };

  if (provider === 'browser') {
    return basePayload;
  }

  try {
    const audio = provider === 'elevenlabs'
      ? await synthesizeElevenLabs(text, cfg)
      : await synthesizeGemini(text, cfg);
    return {
      ...basePayload,
      audioBase64: audio.audioBase64,
      mimeType: audio.mimeType,
    };
  } catch (err) {
    return {
      ...basePayload,
      provider: 'browser',
      fallbackReason: err.message,
    };
  }
}

module.exports = {
  DEFAULT_VOICE_SETTINGS,
  VALID_VOICE_PROVIDERS,
  GEMINI_VOICES,
  buildAnnouncementText,
  synthesizeAnnouncement,
  pcmToWavBuffer,
};
