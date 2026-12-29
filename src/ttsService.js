/**
 * Multi-Provider Voice Announcer TTS Service (Per-Tenant BYOK)
 * Supports:
 *   1. 'browser'    — Free 100% (client Web Speech API + chime)
 *   2. 'gemini'     — Gemini 2.5 Flash TTS (30 voices + emotion/shouting prompt)
 *   3. 'elevenlabs' — ElevenLabs Voice Clone (BYOK per tenant: API Key + Voice ID)
 */

const VALID_VOICE_PROVIDERS = ['google_free', 'browser', 'gemini', 'gemini_live', 'elevenlabs'];

const GEMINI_VOICES = [
  'Puck', 'Kore', 'Aoede', 'Fenrir', 'Charon', 'Leda', 'Zephyr', 'Orus',
];

const DEFAULT_GEMINI_LIVE_MODEL = 'gemini-2.5-flash-native-audio-preview-12-2025';
let cachedLiveModelId = null;

async function discoverGeminiLiveModel(apiKey) {
  if (cachedLiveModelId) return cachedLiveModelId;
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`);
    if (!res.ok) return DEFAULT_GEMINI_LIVE_MODEL;
    const json = await res.json();
    const models = Array.isArray(json?.models) ? json.models : [];
    const bidiModels = models.filter((m) =>
      Array.isArray(m.supportedGenerationMethods) &&
      m.supportedGenerationMethods.some((g) => /bidiGenerateContent/i.test(g))
    );
    const preferred =
      bidiModels.find((m) => /native-audio/i.test(m.name) && /2\.5/i.test(m.name)) ||
      bidiModels.find((m) => /native-audio/i.test(m.name)) ||
      bidiModels.find((m) => /live/i.test(m.name)) ||
      bidiModels[0];
    if (preferred?.name) {
      cachedLiveModelId = String(preferred.name).replace(/^models\//, '');
      return cachedLiveModelId;
    }
  } catch (_) {}
  return DEFAULT_GEMINI_LIVE_MODEL;
}

const DEFAULT_VOICE_SETTINGS = {
  enabled: false,
  provider: 'browser', // 'browser' | 'gemini' | 'elevenlabs'
  template: 'คิวต่อไป!! คุณ{user} ส่ง{gift} {count} ชิ้น มาแล้วจ้าาา!',
  transferTemplate: 'คิวต่อไป!! คุณ{user} แพ็กเกจ{package} {price} บาท เชิญเลยครับ!',
  freeTemplate: 'คิวฟรีต่อไป!! คุณ{user} เชิญเลยจ้าาา!',
  playOnDashboard: true,
  playOnOverlay: true,
  chime: true,
  includeNote: true,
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

  const cleanNote = String(item.note || '')
    .split(/\r?\n|\s+•\s+/)
    .map((s) => s.replace(/[\u{1F300}-\u{1FAFF}]/gu, '').trim())
    .filter(Boolean)
    .slice(-2)
    .join(' ')
    .trim();

  let rawTpl;
  if (isFree || item.source === 'free') {
    rawTpl = String(cfg.freeTemplate || DEFAULT_VOICE_SETTINGS.freeTemplate);
  } else if (item.source === 'transfer') {
    rawTpl = String(cfg.transferTemplate || DEFAULT_VOICE_SETTINGS.transferTemplate);
  } else {
    rawTpl = String(cfg.template || DEFAULT_VOICE_SETTINGS.template);
  }

  const hasNotePlaceholder = /\{note\}/i.test(rawTpl);
  const pkg = String(item.packageName || item.giftName || 'ดูดวง').trim();
  const price = Number(item.amountBaht || 0).toLocaleString();
  const gift = String(item.giftName || 'ของขวัญ').trim();
  const count = Math.max(1, Number(item.repeatCount) || 1);

  let out = rawTpl
    .replace(/\{user\}/gi, user)
    .replace(/\{package\}/gi, pkg)
    .replace(/\{gift\}/gi, item.source === 'transfer' ? pkg : gift)
    .replace(/\{price\}/gi, item.source === 'transfer' ? price : String(Number(item.totalCoins) || 0))
    .replace(/\{count\}/gi, item.source === 'transfer' ? '1' : String(count))
    .replace(/\{note\}/gi, cleanNote);

  if (!hasNotePlaceholder && cfg.includeNote !== false && cleanNote) {
    out = `${out.trim()} คำถามคือ ${cleanNote}`;
  }

  return out.replace(/\s+/g, ' ').trim();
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
  const apiKey = String(cfg.geminiApiKey || '').trim();
  if (!apiKey) {
    throw new Error('กรุณาใส่ Gemini API Key ของคุณในหน้าตั้งค่าเสียง');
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

async function synthesizeGeminiLive(text, cfg, overrideModel = null) {
  const apiKey = String(cfg.geminiApiKey || '').trim();
  if (!apiKey) {
    throw new Error('กรุณาใส่ Gemini API Key ของคุณในหน้าตั้งค่าเสียง');
  }

  const WebSocketImpl = (() => {
    try { return require('ws'); } catch (_) { return globalThis.WebSocket || null; }
  })();
  if (!WebSocketImpl) {
    throw new Error('ไม่พบ WebSocket client ใน Node.js');
  }

  const modelId = overrideModel || String(cfg.geminiLiveModel || '').trim() || await discoverGeminiLiveModel(apiKey);
  const voiceName = GEMINI_VOICES.includes(cfg.geminiVoice) ? cfg.geminiVoice : 'Puck';
  const stylePrompt = String(cfg.geminiStylePrompt || DEFAULT_VOICE_SETTINGS.geminiStylePrompt).trim();
  const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`;

  return new Promise((resolve, reject) => {
    let settled = false;
    let setupSentTurn = false;
    const pcmChunks = [];
    let sampleRate = 24000;

    const ws = new WebSocketImpl(wsUrl);
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { ws.close(); } catch (_) {}
      reject(new Error('Gemini Live Audio หมดเวลาเชื่อมต่อ (Timeout)'));
    }, 15000);

    const finishOk = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ws.close(); } catch (_) {}
      if (pcmChunks.length === 0) {
        return reject(new Error('Gemini Live Audio ไม่ได้ส่งข้อมูลเสียงกลับมา'));
      }
      const wavBuf = pcmToWavBuffer(Buffer.concat(pcmChunks), sampleRate);
      resolve({ audioBase64: wavBuf.toString('base64'), mimeType: 'audio/wav' });
    };

    const fail = (msg) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ws.close(); } catch (_) {}
      reject(new Error(msg));
    };

    const toUtf8 = async (raw) => {
      if (typeof raw === 'string') return raw;
      if (Buffer.isBuffer(raw)) return raw.toString('utf8');
      if (raw instanceof ArrayBuffer) return Buffer.from(raw).toString('utf8');
      if (ArrayBuffer.isView(raw)) return Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength).toString('utf8');
      if (typeof Blob !== 'undefined' && raw instanceof Blob) return Buffer.from(await raw.arrayBuffer()).toString('utf8');
      return String(raw || '');
    };

    const handleMessage = async (raw) => {
      try {
        const str = await toUtf8(raw);
        const msg = JSON.parse(str);

        if (msg.error) {
          return fail(`Gemini Live Error: ${msg.error.message || JSON.stringify(msg.error)}`);
        }

        if (msg.setupComplete && !setupSentTurn) {
          setupSentTurn = true;
          ws.send(JSON.stringify({
            clientContent: {
              turns: [{
                role: 'user',
                parts: [{ text: `อ่านออกเสียงข้อความต่อไปนี้เท่านั้น ห้ามพูดคำอื่นเพิ่ม: ${text}` }],
              }],
              turnComplete: true,
            },
          }));
          return;
        }

        const sc = msg.serverContent;
        if (sc?.modelTurn?.parts) {
          for (const part of sc.modelTurn.parts) {
            if (part?.inlineData?.data) {
              const mime = String(part.inlineData.mimeType || '');
              const rateMatch = mime.match(/rate=(\d+)/i);
              if (rateMatch) sampleRate = Number(rateMatch[1]);
              pcmChunks.push(Buffer.from(part.inlineData.data, 'base64'));
            }
          }
        }

        if (sc?.turnComplete) {
          finishOk();
        }
      } catch (err) {
        fail(`Gemini Live parse error: ${err.message}`);
      }
    };

    const onOpen = () => {
      ws.send(JSON.stringify({
        setup: {
          model: `models/${modelId}`,
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
          },
          systemInstruction: {
            parts: [{
              text: `คุณคือผู้ประกาศคิวไลฟ์สด TikTok ให้อ่านออกเสียงข้อความที่ผู้ใช้ส่งมาเป๊ะๆ ทันที ห้ามตอบโต้หรือเติมคำอื่น${stylePrompt ? ` โดยใช้น้ำเสียง: ${stylePrompt}` : ''}`,
            }],
          },
        },
      }));
    };

    const onClose = (code, reasonBuf) => {
      if (settled) return;
      if (pcmChunks.length > 0) return finishOk();
      const reason = Buffer.isBuffer(reasonBuf) ? reasonBuf.toString('utf8') : String(reasonBuf || '');
      fail(`Gemini Live ปิดการเชื่อมต่อ (${modelId}, code=${code || '?'}${reason ? `: ${reason}` : ''})`);
    };

    if (typeof ws.on === 'function') {
      ws.on('open', onOpen);
      ws.on('message', handleMessage);
      ws.on('error', (err) => fail(`Gemini Live WS error: ${err.message}`));
      ws.on('close', onClose);
    } else {
      ws.addEventListener('open', onOpen);
      ws.addEventListener('message', (ev) => handleMessage(ev.data));
      ws.addEventListener('error', () => fail('Gemini Live WS connection error'));
      ws.addEventListener('close', (ev) => onClose(ev.code, ev.reason));
    }
  });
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

