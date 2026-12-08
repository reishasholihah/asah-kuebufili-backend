import crypto from 'node:crypto';
import { sendError } from '../utils/response.js';

// Validasi header X-API-Key untuk komunikasi internal antar layanan (FastAPI / Streamlit).
export function apiKeyMiddleware(req, res, next) {
  const expectedKey = process.env.INTERNAL_API_KEY;
  if (!expectedKey) {
    return sendError(
      res,
      500,
      'INTERNAL_SERVER_ERROR',
      'Konfigurasi API key internal server belum lengkap'
    );
  }

  const providedKey = req.headers['x-api-key'];
  if (typeof providedKey !== 'string' || !providedKey) {
    return sendError(res, 401, 'UNAUTHORIZED', 'API key salah atau tidak ditemukan');
  }

  const expectedBuf = Buffer.from(expectedKey, 'utf8');
  const providedBuf = Buffer.from(providedKey, 'utf8');

  if (
    expectedBuf.length !== providedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, providedBuf)
  ) {
    return sendError(res, 401, 'UNAUTHORIZED', 'API key salah atau tidak ditemukan');
  }

  return next();
}

export default apiKeyMiddleware;
