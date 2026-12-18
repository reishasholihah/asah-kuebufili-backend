# Kontrak API Kue Bu Fili Home Bakery (A26-CS129)

**Status:** DRAFT v1.1 | Perubahan lewat Pull Request, disetujui minimal 1 orang per path (FS, AE, DS).
Tanda **[?]** = usulan yang perlu disepakati.

## 1. Konvensi

| Hal | Aturan |
|---|---|
| Base URL Next.js | `https://<domain>.vercel.app/api` |
| Base URL FastAPI | `https://<fastapi>.vercel.app` |
| Format | JSON. Unggah file: `multipart/form-data` |
| File gambar | JPG/PNG/WEBP, maks **5 MB** |
| Auth admin | `Authorization: Bearer <jwt>` (berlaku 24 jam [?]) |
| Auth internal (FastAPI, Streamlit) | `X-API-Key: <INTERNAL_API_KEY>` |
| Nomor WA | Input boleh `08xx`/`628xx`/`+628xx`. **Disimpan dan dikembalikan `628xxx`** |
| Uang / waktu | Rupiah integer / ISO 8601 UTC. Jam di analytics dalam WIB |
| Penamaan | `snake_case` |
| Total pesanan | Selalu dihitung server dari harga di database |

**Respons:**
```json
{ "success": true, "message": "...", "data": {} }
{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "...", "details": [] } }
```

| HTTP | Code | Arti |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Input kosong/salah format, jumlah bukan bilangan bulat minimal 1 |
| 401 | `UNAUTHORIZED` | Token/API key salah atau kedaluwarsa. Login salah: pesan umum |
| 403 | `STORE_CLOSED` | Toko tutup, pesanan baru ditolak |
| 404 | `NOT_FOUND` | Produk/pesanan tidak ada |
| 409 | `INVALID_STATE_TRANSITION` | Lompat status, atau batal pada pesanan `SELESAI`/`DIBATALKAN` |
| 413 | `PAYLOAD_TOO_LARGE` | File lebih dari 5 MB |
| 415 | `UNSUPPORTED_FILE_TYPE` | File bukan JPG/PNG/WEBP |
| 429 | `TOO_MANY_REQUESTS` | Percobaan login atau reset kata sandi melebihi batas (rate limit) |
| 500 | `INTERNAL_SERVER_ERROR` | Kesalahan server |

## 2. Status Pesanan

Nilai: `BELUM_DIBAYAR`, `MENUNGGU_KONFIRMASI`, `LUNAS`, `DIPROSES`, `SELESAI`, `DIBATALKAN`

```
BELUM_DIBAYAR --(pembeli unggah bukti)--> MENUNGGU_KONFIRMASI --(admin)--> LUNAS --> DIPROSES --> SELESAI
BELUM_DIBAYAR --(pembeli, sebelum unggah bukti)--> DIBATALKAN
BELUM_DIBAYAR / MENUNGGU_KONFIRMASI / LUNAS / DIPROSES --(admin)--> DIBATALKAN
```
- Admin mengubah status berurutan, tidak boleh lompat. `LUNAS` hanya dari `MENUNGGU_KONFIRMASI` dan wajib ada bukti bayar. Sistem tidak pernah mengubah ke `LUNAS` otomatis.
- **Admin boleh membatalkan kapan saja**, kecuali pesanan yang sudah `SELESAI` (sudah diambil pembeli atau kurirnya) atau sudah `DIBATALKAN`. Status `DIBATALKAN` bersifat final dan tidak bisa dikembalikan. Pengembalian uang untuk pesanan yang sudah dibayar dilakukan manual di luar sistem (tidak ada fitur refund).
- **Pembeli** hanya bisa membatalkan sebelum mengunggah bukti bayar.
- **Tidak ada pembatalan otomatis.** Pesanan `BELUM_DIBAYAR` tetap menunggu sampai pembeli mengunggah bukti, pembeli membatalkan sendiri, atau admin membatalkan.

## 3. Pengaturan Toko

| Method | Path | Auth | Fungsi |
|---|---|---|---|
| GET | `/store/settings` | Publik | Info toko, catatan pengantaran, rekening/QRIS |
| PATCH | `/admin/store/settings` | Admin | Ubah pengaturan (field boleh sebagian) |
| POST | `/admin/store/qris` | Admin | Unggah gambar QRIS (`image`) |

