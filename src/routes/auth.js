import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { supabase } from '../config/supabase.js';
import authMiddleware from '../middleware/auth.js';
import {
  BCRYPT_ROUNDS,
  JWT_EXPIRES_IN_SECONDS,
  TOTAL_RECOVERY_CODES,
  DUMMY_PASSWORD_HASH,
  loginLimiter,
  resetPasswordLimiter,
  changePasswordSchema,
  generateRecoveryCodesSchema,
  resetPasswordSchema,
  normalizeRecoveryCode,
  hashRecoveryCode,
  generateRecoveryCodeBatch
} from '../utils/authHelper.js';
import { isEmailConfigured, sendRecoveryCodesEmail } from '../utils/emailHelper.js';
import { sendSuccess, sendError } from '../utils/response.js';

const router = express.Router();

// Login Endpoint dan pakai rate limiter
router.post('/login', loginLimiter, async (req, res) => {
  try {
    const { username, password } = req.body || {};

    if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
      return sendError(res, 401, 'UNAUTHORIZED', 'Username atau kata sandi salah');
    }

    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Konfigurasi autentikasi server belum lengkap');
    }

    const { data: admin, error } = await supabase
      .from('admins')
      .select('id, username, password_hash')
      .eq('username', username.trim())
      .maybeSingle();

    if (error) {
      console.error('[POST /auth/login] dbError:', error.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }

    const isPasswordMatch = await bcrypt.compare(
      password,
      admin ? admin.password_hash : DUMMY_PASSWORD_HASH
    );

    if (!admin || !isPasswordMatch) {
      return sendError(res, 401, 'UNAUTHORIZED', 'Username atau kata sandi salah');
    }

    const token = jwt.sign(
      {
        sub: admin.id,
        username: admin.username,
        role: 'admin',
        iat_ms: Date.now()
      },
      jwtSecret,
      { expiresIn: JWT_EXPIRES_IN_SECONDS }
    );

    return sendSuccess(res, 200, 'Login berhasil', {
      token,
      expires_in: JWT_EXPIRES_IN_SECONDS
    });
  } catch (err) {
    console.error('[POST /auth/login] unexpectedError:', err);
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
  }
});

