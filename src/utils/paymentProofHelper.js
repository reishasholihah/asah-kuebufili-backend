import sharp from 'sharp';
import { supabase } from '../config/supabase.js';

export const NON_FILE_PROOF_PATHS = new Set(['historical-import', 'archived']);
export const DEFAULT_RETENTION_DAYS = 90;

const MAX_IMAGE_WIDTH = 1200;
const MAX_IMAGE_HEIGHT = 1600;
const JPEG_QUALITY = 75;
const CLEANUP_BATCH_SIZE = 200;
const MAX_CLEANUP_BATCHES = 10;

// Cek apakah path bukti bayar menunjuk file nyata di Supabase Storage (bukan penanda historis/arsip).
export function isStoredPaymentProofPath(filePath) {
  return Boolean(filePath && !NON_FILE_PROOF_PATHS.has(filePath));
}

/**
 * Kompres & resize gambar bukti bayar agar ukuran di Supabase Storage tetap hemat (~100-200 KB).
 * Mengembalikan buffer asli jika ukuran asli sudah lebih kecil atau kompresi gagal.
 */
export async function compressPaymentProofImage(file) {
  const fallback = {
    buffer: file.buffer,
    ext: file.detectedExt || 'jpg',
    contentType: file.detectedMimeType || file.mimetype,
    compressed: false,
    originalSize: file.buffer.length,
    finalSize: file.buffer.length
  };

  try {
    const compressedBuffer = await sharp(file.buffer)
      .rotate()
      .resize({
        width: MAX_IMAGE_WIDTH,
        height: MAX_IMAGE_HEIGHT,
        fit: 'inside',
        withoutEnlargement: true
      })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: JPEG_QUALITY, mozjpeg: true })
      .toBuffer();

    if (!compressedBuffer?.length || compressedBuffer.length >= file.buffer.length) {
      return fallback;
    }

    return {
      buffer: compressedBuffer,
      ext: 'jpg',
      contentType: 'image/jpeg',
      compressed: true,
      originalSize: file.buffer.length,
      finalSize: compressedBuffer.length
    };
  } catch (err) {
    console.warn('[paymentProofHelper] Kompresi dilewati, memakai file asli:', err.message);
    return fallback;
  }
}

/**
 * Kompres dan unggah bukti bayar ke bucket private 'payment-proofs'.
 */
export async function uploadPaymentProofToStorage(orderCode, file) {
  const prepared = await compressPaymentProofImage(file);
  const filePath = `${orderCode}-${Date.now()}.${prepared.ext}`;

  const { error } = await supabase.storage
    .from('payment-proofs')
    .upload(filePath, prepared.buffer, {
      contentType: prepared.contentType,
      upsert: false
    });

  return {
    filePath,
    prepared,
    error
  };
}

/**
 * Hapus file bukti bayar lama (> retentionDays) untuk pesanan SELESAI / DIBATALKAN,
 * lalu tandai payment_proof_path sebagai 'archived' agar data order dan analytics tetap utuh.
 */
export async function cleanupExpiredPaymentProofs({ retentionDays = DEFAULT_RETENTION_DAYS } = {}) {
  const cutoffIso = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString();
  let archivedCount = 0;
  let deletedFilesCount = 0;

  for (let batch = 0; batch < MAX_CLEANUP_BATCHES; batch++) {
    const { data: rows, error: selectError } = await supabase
      .from('orders')
      .select('id, payment_proof_path')
      .in('status', ['SELESAI', 'DIBATALKAN'])
      .lt('updated_at', cutoffIso)
      .not('payment_proof_path', 'is', null)
      .neq('payment_proof_path', 'historical-import')
      .neq('payment_proof_path', 'archived')
      .order('updated_at', { ascending: true })
      .limit(CLEANUP_BATCH_SIZE);

    if (selectError) {
      throw new Error(`Gagal membaca daftar bukti kedaluwarsa: ${selectError.message}`);
    }

    if (!rows || rows.length === 0) {
      break;
    }

    const filePaths = rows.map((row) => row.payment_proof_path).filter(isStoredPaymentProofPath);
    if (filePaths.length > 0) {
      const { error: storageError } = await supabase.storage
        .from('payment-proofs')
        .remove(filePaths);

      if (storageError) {
        throw new Error(`Gagal menghapus file bukti di Storage: ${storageError.message}`);
      }
      deletedFilesCount += filePaths.length;
    }

    const orderIds = rows.map((row) => row.id);
    const { error: updateError } = await supabase
      .from('orders')
      .update({ payment_proof_path: 'archived' })
      .in('id', orderIds);

    if (updateError) {
      throw new Error(`Gagal menandai payment_proof_path archived: ${updateError.message}`);
    }

    archivedCount += rows.length;

    if (rows.length < CLEANUP_BATCH_SIZE) {
      break;
    }
  }

  return {
    retention_days: retentionDays,
    cutoff_iso: cutoffIso,
    archived_count: archivedCount,
    deleted_files_count: deletedFilesCount
  };
}
