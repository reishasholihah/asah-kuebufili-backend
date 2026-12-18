import crypto from 'crypto';
import express from 'express';
import { waitUntil } from '@vercel/functions';
import { supabase } from '../config/supabase.js';
import { normalizeWhatsapp } from '../utils/orderHelper.js';
import { sendError } from '../utils/response.js';

const router = express.Router();

const DEFAULT_AI_SERVICE_URL = 'https://kuebufili-ai.vercel.app';
const DEFAULT_CATALOG_URL = 'https://kuebufili.biz.id';
const DEFAULT_GRAPH_VERSION = 'v21.0';
const FASTAPI_TIMEOUT_MS = 10000; // Buffer di atas batas 5 detik internal FastAPI untuk cold start Vercel & jaringan
const FASTAPI_WARMUP_TIMEOUT_MS = 8000;
const META_SEND_TIMEOUT_MS = 5000;
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_MESSAGES = 10;
const MAX_AI_PRODUCTS = 50;
const MAX_TEXT_LENGTH = 1000;

const rateLimitStore = new Map();

function getCatalogUrl() {
  return (process.env.CATALOG_URL || DEFAULT_CATALOG_URL).trim().replace(/\/+$/, '');
}

function getAiServiceUrl() {
  const raw = process.env.AI_SERVICE_URL || process.env.FASTAPI_URL || DEFAULT_AI_SERVICE_URL;
  return raw.trim().replace(/\/+$/, '');
}

// Hapus spasi dan karakter arah/tak terlihat hasil copy-paste dari Meta Dashboard.
function cleanEnvValue(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '').trim();
}

function safeTimingEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// Verifikasi header X-Hub-Signature-256 Meta terhadap raw body request.
function verifyWebhookSignature(rawBody, signatureHeader, appSecret) {
  if (!appSecret || typeof signatureHeader !== 'string' || !rawBody) {
    return false;
  }

  if (!signatureHeader.startsWith('sha256=')) {
    return false;
  }

  const receivedHex = signatureHeader.slice('sha256='.length).trim();
  if (!/^[0-9a-f]{64}$/i.test(receivedHex)) {
    return false;
  }

  const expectedHex = crypto
    .createHmac('sha256', appSecret)
    .update(rawBody)
    .digest('hex');

  return crypto.timingSafeEqual(
    Buffer.from(expectedHex, 'hex'),
    Buffer.from(receivedHex, 'hex')
  );
}

// Rate limiter sliding-window per nomor WA (maks 10 pesan per menit).

function isRateLimited(waNumber) {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;

  if (rateLimitStore.size > 1000) {
    for (const [key, timestamps] of rateLimitStore.entries()) {
      const fresh = timestamps.filter((ts) => ts > windowStart);
      if (fresh.length === 0) {
        rateLimitStore.delete(key);
      } else {
        rateLimitStore.set(key, fresh);
      }
    }
  }

  const recent = (rateLimitStore.get(waNumber) || []).filter((ts) => ts > windowStart);
  if (recent.length >= RATE_LIMIT_MAX_MESSAGES) {
    rateLimitStore.set(waNumber, recent);
    return true;
  }

  recent.push(now);
  rateLimitStore.set(waNumber, recent);
  return false;
}

// Ekstrak daftar pesan masuk dari payload webhook Meta WhatsApp Cloud API.
function extractIncomingMessages(payload) {
  const messages = [];
  const entries = Array.isArray(payload?.entry) ? payload.entry : [];

  for (const entry of entries) {
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    for (const change of changes) {
      const value = change?.value;
      if (!Array.isArray(value?.messages)) continue;

      for (const msg of value.messages) {
        if (!msg?.id || !msg?.from) continue;
        messages.push({
          wamid: String(msg.id),
          waNumber: String(msg.from),
          type: String(msg.type || 'unknown'),
          text: msg.type === 'text' ? String(msg.text?.body || '') : ''
        });
      }
    }
  }

  return messages;
}

