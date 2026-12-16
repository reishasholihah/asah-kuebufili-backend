import { isStoredPaymentProofPath } from './paymentProofHelper.js';

export const WA_PATTERN = /^(\+628|628|08)[0-9]{7,12}$/;
export const ORDER_CODE_REGEX = /^KBF-\d{6}-[A-Z0-9]{4}$/i;

//Ubah format 08xxx atau +628xxx menjadi 628xxx
export function normalizeWhatsapp(phone) {
  let cleaned = phone.trim().replace(/[\s-]/g, '');
  if (cleaned.startsWith('+62')) {
    cleaned = cleaned.slice(1);
  } else if (cleaned.startsWith('08')) {
    cleaned = '62' + cleaned.slice(1);
  }
  return cleaned;
}

//Samarkan nomor WA (misal: 6281*****7890)
export function maskWhatsapp(wa) {
  if (!wa || wa.length < 8) return wa;
  const prefix = wa.slice(0, 4);
  const suffix = wa.slice(-4);
  const stars = '*'.repeat(wa.length - 8);
  return `${prefix}${stars}${suffix}`;
}

//Format respons pesanan publik (nomor WA disamarkan)
export function formatOrderResponse(order, items) {
  return {
    order_code: order.order_code,
    status: order.status,
    customer_name: order.customer_name,
    customer_wa: maskWhatsapp(order.customer_wa),
    notes: order.notes,
    items,
    total_amount: order.total_amount,
    has_payment_proof: isStoredPaymentProofPath(order.payment_proof_path),
    created_at: order.created_at
  };
}

//Generate kode pesanan: KBF-YYMMDD-XXXX
export function generateOrderCode() {
  const now = new Date();
  //Konversi ke WIB
  const wibTime = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const yy = String(wibTime.getUTCFullYear()).slice(-2);
  const mm = String(wibTime.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(wibTime.getUTCDate()).padStart(2, '0');

  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let randomPart = '';
  for (let i = 0; i < 4; i++) {
    randomPart += chars.charAt(Math.floor(Math.random() * chars.length));
  }

  return `KBF-${yy}${mm}${dd}-${randomPart}`;
}