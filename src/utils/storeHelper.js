import { supabase } from '../config/supabase.js';

/**
 * Ambil URL publik gambar QRIS dari Supabase Storage.
 */
export function getQrisPublicUrl(qrisImagePath) {
  if (!qrisImagePath) return null;
  const { data } = supabase.storage.from('qris').getPublicUrl(qrisImagePath);
  return data.publicUrl;
}

/**
 * Format baris store_settings menjadi objek respons standar API.
 */
export function formatStoreSettings(data) {
  const qrisImageUrl = getQrisPublicUrl(data.qris_image_path);
  const hasPaymentInfo = Boolean(
    data.bank_name || data.account_number || data.account_name || qrisImageUrl
  );

  return {
    is_open: data.is_open,
    closed_message: data.closed_message,
    pickup_note: data.pickup_note,
    payment_info: hasPaymentInfo
      ? {
          bank_name: data.bank_name,
          account_number: data.account_number,
          account_name: data.account_name,
          qris_image_url: qrisImageUrl
        }
      : null,
    seller_whatsapp: data.seller_whatsapp
  };
}

