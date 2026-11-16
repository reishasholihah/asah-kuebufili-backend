# Tracker Perubahan Kontrak API (A26-CS129)

Kontrak lengkap: `API_CONTRACT_FINAL.md`. Status diperbarui lewat Pull Request, sama seperti perubahan kontrak. Kolom **Dikonfirmasi oleh** dan **Tanggal** diisi saat perubahan disetujui.

**Pilihan status:** Sepakat | Menunggu persetujuan | Menunggu jawaban | Belum dikerjakan

## Ringkasan

| Status | Jumlah |
|---|---|
| Sepakat | 7 |
| Menunggu persetujuan | 9 |
| Menunggu jawaban | 2 |
| Belum dikerjakan | 1 |
| **Total** | **19** |

## Log Perubahan

| No | Perubahan | Bagian kontrak | Orang terdampak | Status | Dikonfirmasi oleh | Tanggal | Catatan |
|---|---|---|---|---|---|---|---|
| 1 | Varian produk: 5 produk (Bolen, Roti Boy, Roti Coklat, Donat, Cake Bolu). Varian = rasa + isi per kotak (pcs_per_box), keduanya wajib, diatur owner lewat admin. Pembeli memilih rasa dan isi. | 5 Produk | Farida, Farrel, Frederica, Angga, Varelera | Sepakat |  |  |  |
| 2 | Dua satuan jumlah: box_count (jumlah kotak, diisi pembeli) dan quantity (total pcs, dihitung server). Harga dan subtotal per kotak. | 6 Pesanan Pembeli | Farida, Farrel, Angga, Varelera | Sepakat |  |  |  |
| 3 | Tanpa ongkir di sistem. Hanya catatan teks dari penjual (delivery_note). | 3 Pengaturan Toko, 6 Pesanan | Farida, Farrel | Sepakat |  |  |  |
| 4 | Tanpa pembatalan otomatis 24 jam (tidak ada expires_at). | 2 Status Pesanan | Farida, Farrel | Menunggu persetujuan |  |  |  |
| 5 | Batas ukuran file gambar 5 MB untuk semua unggahan. | 1 Konvensi | Farida, Farrel, Frederica | Menunggu persetujuan |  |  |  |
| 6 | Status baru MENUNGGU_KONFIRMASI setelah bukti bayar diunggah. | 2 Status Pesanan | Semua (Plan dan skenario uji ikut berubah) | Menunggu persetujuan |  |  | Perlu diperbarui juga di halaman cek status pembeli dan filter admin. |
| 7 | Admin bisa membatalkan pesanan kapan saja, kecuali yang SELESAI atau DIBATALKAN. Refund tetap manual di luar sistem. | 2 Status Pesanan, 7 Pesanan Admin | Farida, Frederica | Menunggu persetujuan |  |  | Pop-up konfirmasi dengan peringatan refund manual (tampilan). |
| 8 | Admin bisa mengunggah bukti bayar atas nama pembeli (endpoint baru). Status Lunas tetap ditekan admin sendiri. | 7 Pesanan Admin | Farida, Frederica | Menunggu persetujuan |  |  | Untuk pembeli yang mengirim bukti lewat WhatsApp. |
| 9 | Kode pesanan acak (KBF-YYMMDD-XXXX). Respons publik menyamarkan nomor WA dan tidak memuat alamat atau URL bukti bayar. | 6 Pesanan Pembeli | Farida, Farrel | Menunggu persetujuan |  |  | Mencegah pesanan orang lain bisa ditebak. |
| 10 | Lonceng admin menghitung pesanan MENUNGGU_KONFIRMASI yang belum dibuka. Membuka detail menandai sudah dilihat (is_seen). | 7 Pesanan Admin | Farida, Frederica | Menunggu persetujuan |  |  |  |
| 11 | Tombol Hubungi Penjual langsung ke nomor WA admin (seller_whatsapp), mengikuti kebiasaan owner yang sudah terbiasa chat lewat WA. Tidak ada nomor bot untuk tahap transaksi. | 3 Pengaturan Toko, 6 Pesanan Pembeli | Farida, Farrel | Menunggu persetujuan |  |  | Field bot_whatsapp dan BOT_WHATSAPP_NUMBER dihapus. |
| 12 | Chatbot hanya untuk katalog dan FAQ (produk, harga, jam buka, cara pesan). Tahap transaksi (bukti bayar, status pesanan) tidak ditangani bot. Aturan baru: cek tanda tangan webhook, anti pesan ganda, batas waktu 5 detik dengan balasan cadangan, sesi 24 jam, handoff 'ketik 2' aktif lagi setelah 24 jam, data pelanggan tidak dikirim ke Gemini. | 8 Chatbot dan AI | Reisha, Farida | Sepakat |  |  | Pemanggilan Gemini API dibungkus bersama klasifikasi intent di FastAPI (`POST /chat`). Next.js mengirim data produk & status toko tanpa data pelanggan. |
| 13 | Kolom analytics untuk DS: order_code, order_date, order_hour, product_name, flavor, pcs_per_box, box_count, quantity (pcs), revenue, status. Tanpa delivery_method. Omzet dari LUNAS, DIPROSES, SELESAI. | 9 Analytics | Angga, Varelera | Menunggu persetujuan |  |  | Data historis boleh kosong di flavor, pcs_per_box, box_count, order_hour. |
| 14 | Lima label intent chatbot dan ambang confidence 0.5. Label di dataset harus sama persis dengan di FastAPI. | 8 Chatbot dan AI | Reisha, Angga | Menunggu persetujuan |  |  | Usulan: tanya_produk, tanya_jam_buka, cara_pesan, minta_katalog, di_luar_topik. |
| 15 | Masa berlaku JWT 24 jam, dan cancel_reason (catatan alasan pembatalan) dipakai atau tidak. | 4 Auth, 7 Pesanan Admin | Farida | Menunggu persetujuan |  |  |  |
| 16 | Pilihan pengiriman (delivery_method, delivery_address) dihapus. Pembeli yang butuh kurir memesan sendiri lewat aplikasi eksternal (GoSend, Shopee, dll). Diganti teks pickup_note di pengaturan toko dan kolom notes di pesanan. | 3 Pengaturan Toko, 6 Pesanan Pembeli | Farida, Farrel | Sepakat |  |  | Berdasarkan keterangan PIC owner. delivery_method sebelumnya sudah tidak ada di analytics. |
| 17 | Rekening/QRIS untuk nota. | 3 Pengaturan Toko | Varelera, Frederica | Menunggu jawaban |  |  | Tanyakan ke Ibu Rina lewat Varelera. |
| 18 | Apakah pilihan pengantaran (DIANTAR) masih dipakai, karena mostly pick up. | 6 Pesanan Pembeli | Varelera, Farrel | Menunggu jawaban |  |  | Tanyakan ke Ibu Rina. Jika dihapus, form pesanan lebih sederhana. |
| 19 | Project Plan dan skenario uji disesuaikan: pembatalan 24 jam, ongkir tetap, dan pilihan ambil/antar dihapus. Varian, status baru, pembatalan admin, unggah bukti oleh admin, dan chatbot hanya katalog/FAQ ditambahkan. | Project Plan | Semua | Belum dikerjakan |  |  | Cek apakah Plan sudah terkirim. |