// Catat wamid ke tabel processed_messages secara atomik untuk mencegah balasan ganda.
async function markMessageProcessed(wamid) {
  const { error } = await supabase
    .from('processed_messages')
    .insert({ wamid });

  if (error) {
    if (error.code === '23505') {
      return 'duplicate';
    }
    console.error('[Webhook] processed_messages insert error:', error.message);
    return 'error';
  }

  return 'inserted';
}

async function fetchStoreSettings() {
  const { data, error } = await supabase
    .from('store_settings')
    .select('is_open, closed_message, pickup_note, seller_whatsapp')
    .eq('id', 1)
    .maybeSingle();

  if (error) {
    console.error('[Webhook] store_settings error:', error.message);
    return null;
  }

  return data;
}

async function fetchChatSession(waNumber) {
  const { data, error } = await supabase
    .from('chat_sessions')
    .select('wa_number, handoff_to_human, last_message_at')
    .eq('wa_number', waNumber)
    .maybeSingle();

  if (error) {
    console.error('[Webhook] chat_sessions select error:', error.message);
    return null;
  }

  return data;
}

async function upsertChatSession(waNumber, handoffToHuman, nowIso) {
  const { error } = await supabase
    .from('chat_sessions')
    .upsert(
      {
        wa_number: waNumber,
        handoff_to_human: handoffToHuman,
        last_message_at: nowIso
      },
      { onConflict: 'wa_number' }
    );

  if (error) {
    console.error('[Webhook] chat_sessions upsert error:', error.message);
  }
}

async function fetchCatalogProducts() {
  const { data, error } = await supabase
    .from('products')
    .select(`
      name,
      description,
      is_available,
      product_variants (
        flavor,
        pcs_per_box,
        price
      )
    `)
    .eq('is_available', true)
    .order('created_at', { ascending: true })
    .limit(MAX_AI_PRODUCTS);

  if (error) {
    console.error('[Webhook] products select error:', error.message);
    return [];
  }

  return (data || []).map((product) => ({
    name: product.name,
    description: product.description || '',
    is_available: Boolean(product.is_available),
    variants: (product.product_variants || []).map((v) => ({
      name: `${v.flavor} - ${v.pcs_per_box} pcs`,
      flavor: v.flavor,
      pcs_per_box: v.pcs_per_box,
      price: v.price
    }))
  }));
}

function buildFallbackReply(catalogUrl) {
  return (
    `Maaf Kak, sistem asisten sedang sibuk. ` +
    `Kakak bisa langsung lihat katalog dan pesan melalui ${catalogUrl}, ` +
    `atau ketik 2 untuk bicara dengan penjual.`
  );
}

// Bangunkan instance FastAPI saat sesi baru agar pesan berikutnya tidak terhambat cold start.
async function warmupAiService() {
  try {
    await fetch(`${getAiServiceUrl()}/health`, {
      method: 'GET',
      signal: AbortSignal.timeout(FASTAPI_WARMUP_TIMEOUT_MS)
    });
  } catch (err) {
    console.warn('[Webhook] Warm-up FastAPI /health gagal:', err.message);
  }
}

