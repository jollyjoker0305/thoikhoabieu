import crypto from 'node:crypto';
import tls from 'node:tls';
import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';

const MAX_TEXT_LENGTH = 1200;
const MAX_CHUNK_LENGTH = 180;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT = 60;

const TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const SEC_MS_GEC_VERSION = '2-143.0.3650.96';
const WIN_EPOCH = 11644473600;
const EDGE_COPYRIGHT = 'Copyright (C) Microsoft Corporation. All rights reserved.';
const SWAP_FIRST_WORD = { swappedWord: 0xef0569fb, swappedSum: 0x76f50f34, swappedProduct: 0xc3efea97 };
const SWAP_SECOND_WORD = { swappedWord: 0xc31713db, swappedSum: 0x1881ce3c, swappedProduct: 0x35bd1ec9 };
const MIX_FIRST_WORD = [0xcf98b111, 0x87085b9f, 0x12ceb96d, 0x257e1d83];
const MIX_SECOND_WORD = [0xa27416f5, 0xd38396ff, 0x7c932b89, 0xbfa49f69];

const ipHits = new Map<string, number[]>();
let edgeClockOffsetMs = 0;

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const hits = (ipHits.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (hits.length >= RATE_LIMIT) {
    ipHits.set(ip, hits);
    return true;
  }
  hits.push(now);
  ipHits.set(ip, hits);
  return false;
}

function sanitizeTtsText(raw: string): string {
  const cleaned = raw
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\[\[|\]\]|__|\*\*/g, '')
    .replace(/[\r\n]+\s*[•▪▫◦\-–]\s+/g, '. ')
    .replace(/[\r\n]+/g, '. ')
    .replace(/[•▪▫◦]/g, ', ')
    .replace(/\s+/g, ' ')
    .replace(/\.\s*\./g, '.')
    .replace(/\.\s*,/g, '.')
    .trim();

  if (cleaned.length <= MAX_TEXT_LENGTH) return cleaned;

  const sliced = cleaned.slice(0, MAX_TEXT_LENGTH);
  const lastBreak = Math.max(
    sliced.lastIndexOf('. '),
    sliced.lastIndexOf('! '),
    sliced.lastIndexOf('? '),
    sliced.lastIndexOf('; '),
    sliced.lastIndexOf(', '),
    sliced.lastIndexOf(' '),
  );
  if (lastBreak > MAX_TEXT_LENGTH * 0.6) {
    return sliced.slice(0, lastBreak + 1).trim();
  }
  return sliced.trim();
}

function splitIntoTtsChunks(text: string, maxLen = MAX_CHUNK_LENGTH): string[] {
  const chunks: string[] = [];
  let remaining = text.trim();

  while (remaining.length > 0) {
    if (remaining.length <= maxLen) {
      chunks.push(remaining);
      break;
    }

    const slice = remaining.slice(0, maxLen);
    let splitAt = -1;

    // Prefer sentence-ending punctuation
    for (const sep of ['. ', '! ', '? ', '; ', ': ']) {
      const idx = slice.lastIndexOf(sep);
      if (idx > splitAt) splitAt = idx + sep.length;
    }

    // Next prefer comma or dash
    if (splitAt < Math.floor(maxLen * 0.35)) {
      for (const sep of [', ', ' – ', ' - ']) {
        const idx = slice.lastIndexOf(sep);
        if (idx > splitAt) splitAt = idx + sep.length;
      }
    }

    // Next prefer space
    if (splitAt < Math.floor(maxLen * 0.25)) {
      const spaceIdx = slice.lastIndexOf(' ');
      if (spaceIdx > 0) splitAt = spaceIdx + 1;
    }

    // Hard cut if a single token exceeds maxLen
    if (splitAt <= 0) {
      splitAt = maxLen;
    }

    const piece = remaining.slice(0, splitAt).trim();
    if (piece) chunks.push(piece);
    remaining = remaining.slice(splitAt).trim();
  }

  return chunks;
}

function swapHalves(value: number): number {
  return ((value << 16) | (value >>> 16)) >>> 0;
}

function swapTerm(
  word: number,
  key: number,
  multipliers: { swappedWord: number; swappedSum: number; swappedProduct: number },
): number {
  const sum = Math.imul(word, key) + Math.imul(swapHalves(word), multipliers.swappedWord);
  const product = Math.imul(swapHalves(sum), multipliers.swappedSum) >>> 0;
  return (Math.imul(swapHalves(product), multipliers.swappedProduct) + product) >>> 0;
}

