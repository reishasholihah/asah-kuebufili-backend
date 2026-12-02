import jwt from 'jsonwebtoken';
import { sendError } from '../utils/response.js';

export function authMiddleware(req, res, next) {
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

  try {
    const decoded = jwt.verify(token, jwtSecret);
    if (!decoded || decoded.role !== 'admin') {
      return sendError(res, 401, 'UNAUTHORIZED', 'Token tidak valid atau sudah kedaluwarsa');
    }
    req.admin = decoded;
    return next();
  } catch {
    return sendError(res, 401, 'UNAUTHORIZED', 'Token tidak valid atau sudah kedaluwarsa');
  }
}

export default authMiddleware;