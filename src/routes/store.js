import express from 'express';
import { supabase } from '../config/supabase.js';
import { sendSuccess, sendError } from '../utils/response.js';
import { formatStoreSettings } from '../utils/storeHelper.js';

const router = express.Router();

router.get('/settings', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('store_settings')
      .select('*')
      .eq('id', 1)
      .maybeSingle();

    if (error || !data) {
      console.error('[GET /store/settings] dbError:', error?.message || 'store_settings id=1 tidak ditemukan');
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }

    return sendSuccess(res, 200, 'Pengaturan toko berhasil diambil', formatStoreSettings(data));
  } catch (err) {
    console.error('[GET /store/settings] unexpectedError:', err);
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
  }
});

export default router;