```json
{
  "is_open": true,
  "closed_message": "Maaf, toko sedang tutup sementara.",
  "pickup_note": "Pesanan diambil di toko. Jika memakai kurir, pembeli memesan sendiri (GoSend dll) dan kurir mengambil di toko.",
  "payment_info": { "bank_name": "BCA", "account_number": "...", "account_name": "...", "qris_image_url": "https://..." },
  "seller_whatsapp": "628xxxxxxxxxx"
}
```
`payment_info` boleh `null` sampai Ibu Rina mengonfirmasi. **Tidak ada ongkir dan pengiriman di sistem**: `pickup_note` hanya teks bebas yang diisi penjual dan ditampilkan di nota. **Data rekening BCA di contoh JSON hanya contoh, bukan data owner.** FE menampilkan placeholder "rekening/QRIS menyusul". Admin mengisinya lewat `PATCH`.

`seller_whatsapp` = nomor WA admin/penjual. Dipakai tombol Hubungi Penjual di web dan pilihan "ketik 2" di chatbot.

## 4. Auth Admin

| Method | Path | Auth | Fungsi |
|---|---|---|---|
| POST | `/auth/login` | Publik (Rate Limit) | Login admin dari tabel `admins` (maks 10x / 15 menit per IP) |
| POST | `/auth/change-password` | Admin | Ganti kata sandi saat sudah login |
| POST | `/auth/recovery-codes/generate` | Admin | Buat ulang 8 recovery codes (opsional kirim ke email) |
| GET | `/auth/recovery-codes/status` | Admin | Cek jumlah sisa recovery codes aktif |
| POST | `/auth/reset-password` | Publik (Rate Limit) | Reset kata sandi saat lupa menggunakan 1 recovery code (maks 5x / 15 menit per IP) |

- **Invalidasi sesi otomatis:** Setiap kali kata sandi diubah (`/auth/change-password`) atau direset (`/auth/reset-password`), seluruh token JWT yang diterbitkan sebelum perubahan tersebut otomatis ditolak (`401 UNAUTHORIZED`). FE perlu menghapus token lama dan mengarahkan admin ke halaman login.

**`POST /auth/login`**
- Body: `{ "username": "admin", "password": "..." }`
- Respons `200`: `{ "token": "<jwt>", "expires_in": 86400 }`
- Salah/kosong: `401 UNAUTHORIZED` dengan pesan umum `"Username atau kata sandi salah"`.

**`POST /auth/change-password`** *(Admin)*
- Body: `{ "current_password": "...", "new_password": "..." }` (`new_password` minimal 8 karakter, maks 72 karakter, tidak boleh sama dengan `current_password`).
- Respons `200`: `{ "password_changed_at": "2026-12-18T07:00:00.000Z" }`
- `current_password` salah: `401 UNAUTHORIZED` (`"Kata sandi saat ini salah"`).

**`POST /auth/recovery-codes/generate`** *(Admin)*
- Body: `{ "current_password": "...", "email": "opsional@contoh.com" }` (`email` opsional; boleh dikosongkan/tidak dikirim).
- Menghapus seluruh sisa kode pemulihan lama milik admin, membuat 8 kode baru berformat `XXXX-XXXX` (tanpa karakter membingungkan `0/O`, `1/I/L`), menyimpan hanya hash `SHA-256` di database, dan opsional mengirimkannya ke `email`.
- Respons `200` (**kode asli hanya ditampilkan satu kali saat generate**):
  ```json
  {
    "recovery_codes": ["K7M9-P4W2", "8H3N-Q6R5", "..."],
    "total_codes": 8,
    "email_sent": true
  }
  ```
- Jika pengiriman email gagal namun kode berhasil dibuat, respons tetap `200` dengan `"email_sent": false` agar admin tetap dapat menyimpan ke-8 kode secara manual dari layar.

**`GET /auth/recovery-codes/status`** *(Admin)*
- Mengembalikan jumlah kode pemulihan yang masih aktif tanpa pernah menampilkan isi kodenya lagi.
- Respons `200`:
  ```json
  {
    "remaining_codes": 7,
    "total_codes": 8
  }
  ```

**`POST /auth/reset-password`** *(Publik)*
- Body: `{ "username": "admin", "recovery_code": "K7M9-P4W2", "new_password": "..." }` (`new_password` minimal 8 karakter, maks 72 karakter).
- Server menormalisasi `recovery_code` (menghapus spasi/tanda hubung dan mengubah ke huruf besar, sehingga `"k7m9 p4w2"` atau `"K7M9P4W2"` tetap diterima). Kode yang cocok langsung dihapus secara atomik (hanya bisa dipakai **satu kali**).
- Respons `200`:
  ```json
  {
    "remaining_codes": 7,
    "total_codes": 8
  }
  ```
