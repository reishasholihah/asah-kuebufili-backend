import crypto from 'crypto';
import express from 'express';
import {
  DEFAULT_RETENTION_DAYS,
  cleanupExpiredPaymentProofs
} from '../utils/paymentProofHelper.js';
import { sendSuccess, sendError } from '../utils/response.js';

const router = express.Router();

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// Izinkan eksekusi oleh Vercel Cron (Bearer CRON_SECRET) atau pemicu internal (X-API-Key INTERNAL_API_KEY).
function authorizeInternalRequest(req, res, next) {
  const cronSecret = process.env.CRON_SECRET;
  const internalKey = process.env.INTERNAL_API_KEY;

  if (!cronSecret && !internalKey) {
    console.error('[Internal] CRON_SECRET dan INTERNAL_API_KEY belum dikonfigurasi');
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Konfigurasi internal server belum lengkap');
  }

  const authHeader = req.get('authorization') || '';
  const bearerMatch = authHeader.trim().match(/^Bearer\s+(\S+)$/i);
  const bearerToken = bearerMatch ? bearerMatch[1] : '';
  const apiKeyHeader = (req.get('x-api-key') || '').trim();

  const isCronAuthorized = Boolean(cronSecret && bearerToken && safeEqual(bearerToken, cronSecret));
  const isKeyAuthorized = Boolean(internalKey && apiKeyHeader && safeEqual(apiKeyHeader, internalKey));

  if (!isCronAuthorized && !isKeyAuthorized) {
    return sendError(res, 401, 'UNAUTHORIZED', 'Kredensial internal tidak valid atau tidak ditemukan');
  }

  return next();
}

async function handleCleanupProofs(_req, res) {
  try {
    const summary = await cleanupExpiredPaymentProofs({
      retentionDays: DEFAULT_RETENTION_DAYS
    });
    return sendSuccess(res, 200, 'Pembersihan bukti pembayaran lama selesai', summary);
  } catch (err) {
    console.error('[Internal cleanup-proofs] error:', err.message);
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Gagal membersihkan bukti pembayaran lama');
  }
}

router.get('/cleanup-proofs', authorizeInternalRequest, handleCleanupProofs);
router.post('/cleanup-proofs', authorizeInternalRequest, handleCleanupProofs);

export default router;