function splitTtsChunks(text, maxLen = 175) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  const chunks = [];
  let cur = '';
  for (const w of words) {
    if (w.length > maxLen) {
      if (cur) { chunks.push(cur); cur = ''; }
      for (let i = 0; i < w.length; i += maxLen) {
        chunks.push(w.slice(i, i + maxLen));
      }
      continue;
    }
    const candidate = cur ? `${cur} ${w}` : w;
    if (candidate.length > maxLen) {
      chunks.push(cur);
      cur = w;
    } else {
      cur = candidate;
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

async function synthesizeGoogleFree(text) {
  const chunks = splitTtsChunks(text, 175);
  if (chunks.length === 0) throw new Error('ไม่มีข้อความสำหรับอ่านเสียง');

  const buffers = [];
  for (const chunk of chunks) {
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&tl=th&client=tw-ob&q=${encodeURIComponent(chunk)}`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
    });
    if (!res.ok) {
      throw new Error(`Google Free TTS Error (${res.status})`);
    }
    const arr = await res.arrayBuffer();
    if (arr && arr.byteLength > 0) {
      buffers.push(Buffer.from(arr));
    }
  }

  const combined = Buffer.concat(buffers);
  if (combined.length < 100) {
    throw new Error('Google Free TTS ไม่ได้ส่งข้อมูลเสียงกลับมา');
  }
  return {
    audioBase64: combined.toString('base64'),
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
    let audio;
    if (provider === 'google_free') {
      audio = await synthesizeGoogleFree(text);
    } else if (provider === 'elevenlabs') {
      audio = await synthesizeElevenLabs(text, cfg);
    } else if (provider === 'gemini_live') {
      audio = await synthesizeGeminiLive(text, cfg);
    } else {
      try {
        audio = await synthesizeGemini(text, cfg);
      } catch (gemErr) {
        // If Gemini Flash TTS hits daily RPD/RPM quota, auto-fallback to Unlimited Gemini Live Audio!
        if (/429|quota|rate|exhausted/i.test(gemErr.message)) {
          audio = await synthesizeGeminiLive(text, cfg);
        } else {
          throw gemErr;
        }
      }
    }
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