// change password endpoint pakai authmiddleware
router.post('/change-password', authMiddleware, async (req, res) => {
  try {
    const { error: validationError, value } = changePasswordSchema.validate(req.body, {
      abortEarly: false
    });
    if (validationError) {
      const details = validationError.details.map((d) => d.message);
      return sendError(res, 400, 'VALIDATION_ERROR', 'Data ganti kata sandi tidak valid', details);
    }

    const { current_password: currentPassword, new_password: newPassword } = value;

    if (currentPassword === newPassword) {
      return sendError(
        res,
        400,
        'VALIDATION_ERROR',
        'Kata sandi baru tidak boleh sama dengan kata sandi saat ini'
      );
    }

    const { data: admin, error: fetchError } = await supabase
      .from('admins')
      .select('id, password_hash')
      .eq('id', req.admin.id)
      .maybeSingle();

    if (fetchError || !admin) {
      console.error('[POST /auth/change-password] fetchError:', fetchError?.message || 'Admin tidak ditemukan');
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }

    const isCurrentValid = await bcrypt.compare(currentPassword, admin.password_hash);
    if (!isCurrentValid) {
      return sendError(res, 401, 'UNAUTHORIZED', 'Kata sandi saat ini salah');
    }

    const newPasswordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    const nowIso = new Date().toISOString();

    const { error: updateError } = await supabase
      .from('admins')
      .update({
        password_hash: newPasswordHash,
        password_changed_at: nowIso,
        updated_at: nowIso
      })
      .eq('id', admin.id);

    if (updateError) {
      console.error('[POST /auth/change-password] updateError:', updateError.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }

    return sendSuccess(res, 200, 'Kata sandi berhasil diperbarui', {
      password_changed_at: nowIso
    });
  } catch (err) {
    console.error('[POST /auth/change-password] unexpectedError:', err);
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
  }
});

// generate recovery code endpoint pakai authmiddleware
router.post('/recovery-codes/generate', authMiddleware, async (req, res) => {
  try {
    const { error: validationError, value } = generateRecoveryCodesSchema.validate(req.body, {
      abortEarly: false
    });
    if (validationError) {
      const details = validationError.details.map((d) => d.message);
      return sendError(res, 400, 'VALIDATION_ERROR', 'Data permintaan recovery codes tidak valid', details);
    }

    const currentPassword = value.current_password;
    const email = value.email ? value.email.trim() : null;

    if (email && !isEmailConfigured()) {
      return sendError(
        res,
        500,
        'INTERNAL_SERVER_ERROR',
        'Konfigurasi pengiriman email server belum lengkap'
      );
    }

    const { data: admin, error: fetchError } = await supabase
      .from('admins')
      .select('id, username, password_hash')
      .eq('id', req.admin.id)
      .maybeSingle();

    if (fetchError || !admin) {
      console.error('[POST /auth/recovery-codes/generate] fetchError:', fetchError?.message || 'Admin tidak ditemukan');
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }

    const isCurrentValid = await bcrypt.compare(currentPassword, admin.password_hash);
    if (!isCurrentValid) {
      return sendError(res, 401, 'UNAUTHORIZED', 'Kata sandi saat ini salah');
    }

    const recoveryCodes = generateRecoveryCodeBatch(TOTAL_RECOVERY_CODES);
    const rowsToInsert = recoveryCodes.map((code) => ({
      admin_id: admin.id,
      code_hash: hashRecoveryCode(code)
    }));

    const { error: deleteError } = await supabase
      .from('admin_recovery_codes')
      .delete()
      .eq('admin_id', admin.id);

    if (deleteError) {
      console.error('[POST /auth/recovery-codes/generate] deleteError:', deleteError.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }

    const { error: insertError } = await supabase
      .from('admin_recovery_codes')
      .insert(rowsToInsert);

    if (insertError) {
      console.error('[POST /auth/recovery-codes/generate] insertError:', insertError.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }

    if (email) {
      try {
        await sendRecoveryCodesEmail({
          to: email,
          username: admin.username,
          recoveryCodes
        });

        return sendSuccess(res, 200, 'Recovery codes berhasil dibuat dan dikirim ke email', {
          recovery_codes: recoveryCodes,
          total_codes: TOTAL_RECOVERY_CODES,
          email_sent: true
        });
      } catch (emailErr) {
        console.error('[POST /auth/recovery-codes/generate] emailError:', emailErr.message);
        return sendSuccess(
          res,
          200,
          'Recovery codes berhasil dibuat, namun gagal dikirim ke email. Simpan kode ini secara manual',
          {
            recovery_codes: recoveryCodes,
            total_codes: TOTAL_RECOVERY_CODES,
            email_sent: false
          }
        );
      }
    }

    return sendSuccess(
      res,
      200,
      'Recovery codes berhasil dibuat. Simpan kode ini karena hanya ditampilkan satu kali',
      {
        recovery_codes: recoveryCodes,
        total_codes: TOTAL_RECOVERY_CODES,
        email_sent: false
      }
    );
  } catch (err) {
    console.error('[POST /auth/recovery-codes/generate] unexpectedError:', err);
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
  }
});

// pakai authmiddleware, hitung jumlah recovery code yang tersisa
router.get('/recovery-codes/status', authMiddleware, async (req, res) => {
  try {
    const { count, error } = await supabase
      .from('admin_recovery_codes')
      .select('id', { count: 'exact', head: true })
      .eq('admin_id', req.admin.id);

    if (error) {
      console.error('[GET /auth/recovery-codes/status] dbError:', error.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }

    return sendSuccess(res, 200, 'Status recovery codes berhasil diambil', {
      remaining_codes: count ?? 0,
      total_codes: TOTAL_RECOVERY_CODES
    });
  } catch (err) {
    console.error('[GET /auth/recovery-codes/status] unexpectedError:', err);
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
  }
});

// Endpoint publik reset password, pakai resetPasswordLimiter
router.post('/reset-password', resetPasswordLimiter, async (req, res) => {
  try {
    const { error: validationError, value } = resetPasswordSchema.validate(req.body, {
      abortEarly: false
    });
    if (validationError) {
      const details = validationError.details.map((d) => d.message);
      return sendError(res, 400, 'VALIDATION_ERROR', 'Data reset kata sandi tidak valid', details);
    }

    const { username, recovery_code: recoveryCode, new_password: newPassword } = value;
    const normalizedCode = normalizeRecoveryCode(recoveryCode);

    const { data: admin, error: adminError } = await supabase
      .from('admins')
      .select('id')
      .eq('username', username)
      .maybeSingle();

    if (adminError) {
      console.error('[POST /auth/reset-password] adminError:', adminError.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }

    const newPasswordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);

    if (!admin || normalizedCode.length !== 8) {
      return sendError(res, 401, 'UNAUTHORIZED', 'Username atau recovery code tidak valid');
    }

    const codeHash = hashRecoveryCode(normalizedCode);

    const { data: consumedCodes, error: consumeError } = await supabase
      .from('admin_recovery_codes')
      .delete()
      .eq('admin_id', admin.id)
      .eq('code_hash', codeHash)
      .select('id');

    if (consumeError) {
      console.error('[POST /auth/reset-password] consumeError:', consumeError.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }

    if (!consumedCodes || consumedCodes.length === 0) {
      return sendError(res, 401, 'UNAUTHORIZED', 'Username atau recovery code tidak valid');
    }

    const nowIso = new Date().toISOString();

    const { error: updateError } = await supabase
      .from('admins')
      .update({
        password_hash: newPasswordHash,
        password_changed_at: nowIso,
        updated_at: nowIso
      })
      .eq('id', admin.id);

    if (updateError) {
      console.error('[POST /auth/reset-password] updateError:', updateError.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }

    const { count: remainingCount } = await supabase
      .from('admin_recovery_codes')
      .select('id', { count: 'exact', head: true })
      .eq('admin_id', admin.id);

    return sendSuccess(res, 200, 'Kata sandi berhasil direset. Silakan login dengan kata sandi baru', {
      remaining_codes: remainingCount ?? 0,
      total_codes: TOTAL_RECOVERY_CODES
    });
  } catch (err) {
    console.error('[POST /auth/reset-password] unexpectedError:', err);
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
  }
});

export default router;
