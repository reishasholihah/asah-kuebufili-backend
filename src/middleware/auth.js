import jwt from 'jsonwebtoken';
import { supabase } from '../config/supabase.js';
import { sendError } from '../utils/response.js';

export async function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization;

  if (typeof authHeader !== 'string') {
    return sendError(res, 401, 'UNAUTHORIZED', 'Token tidak ditemukan atau format tidak valid');
  }

  const match = authHeader.trim().match(/^Bearer\s+(\S+)$/i);
  if (!match) {
    return sendError(res, 401, 'UNAUTHORIZED', 'Token tidak ditemukan atau format tidak valid');
  }

  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Konfigurasi autentikasi server belum lengkap');
  }

  const token = match[1];

  let decoded;
  try {
    decoded = jwt.verify(token, jwtSecret);
  } catch {
    return sendError(res, 401, 'UNAUTHORIZED', 'Token tidak valid atau sudah kedaluwarsa');
  }

  if (!decoded || decoded.role !== 'admin' || (!decoded.sub && !decoded.username)) {
    return sendError(res, 401, 'UNAUTHORIZED', 'Token tidak valid atau sudah kedaluwarsa');
  }

  try {
    let query = supabase
      .from('admins')
      .select('id, username, password_changed_at');

    if (decoded.sub) {
      query = query.eq('id', decoded.sub);
    } else {
      query = query.eq('username', decoded.username);
    }

    const { data: admin, error } = await query.maybeSingle();

    if (error) {
      console.error('[authMiddleware] dbError:', error.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }

    if (!admin) {
      return sendError(res, 401, 'UNAUTHORIZED', 'Token tidak valid atau sudah kedaluwarsa');
    }

    if (admin.password_changed_at) {
      const changedAtMs = new Date(admin.password_changed_at).getTime();
      const tokenIssuedAtMs =
        typeof decoded.iat_ms === 'number'
          ? decoded.iat_ms
          : typeof decoded.iat === 'number'
            ? decoded.iat * 1000
            : 0;

      if (!Number.isNaN(changedAtMs) && tokenIssuedAtMs < changedAtMs) {
        return sendError(
          res,
          401,
          'UNAUTHORIZED',
          'Sesi telah berakhir karena kata sandi berubah, silakan login kembali'
        );
      }
    }

    req.admin = {
      id: admin.id,
      username: admin.username,
      role: 'admin'
    };

    return next();
  } catch (err) {
    console.error('[authMiddleware] unexpectedError:', err);
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
  }
}

export default authMiddleware;