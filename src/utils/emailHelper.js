const RESEND_EMAILS_URL = 'https://api.resend.com/emails';

// pengiriman email recovery codes via HTTP API Resend

// mencegah html injection pada template email
function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Cek apakah env udah diisi atau belum
export function isEmailConfigured() {
  return Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
}

// nyusun body email dan ngirim ke Resend API
export async function sendRecoveryCodesEmail({ to, username, recoveryCodes }) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;

  if (!apiKey || !from) {
    throw new Error('Konfigurasi RESEND_API_KEY atau EMAIL_FROM belum lengkap di .env');
  }

  const safeUsername = escapeHtml(username);
  const codesListHtml = recoveryCodes
    .map((code) => `<li style="font-family:monospace;font-size:16px;margin:4px 0;"><strong>${escapeHtml(code)}</strong></li>`)
    .join('');
  const codesListText = recoveryCodes.map((code, index) => `${index + 1}. ${code}`).join('\n');

  const html = `
    <div style="font-family:sans-serif;line-height:1.5;color:#222;">
      <h2>Recovery Codes Admin Kue Bu Fili</h2>
      <p>Halo <strong>${safeUsername}</strong>,</p>
      <p>Berikut adalah 8 kode pemulihan (recovery codes) baru untuk akun admin Anda. Setiap kode hanya dapat digunakan <strong>satu kali</strong> saat lupa kata sandi:</p>
      <ol style="background:#f6f6f6;padding:16px 32px;border-radius:8px;display:inline-block;">
        ${codesListHtml}
      </ol>
      <p>Simpan kode ini di tempat yang aman dan jangan bagikan kepada siapa pun. Kode pemulihan sebelumnya sudah tidak berlaku.</p>
    </div>
  `.trim();

  const text = [
    'Recovery Codes Admin Kue Bu Fili',
    '',
    `Halo ${username},`,
    'Berikut adalah 8 recovery codes baru untuk akun admin Anda (masing-masing hanya berlaku satu kali):',
    '',
    codesListText,
    '',
    'Simpan kode ini di tempat yang aman. Kode pemulihan sebelumnya sudah tidak berlaku.'
  ].join('\n');

  const response = await fetch(RESEND_EMAILS_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject: 'Recovery Codes Admin - Kue Bu Fili',
      html,
      text
    }),
    signal: AbortSignal.timeout(10000)
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    throw new Error(`Resend API gagal (${response.status}): ${errBody}`);
  }

  return response.json();
}