- Username tidak ditemukan atau kode salah/sudah pernah dipakai: `401 UNAUTHORIZED` dengan pesan generik `"Username atau recovery code tidak valid"`.

## 5. Produk

| Method | Path | Auth | Fungsi |
|---|---|---|---|
| GET | `/products?search=` | Publik | Hanya produk `is_available=true`. Tidak ada hasil: `[]` |
| GET | `/admin/products` | Admin | Semua produk, termasuk nonaktif |
| POST | `/admin/products` | Admin | Tambah (`multipart`) |
| PUT | `/admin/products/:id` | Admin | Ubah (`multipart` atau JSON) |
| DELETE | `/admin/products/:id` | Admin | Hapus. Jika produk sudah pernah dipesan: nonaktifkan (soft delete) |

Field: `name` (wajib, maks 100), `description`, `is_available` (default `true`), `image` (**opsional**, placeholder dipakai jika kosong), `variants` (wajib, minimal 1).

Field varian (input): `flavor` (rasa, **wajib**, maks 50 karakter), `pcs_per_box` (isi per kotak, **wajib**, bilangan bulat minimal 1), `price` (harga per kotak, **wajib**, integer > 0). Server membuat label `name` otomatis: `"Keju - 10 pcs"`. Kombinasi `flavor` + `pcs_per_box` tidak boleh sama dua kali dalam satu produk. Produk tanpa pilihan rasa tetap mengisi `flavor` dengan satu nilai (contoh `Original`).

Item respons: `id, name, description, image_url, is_available, variants[{id, name, flavor, pcs_per_box, price}]`

**Aturan:** ada 5 produk (jenis kue): **Bolen, Roti Boy, Roti Coklat, Donat, Cake Bolu**. Rasa dan isi kotak adalah **varian**. Contoh produk Bolen dari pricelist owner:

| Varian (`flavor`) | `pcs_per_box` | `price` (per kotak) |
|---|---|---|
| Keju | 10 / 6 | 30000 / 18000 |
| Coklat | 10 / 6 | 30000 / 18000 |
| Keju Coklat (Mix) | 10 / 6 | 30000 / 18000 |
| Tape Keju | 10 / 6 | 30000 / 18000 |
| Premium | 8 | 35000 |

Pricelist untuk Roti Boy, Roti Coklat, Donat, dan Cake Bolu menyusul dari tim DS.

**Siapa mengatur apa:**
- **Owner (lewat admin)** menentukan daftar varian tiap produk: rasa, `pcs_per_box`, dan harga per kotak. Pembeli tidak bisa mengubahnya.
- **Pembeli** memilih dua hal, **rasa** dan **isi per kotak**, lalu mengisi **jumlah kotak** (`box_count`). Kombinasi rasa + isi yang dipilih menentukan varian (`variant_id`) dan harganya.

**Catatan untuk FE:** tampilan kartu tidak diatur kontrak. Pilihan rasa dan isi diambil dari daftar `variants` (tidak semua kombinasi ada, contoh Premium hanya 8 pcs, jadi pilihan isi menyesuaikan rasa yang dipilih). Keranjang disimpan di sisi FE, tidak ada endpoint keranjang.

## 6. Pesanan Pembeli (Publik)

| Method | Path | Fungsi |
|---|---|---|
| POST | `/orders` | Buat pesanan + nota otomatis |
| GET | `/orders/:order_code` | Cek status dan nota |
| POST | `/orders/:order_code/payment-proof` | Unggah bukti (`proof_image`) |
| PATCH | `/orders/:order_code/cancel` | Batalkan |

**`POST /orders`**
```json
{
  "customer_name": "Budi Santoso",
  "customer_wa": "081234567890",
  "notes": "opsional",
  "items": [ { "product_id": "prod-001", "variant_id": "var-01", "box_count": 3 } ]
}
```
- **Tidak ada pilihan pengiriman di sistem.** Pembeli yang butuh kurir memesan sendiri lewat aplikasi eksternal (GoSend, Shopee, dll), dan kurir mengambil di toko. `total_amount` hanya harga produk. Info tambahan (misalnya jam ambil) ditulis pembeli di `notes`.
- Validasi: nama 2-100 karakter, WA valid, minimal 1 item, `box_count` bilangan bulat minimal 1 (tanpa batas atas bisnis karena banyak pembeli B2B, batas teknis 100000 hanya untuk mencegah salah ketik), produk dan varian harus ada, aktif, dan varian milik produk tersebut. Toko tutup: `403 STORE_CLOSED`.
- **Dua satuan berbeda:** `box_count` = jumlah kotak yang dipesan (diisi pembeli). `quantity` = total pcs, **dihitung server**: `box_count` x `pcs_per_box`. `price` dan `subtotal` mengikuti kotak: `subtotal = price x box_count`.
- Satu pesanan boleh berisi banyak item (produk atau varian berbeda). Pasangan `product_id` + `variant_id` yang sama tidak boleh muncul dua kali (FE menggabungkan jumlahnya di keranjang), jika terjadi: `400 VALIDATION_ERROR`.