function swapAndMultiply(value: number, multipliers: number[]): number {
  let current = value;
  for (const multiplier of multipliers) {
    current = Math.imul(swapHalves(current), multiplier) >>> 0;
  }
  return current;
}

function cs64(message: Uint8Array, digest: Uint8Array): Uint8Array {
  const digestView = new DataView(digest.buffer, digest.byteOffset, digest.byteLength);
  const firstKey = (digestView.getUint32(0, true) | 1) >>> 0;
  const secondKey = (digestView.getUint32(4, true) | 1) >>> 0;
  const padded = new Uint8Array(Math.ceil(message.length / 8) * 8);
  padded.set(message);
  const words = new DataView(padded.buffer);
  let swapSum = 0;
  let lastSwap = 0;
  let mix = 0;
  let mixSum = 0;

  for (let offset = 0; offset < padded.length; offset += 8) {
    const firstWord = words.getUint32(offset, true);
    const secondWord = words.getUint32(offset + 4, true);
    const firstSwap = swapTerm(firstWord, firstKey, SWAP_FIRST_WORD);
    lastSwap = swapTerm(secondWord, secondKey, SWAP_SECOND_WORD);
    swapSum = (swapSum + firstSwap + lastSwap) >>> 0;
    mix = swapAndMultiply(Math.imul(mix + firstWord, firstKey), MIX_FIRST_WORD);
    mixSum = (mixSum + mix) >>> 0;
    mix = swapAndMultiply(Math.imul(mix + secondWord, secondKey), MIX_SECOND_WORD);
    mixSum = (mixSum + mix) >>> 0;
  }

  const checksum = new Uint8Array(8);
  const checksumView = new DataView(checksum.buffer);
  checksumView.setUint32(0, lastSwap ^ mix, true);
  checksumView.setUint32(4, swapSum ^ mixSum, true);
  return checksum;
}

function toUpperHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function generateSecMsGecV2(): string {
  const sec = Math.floor((Date.now() + edgeClockOffsetMs) / 1000) + WIN_EPOCH;
  const rounded = sec - (sec % 300);
  const windowsTicks = `${rounded}0000000`;
  const message = new TextEncoder().encode(`${EDGE_COPYRIGHT}${windowsTicks}${TRUSTED_CLIENT_TOKEN}`);
  const digest = new Uint8Array(crypto.createHash('sha256').update(message).digest());
  return `${toUpperHex(cs64(message, digest))}-${toUpperHex(digest)}`;
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function encodeWsFrame(opcode: number, payloadBuf: Buffer): Buffer {
  const maskKey = crypto.randomBytes(4);
  const len = payloadBuf.length;
  let header: Buffer;

  if (len < 126) {
    header = Buffer.alloc(6);
    header[0] = 0x80 | opcode;
    header[1] = 0x80 | len;
    maskKey.copy(header, 2);
  } else if (len < 65536) {
    header = Buffer.alloc(8);
    header[0] = 0x80 | opcode;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
    maskKey.copy(header, 4);
  } else {
    header = Buffer.alloc(14);
    header[0] = 0x80 | opcode;
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(len), 2);
    maskKey.copy(header, 10);
  }

  const masked = Buffer.allocUnsafe(len);
  for (let i = 0; i < len; i += 1) {
    masked[i] = payloadBuf[i] ^ maskKey[i & 3];
  }
  return Buffer.concat([header, masked]);
}