// Panggil layanan FastAPI POST /chat dengan batas waktu 5 detik dan balasan cadangan statis.
async function requestAiReply(text, storeSettings, catalogUrl) {
  const fallbackReply = buildFallbackReply(catalogUrl);
  const internalApiKey = process.env.INTERNAL_API_KEY;

  if (!internalApiKey) {
    console.error('[Webhook] INTERNAL_API_KEY belum diset');
    return fallbackReply;
  }

  const products = await fetchCatalogProducts();
  const sellerRaw = storeSettings?.seller_whatsapp || process.env.SELLER_WHATSAPP_NUMBER || '';
  // Jangan kirim nomor palsu ke AI; kosong jika owner belum mengisi seller_whatsapp di Dashboard Admin.
  const sellerWa = sellerRaw ? normalizeWhatsapp(sellerRaw) : '';

  const payload = {
    text: text.trim().slice(0, MAX_TEXT_LENGTH),
    store_info: {
      is_open: storeSettings ? Boolean(storeSettings.is_open) : true,
      closed_message: storeSettings?.closed_message || null,
      pickup_note: storeSettings?.pickup_note || null,
      seller_whatsapp: sellerWa,
      catalog_url: catalogUrl
    },
    products
  };

  try {
    const response = await fetch(`${getAiServiceUrl()}/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': internalApiKey
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(FASTAPI_TIMEOUT_MS)
    });

    if (!response.ok) {
      console.error(`[Webhook] FastAPI /chat HTTP ${response.status}`);
      return fallbackReply;
    }

    const result = await response.json();
    const reply = result?.data?.reply;

    if (!result?.success || typeof reply !== 'string' || !reply.trim()) {
      console.error('[Webhook] FastAPI /chat respons tidak valid');
      return fallbackReply;
    }

    const trimmedReply = reply.trim();
    if (!trimmedReply.toLowerCase().includes(catalogUrl.toLowerCase())) {
      return `${trimmedReply}\n\nKatalog & pemesanan: ${catalogUrl}`;
    }

    return trimmedReply;
  } catch (err) {
    console.error('[Webhook] FastAPI /chat gagal/timeout:', err.message);
    return fallbackReply;
  }
}

// Kirim balasan teks ke Meta WhatsApp Cloud API (skip dengan log jika kredensial belum ada).
async function sendWhatsAppText(to, body) {
  const token = cleanEnvValue(process.env.WHATSAPP_TOKEN);
  const phoneNumberId = cleanEnvValue(process.env.WHATSAPP_PHONE_NUMBER_ID).replace(/\D/g, '');

  if (!token || !phoneNumberId) {
    console.warn('[Webhook] WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID belum diset; skip kirim ke Meta');
    return { sent: false, reason: 'missing_credentials' };
  }

  const graphVersion = (process.env.WHATSAPP_GRAPH_VERSION || DEFAULT_GRAPH_VERSION).trim();
  const endpoint = `https://graph.facebook.com/${graphVersion}/${phoneNumberId}/messages`;

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to,
        type: 'text',
        text: { body }
      }),
      signal: AbortSignal.timeout(META_SEND_TIMEOUT_MS)
    });

    if (!response.ok) {
      const errBody = await response.text();
      console.error(`[Webhook] Meta Graph API HTTP ${response.status}:`, errBody);
      return { sent: false, reason: `http_${response.status}` };
    }

    return { sent: true };
  } catch (err) {
    console.error('[Webhook] Meta Graph API gagal:', err.message);
    return { sent: false, reason: 'network_error' };
  }
}

function isSessionNewOrExpired(session, nowMs) {
  if (!session || !session.last_message_at) return true;
  const lastMs = new Date(session.last_message_at).getTime();
  if (Number.isNaN(lastMs)) return true;
  return nowMs - lastMs > SESSION_TTL_MS;
}

