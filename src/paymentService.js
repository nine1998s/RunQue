const generatePayload = require('promptpay-qr');
const QRCode = require('qrcode');
const jsQR = require('jsqr');

let _jimpModulePromise = null;
function loadJimp() {
  if (!_jimpModulePromise) {
    _jimpModulePromise = import('jimp');
  }
  return _jimpModulePromise;
}

/**
 * Parse Thai BOT Mini-QR TLV payload (e.g. 0041000600000101030040225...)
 * Tag 00 contains sub-tags: 00=version, 01=sendingBank, 02=transRef
 */
function parseBotSlipPayload(payload) {
  if (!payload || typeof payload !== 'string') return null;
  try {
    let idx = 0;
    const tags = {};
    while (idx + 4 <= payload.length) {
      const tag = payload.slice(idx, idx + 2);
      const len = parseInt(payload.slice(idx + 2, idx + 4), 10);
      if (Number.isNaN(len) || idx + 4 + len > payload.length) break;
      tags[tag] = payload.slice(idx + 4, idx + 4 + len);
      idx += 4 + len;
    }

    if (!tags['00']) return { raw: payload, sendingBank: null, transRef: null };

    // Parse sub-tags inside tag '00'
    const inner = tags['00'];
    let j = 0;
    const sub = {};
    while (j + 4 <= inner.length) {
      const stag = inner.slice(j, j + 2);
      const slen = parseInt(inner.slice(j + 2, j + 4), 10);
      if (Number.isNaN(slen) || j + 4 + slen > inner.length) break;
      sub[stag] = inner.slice(j + 4, j + 4 + slen);
      j += 4 + slen;
    }

    return {
      raw: payload,
      sendingBank: sub['01'] || null,
      transRef: sub['02'] || null,
    };
  } catch (_) {
    return { raw: payload, sendingBank: null, transRef: null };
  }
}

async function generatePromptPayQR(promptPayId, amountBaht) {
  const cleanId = String(promptPayId || '').trim().replace(/[^0-9]/g, '');
  if (!cleanId) {
    throw new Error('ยังไม่ได้ตั้งค่า PromptPay ID ในระบบหลังบ้าน');
  }
  const amount = Number(amountBaht);
  const payload = generatePayload(cleanId, { amount: amount > 0 ? amount : undefined });
  const qrDataUrl = await QRCode.toDataURL(payload, {
    width: 320,
    margin: 2,
    color: { dark: '#000000', light: '#ffffff' },
  });
  return { payload, qrDataUrl };
}

async function decodeSlipQR(imageBuffer) {
  const { Jimp } = await loadJimp();
  const image = await Jimp.read(imageBuffer);
  const tryScan = (img) => {
    const { width, height, data } = img.bitmap;
    return jsQR(new Uint8ClampedArray(data), width, height);
  };

  let code = tryScan(image);
  if (!code && image.bitmap.width > 900) {
    const resized = image.clone().resize({ w: 900 });
    code = tryScan(resized);
  }
  if (!code) {
    // Try greyscale + contrast boost for low-contrast slips
    const enhanced = image.clone().greyscale().contrast(0.35);
    code = tryScan(enhanced);
  }

  if (!code || !code.data) {
    return null;
  }

  return parseBotSlipPayload(code.data);
}

async function verifyWithSlipOK({ branchId, apiKey, imageBuffer, filename, amountBaht }) {
  const form = new FormData();
  const blob = new Blob([imageBuffer], { type: 'image/jpeg' });
  form.append('files', blob, filename || 'slip.jpg');
  form.append('log', 'true');
  if (amountBaht > 0) {
    form.append('amount', String(amountBaht));
  }

  const res = await fetch(`https://api.slipok.com/api/line/apikey/${encodeURIComponent(branchId)}`, {
    method: 'POST',
    headers: { 'x-authorization': apiKey },
    body: form,
  });

  const json = await res.json();
  if (!res.ok || !json.success) {
    return {
      verified: false,
      error: json.message || 'SlipOK ตรวจสอบสลิปไม่ผ่าน',
    };
  }

  const d = json.data || {};
  const paidAmount = Number(d.amount) || 0;
  if (paidAmount < amountBaht) {
    return {
      verified: false,
      error: `ยอดเงินในสลิป (${paidAmount} บาท) น้อยกว่าราคาแพคเกจ (${amountBaht} บาท)`,
    };
  }

  return {
    verified: true,
    transRef: d.transRef || null,
    paidAmount,
    senderName: d.sender?.displayName || d.sender?.name || '',
    receiverName: d.receiver?.displayName || d.receiver?.name || '',
  };
}

async function verifyWithEasySlip({ apiKey, imageBuffer, filename, amountBaht }) {
  const form = new FormData();
  const blob = new Blob([imageBuffer], { type: 'image/jpeg' });
  form.append('file', blob, filename || 'slip.jpg');

  const res = await fetch('https://developer.easyslip.com/api/v1/verify', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  });

  const json = await res.json();
  if (!res.ok || json.status !== 200 || !json.data) {
    return {
      verified: false,
      error: json.message || 'EasySlip ตรวจสอบสลิปไม่ผ่าน',
    };
  }

  const d = json.data;
  const paidAmount = Number(d.amount?.amount) || 0;
  if (paidAmount < amountBaht) {
    return {
      verified: false,
      error: `ยอดเงินในสลิป (${paidAmount} บาท) น้อยกว่าราคาแพคเกจ (${amountBaht} บาท)`,
    };
  }

  return {
    verified: true,
    transRef: d.transRef || null,
    paidAmount,
    senderName: d.sender?.account?.name?.th || d.sender?.account?.name?.en || '',
    receiverName: d.receiver?.account?.name?.th || d.receiver?.account?.name?.en || '',
  };
}

async function verifySlip({ imageBuffer, filename, expectedAmount, paymentSettings }) {
  const decoded = await decodeSlipQR(imageBuffer);
  const provider = paymentSettings?.slipApiProvider || 'none';
  const apiKey = paymentSettings?.slipApiKey || '';
  const branchId = paymentSettings?.slipApiBranchId || '';

  if (provider === 'slipok' && apiKey && branchId) {
    const apiRes = await verifyWithSlipOK({
      branchId,
      apiKey,
      imageBuffer,
      filename,
      amountBaht: expectedAmount,
    });
    return {
      mode: 'api',
      provider: 'slipok',
      decoded,
      ...apiRes,
      transRef: apiRes.transRef || decoded?.transRef || null,
    };
  }

  if (provider === 'easyslip' && apiKey) {
    const apiRes = await verifyWithEasySlip({
      apiKey,
      imageBuffer,
      filename,
      amountBaht: expectedAmount,
    });
    return {
      mode: 'api',
      provider: 'easyslip',
      decoded,
      ...apiRes,
      transRef: apiRes.transRef || decoded?.transRef || null,
    };
  }

  // Fallback: Local QR check + Admin manual approval
  return {
    mode: 'manual',
    verified: false,
    decoded,
    transRef: decoded?.transRef || null,
    sendingBank: decoded?.sendingBank || null,
    qrFound: Boolean(decoded),
  };
}

module.exports = {
  generatePromptPayQR,
  decodeSlipQR,
  verifySlip,
};
