import express from 'express';
import { supabase } from '../config/supabase.js';
import { sendSuccess, sendError } from '../utils/response.js';

const router = express.Router();

router.get('/settings', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('store_settings')
      .select('*')
      .eq('id', 1)
      .single();

    if (error) {
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', error.message);
    }

    let qrisImageUrl = null;
    if (data.qris_image_path) {
      const { data: publicUrlData } = supabase.storage
        .from('qris')
        .getPublicUrl(data.qris_image_path);
      qrisImageUrl = publicUrlData.publicUrl;
    }

    const hasPaymentInfo = data.bank_name || data.account_number || qrisImageUrl;
    const paymentInfo = hasPaymentInfo
      ? {
          bank_name: data.bank_name,
          account_number: data.account_number,
          account_name: data.account_name,
          qris_image_url: qrisImageUrl
        }
      : null;

    return sendSuccess(res, 200, 'Pengaturan toko berhasil diambil', {
      is_open: data.is_open,
      closed_message: data.closed_message,
      pickup_note: data.pickup_note,
      payment_info: paymentInfo,
      seller_whatsapp: data.seller_whatsapp
    });
  } catch (err) {
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
  }
});

export default router;