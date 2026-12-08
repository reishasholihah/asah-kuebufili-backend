import multer from 'multer';
import { sendError } from '../utils/response.js';

const MAX_FILE_SIZE = 5 * 1024 * 1024; // Maksimal 5 MB
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const EXT_TO_MIME = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp'
};

/**
 * Deteksi tipe gambar asli berdasarkan magic bytes agar tidak bergantung pada header mimetype.
 */
export function detectImageExtension(buffer) {
  if (!Buffer.isBuffer(buffer)) return null;

  // JPEG: FF D8 FF
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'webp';
  }

  return null;
}

const storage = multer.memoryStorage();

const fileFilter = (req, file, cb) => {
  if (ALLOWED_MIME_TYPES.has(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('INVALID_FILE_TYPE'), false);
  }
};

const upload = multer({
  storage,
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter
});

// Wrapper agar error multer dan validasi isi file tetap mengikuti format JSON standar
export function uploadSingleImage(fieldName) {
  return (req, res, next) => {
    upload.single(fieldName)(req, res, (err) => {
      if (err) {
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            return sendError(res, 400, 'FILE_TOO_LARGE', 'Ukuran file maksimal 5 MB');
          }
          if (err.code === 'LIMIT_UNEXPECTED_FILE') {
            return sendError(res, 400, 'UPLOAD_ERROR', `Field upload tidak valid, gunakan field '${fieldName}'`);
          }
          return sendError(res, 400, 'UPLOAD_ERROR', 'Gagal memproses file yang diunggah');
        }
        if (err.message === 'INVALID_FILE_TYPE') {
          return sendError(res, 400, 'INVALID_FILE_TYPE', 'Format file harus JPG, PNG, atau WEBP');
        }
        console.error('[uploadSingleImage] unexpected error:', err.message);
        return sendError(res, 400, 'UPLOAD_ERROR', 'Gagal mengunggah file');
      }

      if (req.file) {
        if (!req.file.size || !req.file.buffer?.length) {
          return sendError(res, 400, 'VALIDATION_ERROR', 'File yang diunggah tidak boleh kosong');
        }

        const detectedExt = detectImageExtension(req.file.buffer);
        if (!detectedExt) {
          return sendError(res, 400, 'INVALID_FILE_TYPE', 'Format file harus JPG, PNG, atau WEBP yang valid');
        }

        req.file.detectedExt = detectedExt;
        req.file.detectedMimeType = EXT_TO_MIME[detectedExt];
      }

      next();
    });
  };
}
