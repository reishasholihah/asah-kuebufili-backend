import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import Joi from 'joi';
import { rateLimit } from 'express-rate-limit';
import { sendError } from './response.js';

export const BCRYPT_ROUNDS = 10;
export const JWT_EXPIRES_IN_SECONDS = 86400;
export const TOTAL_RECOVERY_CODES = 8;

const RECOVERY_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

export const DUMMY_PASSWORD_HASH = bcrypt.hashSync('dummy_anti_timing_placeholder', BCRYPT_ROUNDS);

// Konstanta konfigurasi, pembatas request login dan reset password, validasi input JOI, utility buat/hash recovery code

// Pembatas request login
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) =>
    sendError(
      res,
      429,
      'TOO_MANY_REQUESTS',
      'Terlalu banyak percobaan login, silakan coba lagi setelah 15 menit'
    )
});

// Pembatas request reset password
export const resetPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) =>
    sendError(
      res,
      429,
      'TOO_MANY_REQUESTS',
      'Terlalu banyak percobaan reset kata sandi, silakan coba lagi setelah 15 menit'
    )
});

// Validasi schema untuk ganti password
export const changePasswordSchema = Joi.object({
  current_password: Joi.string().min(1).max(128).required(),
  new_password: Joi.string().min(8).max(72).required()
}).required();

export const generateRecoveryCodesSchema = Joi.object({
  current_password: Joi.string().min(1).max(128).required(),
  email: Joi.string().trim().email().allow('', null).optional()
}).required();

export const resetPasswordSchema = Joi.object({
  username: Joi.string().trim().min(1).max(100).required(),
  recovery_code: Joi.string().trim().min(1).max(32).required(),
  new_password: Joi.string().min(8).max(72).required()
}).required();

// Utility untuk recovery code
export function normalizeRecoveryCode(code) {
  return String(code).replace(/[\s-]+/g, '').toUpperCase();
}

export function hashRecoveryCode(code) {
  return crypto.createHash('sha256').update(normalizeRecoveryCode(code)).digest('hex');
}

// Helper buat satu recovery code
function createSingleRecoveryCode() {
  let raw = '';
  for (let i = 0; i < 8; i += 1) {
    const idx = crypto.randomInt(0, RECOVERY_CODE_ALPHABET.length);
    raw += RECOVERY_CODE_ALPHABET[idx];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

// Helper buat banyak recovery code agar tidak ada yang kembar
export function generateRecoveryCodeBatch(count = TOTAL_RECOVERY_CODES) {
  const uniqueCodes = new Set();
  while (uniqueCodes.size < count) {
    uniqueCodes.add(createSingleRecoveryCode());
  }
  return Array.from(uniqueCodes);
}
