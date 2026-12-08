import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { sendSuccess, sendError } from '../utils/response.js';

const router = express.Router();

router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body || {};

    if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
      return sendError(res, 401, 'UNAUTHORIZED', 'Username atau kata sandi salah');
    }

    const adminUsername = process.env.ADMIN_USERNAME;
    const adminPasswordHash = process.env.ADMIN_PASSWORD_HASH;
    const jwtSecret = process.env.JWT_SECRET;

    if (!adminUsername || !adminPasswordHash || !jwtSecret) {
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Konfigurasi autentikasi server belum lengkap');
    }

    const isUsernameMatch = username === adminUsername;
    const isPasswordMatch = await bcrypt.compare(password, adminPasswordHash);

    if (!isUsernameMatch || !isPasswordMatch) {
      return sendError(res, 401, 'UNAUTHORIZED', 'Username atau kata sandi salah');
    }

    const expiresIn = 86400; // 24 jam dalam detik
    const token = jwt.sign(
      { username: adminUsername, role: 'admin' },
      jwtSecret,
      { expiresIn }
    );

    return sendSuccess(res, 200, 'Login berhasil', {
      token,
      expires_in: expiresIn,
    });
  } catch (err) {
    console.error('[POST /auth/login] unexpectedError:', err);
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
  }
});

export default router;