function synthesizeEdgeOnce(text: string, lang: 'vi' | 'en', timeoutMs = 8000): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const voice = lang === 'en' ? 'en-US-JennyNeural' : 'vi-VN-HoaiMyNeural';
    const voiceLocale = lang === 'en' ? 'en-US' : 'vi-VN';
    const connId = crypto.randomUUID();
    const secMsGec = generateSecMsGecV2();
    const path =
      `/consumer/speech/synthesize/readaloud/edge/v1` +
      `?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}` +
      `&Sec-MS-GEC=${secMsGec}` +
      `&Sec-MS-GEC-Version=${SEC_MS_GEC_VERSION}` +
      `&ConnectionId=${connId}`;
    const wsKey = crypto.randomBytes(16).toString('base64');

    const socket = tls.connect({
      host: 'speech.platform.bing.com',
      port: 443,
      servername: 'speech.platform.bing.com',
    });

    let settled = false;
    let upgraded = false;
    let recvBuf = Buffer.alloc(0);
    let fragOpcode = 0;
    let fragParts: Buffer[] = [];
    const audioChunks: Buffer[] = [];

    const finish = (err: Error | null, result?: Buffer) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      if (err) reject(err);
      else resolve(result ?? Buffer.alloc(0));
    };

    const timer = setTimeout(() => {
      finish(new Error('Edge TTS timeout'));
    }, timeoutMs);

    socket.on('error', (err) => finish(err));

    socket.on('close', () => {
      if (!settled) {
        if (audioChunks.length > 0) finish(null, Buffer.concat(audioChunks));
        else finish(new Error('Edge TTS connection closed before audio completed'));
      }
    });

    socket.on('secureConnect', () => {
      const req = [
        `GET ${path} HTTP/1.1`,
        'Host: speech.platform.bing.com',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Key: ${wsKey}`,
        'Sec-WebSocket-Version: 13',
        'Pragma: no-cache',
        'Cache-Control: no-cache',
        'Origin: chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
        'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0',
        `Cookie: muid=${crypto.randomBytes(16).toString('hex').toUpperCase()};`,
        '',
        '',
      ].join('\r\n');
      socket.write(req);
    });

    const sendMessages = () => {
      const configMsg =
        'Content-Type:application/json; charset=utf-8\r\n' +
        'Path:speech.config\r\n\r\n' +
        JSON.stringify({
          context: {
            synthesis: {
              audio: {
                metadataoptions: {
                  sentenceBoundaryEnabled: 'false',
                  wordBoundaryEnabled: 'false',
                },
                outputFormat: 'audio-24khz-48kbitrate-mono-mp3',
              },
            },
          },
        });

      const reqId = crypto.randomBytes(16).toString('hex');
      const ssml =
        `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="${voiceLocale}">` +
        `<voice name="${voice}"><prosody pitch="+0Hz" rate="1" volume="100">${escapeXml(text)}</prosody></voice></speak>`;
      const ssmlMsg =
        `X-RequestId:${reqId}\r\n` +
        'Content-Type:application/ssml+xml\r\n' +
        'Path:ssml\r\n\r\n' +
        ssml;

      socket.write(encodeWsFrame(0x1, Buffer.from(configMsg, 'utf8')));
      socket.write(encodeWsFrame(0x1, Buffer.from(ssmlMsg, 'utf8')));
    };

    const handleMessage = (opcode: number, payload: Buffer) => {
      if (opcode === 0x1) {
        const str = payload.toString('utf8');
        if (str.includes('Path:turn.end')) {
          finish(null, Buffer.concat(audioChunks));
        }
      } else if (opcode === 0x2) {
        if (payload.length >= 2) {
          const headerLen = payload.readUInt16BE(0);
          if (2 + headerLen <= payload.length) {
            const headerStr = payload.subarray(2, 2 + headerLen).toString('utf8');
            if (headerStr.includes('Path:audio')) {
              const audioData = payload.subarray(2 + headerLen);
              if (audioData.length > 0) {
                audioChunks.push(Buffer.from(audioData));
              }
            }
          }
        }
      }
    };

    const parseFrames = () => {
      while (!settled && recvBuf.length >= 2) {
        const b0 = recvBuf[0];
        const b1 = recvBuf[1];
        const fin = (b0 & 0x80) !== 0;
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let payloadLen = b1 & 0x7f;
        let offset = 2;

        if (payloadLen === 126) {
          if (recvBuf.length < 4) return;
          payloadLen = recvBuf.readUInt16BE(2);
          offset = 4;
        } else if (payloadLen === 127) {
          if (recvBuf.length < 10) return;
          payloadLen = Number(recvBuf.readBigUInt64BE(2));
          offset = 10;
        }

        const maskLen = masked ? 4 : 0;
        if (recvBuf.length < offset + maskLen + payloadLen) return;

        let payload = recvBuf.subarray(offset + maskLen, offset + maskLen + payloadLen);
        if (masked) {
          const mask = recvBuf.subarray(offset, offset + 4);
          const unmasked = Buffer.allocUnsafe(payloadLen);
          for (let i = 0; i < payloadLen; i += 1) {
            unmasked[i] = payload[i] ^ mask[i & 3];
          }
          payload = unmasked;
        }

        recvBuf = recvBuf.subarray(offset + maskLen + payloadLen);

        if (opcode === 0x8) {
          if (audioChunks.length > 0) finish(null, Buffer.concat(audioChunks));
          else finish(new Error('Edge TTS closed without audio'));
          return;
        }
        if (opcode === 0x9) {
          socket.write(encodeWsFrame(0xa, payload));
          continue;
        }
        if (opcode === 0xa) {
          continue;
        }

        if (opcode !== 0x0) {
          if (fin) {
            handleMessage(opcode, payload);
          } else {
            fragOpcode = opcode;
            fragParts = [Buffer.from(payload)];
          }
        } else if (fragOpcode !== 0) {
          fragParts.push(Buffer.from(payload));
          if (fin) {
            const full = Buffer.concat(fragParts);
            const op = fragOpcode;
            fragOpcode = 0;
            fragParts = [];
            handleMessage(op, full);
          }
        }
      }
    };

    socket.on('data', (chunk: Buffer) => {
      if (settled) return;
      recvBuf = Buffer.concat([recvBuf, chunk]);

      if (!upgraded) {
        const headerEnd = recvBuf.indexOf('\r\n\r\n');
        if (headerEnd === -1) return;
        const headerText = recvBuf.subarray(0, headerEnd).toString('utf8');
        if (!headerText.startsWith('HTTP/1.1 101')) {
          const dateMatch = /^date:\s*(.+)$/im.exec(headerText);
          if (dateMatch) {
            const serverMs = Date.parse(dateMatch[1].trim());
            if (Number.isFinite(serverMs)) {
              edgeClockOffsetMs = serverMs - Date.now();
            }
          }
          finish(new Error(`Edge TTS upgrade failed: ${headerText.split('\r\n')[0]}`));
          return;
        }
        upgraded = true;
        recvBuf = recvBuf.subarray(headerEnd + 4);
        sendMessages();
      }

      parseFrames();
    });
  });
}

async function synthesizeEdgeNeural(text: string, lang: 'vi' | 'en'): Promise<Buffer | null> {
  try {
    const audio = await synthesizeEdgeOnce(text, lang, 8000);
    return audio.length > 100 ? audio : null;
  } catch (err) {
    // Retry once if server returned 403 and updated edgeClockOffsetMs
    if (err instanceof Error && err.message.includes('403')) {
      try {
        const retryAudio = await synthesizeEdgeOnce(text, lang, 8000);
        return retryAudio.length > 100 ? retryAudio : null;
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function synthesizeGoogleTranslate(text: string, lang: 'vi' | 'en'): Promise<Buffer | null> {
  const chunks = splitIntoTtsChunks(text, MAX_CHUNK_LENGTH);
  if (chunks.length === 0) return null;

  const buffers: Buffer[] = [];
  for (const chunk of chunks) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const url =
        `https://translate.google.com/translate_tts?ie=UTF-8` +
        `&tl=${encodeURIComponent(lang)}&client=tw-ob&q=${encodeURIComponent(chunk)}`;
      const res = await fetch(url, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
          Referer: 'https://translate.google.com/',
        },
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      if (arr.byteLength === 0) return null;
      buffers.push(Buffer.from(arr));
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  const combined = Buffer.concat(buffers);
  return combined.length > 100 ? combined : null;
}

async function handleTtsRequest(request: NextRequest, rawText: string, rawLang?: string) {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
  if (isRateLimited(ip)) {
    return NextResponse.json(
      { error: 'Quá giới hạn lượt đọc âm thanh. Hãy thử lại sau ít phút nhé.' },
      { status: 429 },
    );
  }

  const text = sanitizeTtsText(rawText);
  if (!text) {
    return NextResponse.json({ error: 'Nội dung cần đọc đang trống.' }, { status: 400 });
  }

  const lang: 'vi' | 'en' = rawLang === 'en' ? 'en' : 'vi';

  // Primary engine: Microsoft Edge Neural TTS
  let audio = await synthesizeEdgeNeural(text, lang);
  let engine = 'edge-neural';

  // Automatic fallback: Google Translate TTS (chunked <= 180 chars)
  if (!audio) {
    audio = await synthesizeGoogleTranslate(text, lang);
    engine = 'google-translate';
  }

  if (!audio) {
    return NextResponse.json(
      { error: 'Không thể tạo âm thanh đọc lúc này. Hãy thử lại sau nhé.' },
      { status: 502 },
    );
  }

  return new NextResponse(new Uint8Array(audio), {
    status: 200,
    headers: {
      'Content-Type': 'audio/mpeg',
      'Content-Length': String(audio.length),
      'Cache-Control': 'public, max-age=86400',
      'X-TTS-Engine': engine,
    },
  });
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const text = searchParams.get('text') ?? '';
  const lang = searchParams.get('lang') ?? 'vi';
  return handleTtsRequest(request, text, lang);
}

export async function POST(request: NextRequest) {
  let body: { text?: unknown; lang?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ.' }, { status: 400 });
  }

  if (typeof body.text !== 'string') {
    return NextResponse.json({ error: 'Thiếu trường text.' }, { status: 400 });
  }

  const lang = typeof body.lang === 'string' ? body.lang : 'vi';
  return handleTtsRequest(request, body.text, lang);
}
