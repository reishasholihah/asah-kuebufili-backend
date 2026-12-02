import express from 'express';
import Joi from 'joi';
import { supabase } from '../config/supabase.js';
import authMiddleware from '../middleware/auth.js';
import { uploadSingleImage } from '../middleware/upload.js';
import { sendSuccess, sendError } from '../utils/response.js';
import { normalizeWhatsapp } from '../utils/orderHelper.js';
import { formatStoreSettings } from '../utils/storeHelper.js';

const router = express.Router();

router.use(authMiddleware);

const NULLABLE_TEXT_FIELDS = [
  'closed_message',
  'pickup_note',
  'bank_name',
  'account_number',
  'account_name',
  'seller_whatsapp'
];

const updateStoreSettingsSchema = Joi.object({
  is_open: Joi.boolean().strict(),
  closed_message: Joi.string().trim().max(500).allow('', null),
  pickup_note: Joi.string().trim().max(1000).allow('', null),
  bank_name: Joi.string().trim().max(100).allow('', null),
  account_number: Joi.string().trim().max(50).allow('', null),
  account_name: Joi.string().trim().max(100).allow('', null),
  seller_whatsapp: Joi.string()
    .trim()
    .pattern(/^(\+628|628|08)[0-9]{7,12}$/)
    .allow('', null)
})
  .min(1)
  .required();

// Ubah pengaturan toko secara parsial
router.patch('/settings', async (req, res) => {
  try {
    const { error: validationError, value } = updateStoreSettingsSchema.validate(req.body, {
      abortEarly: false
    });
    if (validationError) {
      const details = validationError.details.map((d) => d.message);
      return sendError(res, 400, 'VALIDATION_ERROR', 'Data pengaturan toko tidak valid', details);
    }

    const updatePayload = {
      ...value,
      updated_at: new Date().toISOString()
    };

    for (const field of NULLABLE_TEXT_FIELDS) {
      if (updatePayload[field] === '') {
        updatePayload[field] = null;
      }
    }

    if (updatePayload.seller_whatsapp) {
      updatePayload.seller_whatsapp = normalizeWhatsapp(updatePayload.seller_whatsapp);
    }

    const { data, error } = await supabase
      .from('store_settings')
      .update(updatePayload)
      .eq('id', 1)
      .select('*')
      .maybeSingle();

    if (error || !data) {
      console.error('[PATCH /admin/store/settings] dbError:', error?.message || 'store_settings id=1 tidak ditemukan');
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }

    return sendSuccess(res, 200, 'Pengaturan toko berhasil diperbarui', formatStoreSettings(data));
  } catch (err) {
    console.error('[PATCH /admin/store/settings] unexpectedError:', err);
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
  }
});

// Unggah atau ganti gambar QRIS toko
router.post('/qris', uploadSingleImage('image'), async (req, res) => {
  try {
    if (!req.file) {
      return sendError(res, 400, 'VALIDATION_ERROR', 'File gambar QRIS wajib diunggah');
    }

    const { data: existingStore, error: findError } = await supabase
      .from('store_settings')
      .select('qris_image_path')
      .eq('id', 1)
      .maybeSingle();

    if (findError || !existingStore) {
      console.error('[POST /admin/store/qris] findError:', findError?.message || 'store_settings id=1 tidak ditemukan');
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }

    const fileExt = req.file.detectedExt || 'png';
    const contentType = req.file.detectedMimeType || req.file.mimetype;
    const filePath = `qris-${Date.now()}.${fileExt}`;

    const { error: uploadError } = await supabase.storage
      .from('qris')
      .upload(filePath, req.file.buffer, {
        contentType,
        upsert: false
      });

    if (uploadError) {
      console.error('[POST /admin/store/qris] uploadError:', uploadError.message);
      return sendError(res, 500, 'STORAGE_ERROR', 'Gagal mengunggah gambar QRIS ke penyimpanan');
    }

    const { data: updatedStore, error: updateError } = await supabase
      .from('store_settings')
      .update({
        qris_image_path: filePath,
        updated_at: new Date().toISOString()
      })
      .eq('id', 1)
      .select('*')
      .maybeSingle();

    if (updateError || !updatedStore) {
      const { error: cleanupError } = await supabase.storage.from('qris').remove([filePath]);
      if (cleanupError) {
        console.error('[POST /admin/store/qris] cleanupError:', cleanupError.message);
      }

      console.error('[POST /admin/store/qris] updateError:', updateError?.message || 'store_settings id=1 tidak ditemukan');
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }

    if (existingStore.qris_image_path && existingStore.qris_image_path !== filePath) {
      const { error: removeOldError } = await supabase.storage
        .from('qris')
        .remove([existingStore.qris_image_path]);
      if (removeOldError) {
        console.error('[POST /admin/store/qris] removeOldError:', removeOldError.message);
      }
    }

    return sendSuccess(res, 200, 'Gambar QRIS berhasil diunggah', formatStoreSettings(updatedStore));
  } catch (err) {
    console.error('[POST /admin/store/qris] unexpectedError:', err);
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
  }
});

export default router;