**Respons 201 / `GET /orders/:code`**
```json
{
  "order_code": "KBF-261116-A7K2",
  "status": "BELUM_DIBAYAR",
  "customer_name": "Budi Santoso",
  "customer_wa": "6281****7890",
  "items": [ { "product_name": "Bolen", "variant_name": "Keju - 10 pcs", "flavor": "Keju", "pcs_per_box": 10, "price": 30000, "box_count": 3, "quantity": 30, "subtotal": 90000 } ],
  "total_amount": 90000,
  "has_payment_proof": false,
  "created_at": "2026-11-16T08:00:00Z"
}
```
- `order_code` = `KBF-YYMMDD-XXXX` (4 karakter acak, tidak berurutan) agar pesanan orang lain tidak bisa ditebak.
- **Respons publik** menyamarkan nomor WA dan **tidak** memuat URL bukti bayar. Data lengkap hanya untuk admin.
- Nama produk, nama varian, dan harga disalin ke pesanan saat dibuat, jadi perubahan harga tidak mengubah pesanan lama.
- Kode salah/kosong: `404` "Pesanan tidak ditemukan".

**`POST .../payment-proof`:** hanya saat `BELUM_DIBAYAR`. Simpan ke Supabase Storage, status menjadi `MENUNGGU_KONFIRMASI`. Balas `{ order_code, status, contact_seller_url }`, dengan `contact_seller_url` berupa link `wa.me` ke **`seller_whatsapp`** berisi template dan kode pesanan (untuk tombol Hubungi Penjual). Penjual juga tahu lewat lonceng di admin.

**`PATCH .../cancel`:** hanya jika status `BELUM_DIBAYAR` (belum ada bukti). Selain itu `409 INVALID_STATE_TRANSITION`.

## 7. Pesanan Admin

| Method | Path | Fungsi |
|---|---|---|
| GET | `/admin/orders?status=` | Daftar pesanan + `unread_notification_count` |
| GET | `/admin/orders/:order_code` | Detail lengkap: item, alamat, `customer_wa`, `payment_proof_url`, `payment_proof_uploaded_by`. **Membuka detail menandai pesanan sudah dilihat** |
| POST | `/admin/orders/:order_code/payment-proof` | Unggah bukti bayar atas nama pembeli (`proof_image`) |
| PATCH | `/admin/orders/:order_code/status` | Ubah status |

**Lonceng:** `unread_notification_count` = jumlah pesanan `MENUNGGU_KONFIRMASI` yang belum pernah dibuka admin (`is_seen=false`). Berkurang saat admin membuka detailnya. FE polling tiap 30 detik (tanpa push).

Item daftar: `order_code, customer_name, customer_wa, total_amount, status, is_seen, created_at`

**`POST /admin/orders/:order_code/payment-proof`** (unggah bukti atas nama pembeli): untuk pembeli yang mengirim bukti lewat WhatsApp, bukan di web.
- Diterima dari status `BELUM_DIBAYAR` atau `MENUNGGU_KONFIRMASI` (mengganti bukti sebelumnya). Status lain: `409 INVALID_STATE_TRANSITION`.
- File sama seperti unggahan pembeli (JPG/PNG/WEBP, maks 5 MB, field `proof_image`).
- Status menjadi `MENUNGGU_KONFIRMASI`, `payment_proof_uploaded_by` = `ADMIN`, dan pesanan langsung ditandai sudah dilihat (`is_seen = true`, tidak menambah angka lonceng).
- **Tidak mengubah status ke `LUNAS`.** Admin tetap menekan Lunas sendiri setelah mengecek bukti. Setelah bukti ada, pembeli tidak bisa lagi membatalkan sendiri.
- Unggahan oleh pembeli mengisi `payment_proof_uploaded_by` = `BUYER`.

