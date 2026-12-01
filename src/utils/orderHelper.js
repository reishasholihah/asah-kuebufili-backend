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