## Tugas per Orang

Isi kolom Status: Belum | Sudah dibaca | Ada pertanyaan | Selesai. **No terkait** mengacu ke nomor di Log Perubahan.

| Penanggung jawab | Yang perlu dibaca / dikerjakan | No terkait | Pertanyaan untuk dijawab | Status |
|---|---|---|---|---|
| Farida (FS Back-end) | Skema database: item pesanan menyimpan box_count, pcs_per_box, harga per kotak. Kombinasi rasa + isi unik per produk. Server menghitung quantity dan subtotal. Tidak ada kolom pengiriman (delivery_method, alamat). Tabel baru chat_sessions dan processed_messages. Kolom baru is_seen, payment_proof_uploaded_by, cancel_reason. Endpoint baru unggah bukti oleh admin. Pembatalan admin. Tanpa timer 24 jam. | 1, 2, 6-10, 11, 15, 16 | Masa berlaku JWT 24 jam cukup? cancel_reason dipakai atau tidak? | Belum |
| Farrel (FS Front-end pembeli) | Kartu 5 produk, pilih rasa dan isi per kotak (isi menyesuaikan rasa), isi jumlah kotak. Nota menampilkan kotak dan pcs, serta pickup_note dari pengaturan toko. Tidak ada pilihan ambil/antar dan alamat di form. Tombol Hubungi Penjual membuka WA ke nomor admin (contact_seller_url). Tombol Batalkan pembeli hanya sebelum unggah bukti. Halaman cek status menampilkan MENUNGGU_KONFIRMASI. Unggahan sampai 5 MB. | 1-6, 9, 11, 16 | Ada kebutuhan lain di form pesanan selain nama, nomor WA, dan catatan? | Belum |
| Frederica (FS Front-end admin) | Form produk: tiap varian wajib rasa, isi per kotak, harga, tanpa kombinasi dobel. Detail pesanan: tombol Batalkan (pop-up peringatan refund manual), tombol Unggah bukti, tampilan siapa yang mengunggah. Lonceng dari pesanan MENUNGGU_KONFIRMASI yang belum dibuka. Pengaturan toko: rekening/QRIS, pickup_note, seller_whatsapp. | 1, 5, 7, 8, 10, 11, 16 | Ada field di detail pesanan yang kurang? | Belum |
| Reisha (AE) | Baca bagian 8 Chatbot dan AI. Bot hanya untuk katalog dan FAQ, tahap transaksi tidak ditangani bot (tidak ada balasan 'Bukti diterima'). Aturan webhook baru. Label lima intent harus sama dengan dataset Angga. | 11, 12, 14 | Batas waktu 5 detik, batas balasan per nomor, dan handoff 24 jam wajar untuk hosting gratis? Lima intent sudah cocok untuk katalog/FAQ saja? Sudah review Bagian 8. Setuju batas 5 detik, limit 10 pesan/menit, handoff 24 jam, dan 5 label intent. Gemini API dibungkus di FastAPI (`POST /chat`). | Belum |
| Angga (DS Dashboard dan dataset) | Kolom analytics baru, quantity sekarang dalam pcs. Data historis boleh kosong di flavor, pcs_per_box, box_count, order_hour. Dataset intent: kolom text,label dengan label yang disepakati bersama Reisha. | 1, 2, 13, 14 | Nama kolom analytics sudah cocok? Perlu kolom lain untuk prediksi? | Belum |
| Varelera (DS dan PIC owner) | Sama seperti Angga untuk analytics. Ambil pricelist 4 produk dari DS. Tanyakan ke Ibu Rina: rekening/QRIS untuk nota. Saat demo, sebutkan penambahan di luar use case (pembatalan admin, unggah bukti oleh admin). | 13, 17, 18 | Jadwal demo minggu 4 sudah disepakati dengan Ibu Rina? | Belum |