**`PATCH .../status`**
```json
{ "status": "LUNAS" }
```
Balas `{ order_code, status, whatsapp_redirect_url }`. `whatsapp_redirect_url` (link `wa.me` ke pembeli dengan template terisi) dikembalikan saat status menjadi `LUNAS` dan `SELESAI`. Penjual tinggal menekan Kirim. Lompat urutan: `409 INVALID_STATE_TRANSITION`.

**Pembatalan oleh admin:** kirim `{ "status": "DIBATALKAN", "cancel_reason": "opsional" }`. Diterima dari status `BELUM_DIBAYAR`, `MENUNGGU_KONFIRMASI`, `LUNAS`, dan `DIPROSES`. Dari `SELESAI` atau `DIBATALKAN`: `409 INVALID_STATE_TRANSITION`. `cancel_reason` (maks 200 karakter) disimpan untuk jejak [?]. Tidak ada `whatsapp_redirect_url` untuk pembatalan (penjual menghubungi pembeli sendiri bila perlu).

## 8. Chatbot dan AI

**Webhook (Next.js):** `GET /webhook/whatsapp` (verifikasi Meta: `hub.mode`, `hub.verify_token`, `hub.challenge`) dan `POST /webhook/whatsapp` (pesan masuk dari Meta).

**Aturan webhook:**
- **Periksa tanda tangan** header `X-Hub-Signature-256` memakai `WHATSAPP_APP_SECRET`. Permintaan tanpa tanda tangan valid ditolak.
- **Balas 200 cepat.** Meta mengirim ulang jika terlambat, jadi pastikan proses lanjutan tidak terputus setelah respons dikirim di Vercel (Reisha dan Farida cek caranya).
- **Cegah balasan dobel:** simpan ID pesan masuk (`wamid`) dan abaikan yang sudah diproses.
- **Batasi balasan per nomor** (usulan 10 pesan per menit [?]) supaya kuota Gemini gratis tidak habis.

**Alur balasan:**
1. **Sesi baru** (pesan pertama, atau pesan terakhir dari nomor itu lebih dari 24 jam lalu): kirim link katalog + "Ketik 2 untuk bicara dengan penjual".
2. Pesan `2`: kirim link `wa.me` ke `seller_whatsapp`, tandai `handoff_to_human = true`. Bot berhenti membalas nomor itu, dan aktif lagi otomatis setelah 24 jam [?].
3. Gambar atau pesan non-teks (stiker, suara, dll): balas bahwa bot hanya melayani katalog dan pertanyaan umum, lalu tawarkan "Ketik 2 untuk bicara dengan penjual".
4. Teks lain: Next.js mengirim pesan beserta data produk dan status toko (tanpa data pribadi pelanggan) ke FastAPI. FastAPI mengklasifikasikan intent lalu menyusun balasan menggunakan Gemini API (atau balasan cadangan statis jika gagal/timeout).

**Aturan jawaban:**
- **Chatbot hanya untuk katalog dan FAQ** (produk, harga, jam buka, cara pesan). Tahap transaksi (bukti bayar, status pesanan, pesanan baru) tidak ditangani bot, pembeli langsung ke penjual lewat tombol Hubungi Penjual.
- Ke FastAPI dan Gemini dikirim hanya teks pesan, data produk (nama, varian, harga), status toko, link katalog, dan `seller_whatsapp`. **Jangan kirim nama, nomor WA, atau alamat pelanggan.** Karena produk hanya 5, seluruh daftar produk dimasukkan ke prompt.
- Tidak boleh mengarang harga. Pertanyaan di luar topik ditolak sopan dan diarahkan ke penjual.
- **Batas waktu** pemanggilan FastAPI (termasuk inferensi intent + Gemini): 5 detik. Jika lewat, gagal, atau kuota habis, FastAPI/Next.js mengembalikan pesan cadangan tetap (link katalog + opsi bicara dengan penjual).
- Tabel sesi: `chat_sessions(wa_number, handoff_to_human, last_message_at)`. Tabel pesan terproses: `processed_messages(wamid, created_at)`.

**FastAPI (AE):**