// Proses satu pesan masuk sesuai alur sesi, handoff, non-teks, dan FastAPI AI.
export async function processIncomingMessage(message) {
  const { wamid, waNumber, type, text } = message;

  const dedupStatus = await markMessageProcessed(wamid);
  if (dedupStatus === 'duplicate') {
    return { action: 'skipped_duplicate' };
  }

  if (isRateLimited(waNumber)) {
    return { action: 'skipped_rate_limited' };
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const [session, storeSettings] = await Promise.all([
    fetchChatSession(waNumber),
    fetchStoreSettings()
  ]);

  const newOrExpired = isSessionNewOrExpired(session, nowMs);

  // Jika masih dalam masa handoff 24 jam, bot berhenti membalas agar penjual yang melayani
  if (session && !newOrExpired && session.handoff_to_human) {
    return { action: 'skipped_handoff' };
  }

  const catalogUrl = getCatalogUrl();
  const sellerRaw = storeSettings?.seller_whatsapp || process.env.SELLER_WHATSAPP_NUMBER || '';
  const sellerWa = sellerRaw ? normalizeWhatsapp(sellerRaw) : '';
  const trimmedText = type === 'text' ? text.trim() : '';

  let replyText;
  let shouldWarmupAi = false;

  if (type === 'text' && trimmedText === '2') {
    await upsertChatSession(waNumber, true, nowIso);
    replyText = sellerWa
      ? `Baik Kak, silakan lanjut chat langsung dengan penjual kami lewat link berikut: https://wa.me/${sellerWa}\n\nAsisten otomatis dijeda sementara untuk percakapan ini.`
      : `Baik Kak, silakan hubungi penjual kami secara langsung. Asisten otomatis dijeda sementara untuk percakapan ini.`;
  } else if (newOrExpired) {
    await upsertChatSession(waNumber, false, nowIso);
    shouldWarmupAi = true;
    replyText =
      `Halo Kak! Selamat datang di Kue Bu Fili.\n` +
      `Silakan lihat daftar menu, harga, dan pesan langsung lewat katalog kami: ${catalogUrl}\n\n` +
      `Ketik 2 untuk bicara dengan penjual.`;
  } else if (type !== 'text' || !trimmedText) {
    await upsertChatSession(waNumber, false, nowIso);
    replyText =
      `Maaf Kak, asisten otomatis hanya melayani informasi katalog dan pertanyaan umum berupa teks.\n` +
      `Ketik 2 untuk bicara dengan penjual.`;
  } else {
    await upsertChatSession(waNumber, false, nowIso);
    replyText = await requestAiReply(trimmedText, storeSettings, catalogUrl);
  }

  const [delivery] = await Promise.all([
    sendWhatsAppText(waNumber, replyText),
    shouldWarmupAi ? warmupAiService() : Promise.resolve()
  ]);
  return { action: 'replied', reply: replyText, delivery };
}

async function processWebhookMessages(messages) {
  for (const message of messages) {
    try {
      await processIncomingMessage(message);
    } catch (err) {
      console.error('[Webhook] Gagal memproses pesan:', err);
    }
  }
}

// Verifikasi webhook Meta WhatsApp
router.get('/whatsapp', (req, res) => {
  const verifyToken = cleanEnvValue(process.env.WHATSAPP_VERIFY_TOKEN);
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (
    verifyToken &&
    mode === 'subscribe' &&
    safeTimingEqual(String(token || ''), verifyToken)
  ) {
    return res.status(200).type('text/plain').send(String(challenge ?? ''));
  }

  return res.sendStatus(403);
});

// Cek apakah runtime Vercel menyediakan waitUntil (proses latar tetap jalan setelah respons dikirim).
function hasVercelWaitUntil() {
  try {
    const ctx = globalThis[Symbol.for('@vercel/request-context')]?.get?.();
    return typeof ctx?.waitUntil === 'function';
  } catch {
    return false;
  }
}

// Penerima pesan masuk Meta WhatsApp
router.post('/whatsapp', async (req, res) => {
  const appSecret = cleanEnvValue(process.env.WHATSAPP_APP_SECRET);
  if (!appSecret) {
    console.error('[Webhook] WHATSAPP_APP_SECRET belum diset');
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Konfigurasi webhook belum lengkap');
  }

  const signatureHeader = req.get('x-hub-signature-256');
  if (!verifyWebhookSignature(req.rawBody, signatureHeader, appSecret)) {
    return sendError(res, 401, 'UNAUTHORIZED', 'Signature webhook tidak valid');
  }

  const messages = extractIncomingMessages(req.body);

  if (messages.length === 0) {
    return res.status(200).type('text/plain').send('EVENT_RECEIVED');
  }

  // Di Vercel: balas 200 cepat lalu lanjutkan di latar lewat waitUntil.
  // Jika waitUntil tidak tersedia (lokal/non-Vercel), proses dulu agar tidak terputus; duplikat dicegah lewat wamid.
  if (hasVercelWaitUntil()) {
    res.status(200).type('text/plain').send('EVENT_RECEIVED');
    waitUntil(processWebhookMessages(messages));
    return undefined;
  }

  await processWebhookMessages(messages);
  return res.status(200).type('text/plain').send('EVENT_RECEIVED');
});

export default router;