| Method | Path | Fungsi |
|---|---|---|
| POST | `/chat` | Klasifikasi intent + generasi balasan Gemini API (`X-API-Key`) |
| GET | `/health` | `{ "status": "ok" }` untuk uji deploy |
```json
// Request POST /chat (dari Next.js ke FastAPI, tanpa data pelanggan)
{
  "text": "Kak, bolen cokelat keju harganya berapa?",
  "store_info": {
    "is_open": true,
    "closed_message": "Maaf, toko sedang tutup sementara.",
    "pickup_note": "Pesanan diambil di toko.",
    "seller_whatsapp": "628xxxxxxxxxx",
    "catalog_url": "https://<domain>.vercel.app"
  },
  "products": [
    {
      "name": "Bolen",
      "description": "Bolen pisang panggang",
      "is_available": true,
      "variants": [
        { "name": "Keju - 10 pcs", "flavor": "Keju", "pcs_per_box": 10, "price": 30000 }
      ]
    }
  ]
}

// Response 200
{
  "success": true,
  "message": "Balasan berhasil dibuat",
  "data": {
    "intent": "tanya_produk",
    "confidence": 0.94,
    "model_used": "SVM",
    "reply": "Halo Kak! Untuk Bolen rasa Keju (10 pcs) harganya Rp30.000 per kotak. Kakak bisa langsung cek lengkapnya dan pesan di katalog kami: https://<domain>.vercel.app",
    "is_fallback": false
  }
}
```
Lima intent: tanya_produk, tanya_jam_buka, cara_pesan, minta_katalog, di_luar_topik. Confidence di bawah 0.5 dianggap di_luar_topik. Label di dataset DS harus persis sama dengan di atas.

## 9. Data untuk Dashboard Streamlit (DS)

`GET /analytics/orders?start_date=&end_date=` (header `X-API-Key`, format `YYYY-MM-DD`, tanggal dalam WIB)

- Hanya status `LUNAS`, `DIPROSES`, `SELESAI`. `BELUM_DIBAYAR`, `MENUNGGU_KONFIRMASI`, dan `DIBATALKAN` tidak dihitung.
- Tidak memuat nama, nomor WA, atau alamat pelanggan. Kosong: `data: []` (dashboard menampilkan "belum ada data").

Satu baris per produk dalam pesanan:
```json
{ "order_code": "KBF-261116-A7K2", "order_date": "2026-11-16", "order_hour": 8, "product_name": "Bolen", "flavor": "Keju", "pcs_per_box": 10, "box_count": 3, "quantity": 30, "revenue": 90000, "status": "SELESAI" }
```

| Kolom | Keterangan |
|---|---|
| `order_code` | Pengelompok baris dari pesanan yang sama (untuk hitung jumlah pesanan dan rata-rata per pesanan) |
| `order_date` | Tanggal (WIB) |
| `order_hour` | Jam 0-23 (WIB). **Boleh `null`** untuk data historis dari catatan kertas |
| `product_name` | Nama produk (jenis kue, contoh `Bolen`) |
| `flavor` | Rasa (contoh `Keju`). Boleh `null` untuk data historis |
| `pcs_per_box` | Isi per kotak. Boleh `null` untuk data historis |
| `box_count` | Jumlah kotak yang dipesan. Boleh `null` untuk data historis |
| `quantity` | **Total pcs terjual** (`box_count` x `pcs_per_box`). Sama dengan kolom Quantity di catatan owner |
| `revenue` | Harga per kotak x `box_count` |
| `status` | Untuk penyaringan |

## 10. Variabel Lingkungan (jangan masuk repo)

`DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `JWT_SECRET`, `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH`, `INTERNAL_API_KEY`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `SELLER_WHATSAPP_NUMBER`, `GEMINI_API_KEY`, `FASTAPI_URL`

## 11. Perlu Disepakati

| # | Poin | Siapa |
|---|---|---|
| 1 | Status baru `MENUNGGU_KONFIRMASI` dan pembatalan oleh admin (kapan saja kecuali `SELESAI`/`DIBATALKAN`). Project Plan dan skenario uji perlu disesuaikan, termasuk varian, tanpa ongkir, dan tanpa pembatalan otomatis yang sudah disepakati | Semua |
| 2 | Batas waktu chatbot (5 detik), batas balasan per nomor, dan handoff aktif lagi setelah 24 jam | AE |
| 3 | Lima intent dan ambang confidence 0.5 | AE + DS |
| 4 | Masa berlaku JWT (24 jam), `cancel_reason` perlu atau tidak | FS |
| 5 | Nama kolom analytics baru: `flavor`, `pcs_per_box`, `box_count`, `quantity` (pcs). Sudah sepakat: quantity satuan pcs, flavor kolom terpisah, `box_count` dibedakan dari quantity | DS + FS |
| 6 | Rekening/QRIS (pemilik via Varelera) dan pricelist produk lain (dari DS) | Varelera, DS |