import express from 'express';
import Joi from 'joi';
import { supabase } from '../config/supabase.js';
import { sendSuccess, sendError } from '../utils/response.js';
import { normalizeWhatsapp, maskWhatsapp, generateOrderCode } from '../utils/orderHelper.js';
import { uploadSingleImage } from '../middleware/upload.js';

const router = express.Router();

const ORDER_CODE_REGEX = /^KBF-\d{6}-[A-Z0-9]{4}$/i;
const MAX_ORDER_INSERT_RETRIES = 3;

function validateOrderCodeParam(req, res, next) {
  if (!ORDER_CODE_REGEX.test(req.params.order_code)) {
    return sendError(res, 404, 'NOT_FOUND', 'Pesanan tidak ditemukan');
  }
  next();
}

function formatOrderResponse(order, items) {
  return {
    order_code: order.order_code,
    status: order.status,
    customer_name: order.customer_name,
    customer_wa: maskWhatsapp(order.customer_wa),
    notes: order.notes,
    items,
    total_amount: order.total_amount,
    has_payment_proof: Boolean(order.payment_proof_path),
    created_at: order.created_at
  };
}

// Validasi Joi untuk POST /api/orders
const createOrderSchema = Joi.object({
  customer_name: Joi.string().trim().min(2).max(100).required(),
  customer_wa: Joi.string().trim().pattern(/^(\+628|628|08)[0-9]{7,12}$/).required(),
  notes: Joi.string().trim().max(500).allow('', null).optional(),
  items: Joi.array()
    .min(1)
    .items(
      Joi.object({
        product_id: Joi.string().uuid().required(),
        variant_id: Joi.string().uuid().required(),
        box_count: Joi.number().integer().min(1).max(100000).required()
      })
    )
    .required()
}).required();

// Buat pesanan baru
router.post('/', async (req, res) => {
  try {
    const { error: validationError, value } = createOrderSchema.validate(req.body, { abortEarly: false });
    if (validationError) {
      const details = validationError.details.map((d) => d.message);
      return sendError(res, 400, 'VALIDATION_ERROR', 'Data pesanan tidak valid', details);
    }

    const { customer_name, customer_wa, notes, items } = value;
    const normalizedWa = normalizeWhatsapp(customer_wa);

    // Cek duplikat pasangan product_id + variant_id
    const seenPairs = new Set();
    for (const item of items) {
      const pairKey = `${item.product_id}:${item.variant_id}`;
      if (seenPairs.has(pairKey)) {
        return sendError(res, 400, 'VALIDATION_ERROR', 'Varian produk yang sama tidak boleh duplikat dalam satu pesanan');
      }
      seenPairs.add(pairKey);
    }

    // Cek status toko
    const { data: store, error: storeError } = await supabase
      .from('store_settings')
      .select('is_open, closed_message')
      .eq('id', 1)
      .maybeSingle();

    if (storeError || !store) {
      console.error('[POST /orders] storeError:', storeError?.message || 'store_settings id=1 tidak ditemukan');
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }
    if (!store.is_open) {
      return sendError(res, 403, 'STORE_CLOSED', store.closed_message || 'Maaf, toko sedang tutup sementara.');
    }

    // Ambil data produk & varian dari database
    const variantIds = items.map((i) => i.variant_id);
    const { data: dbVariants, error: varError } = await supabase
      .from('product_variants')
      .select(`
        id,
        product_id,
        flavor,
        pcs_per_box,
        price,
        products (
          id,
          name,
          is_available
        )
      `)
      .in('id', variantIds);

    if (varError) {
      console.error('[POST /orders] varError:', varError.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }

    // Hitung total dan susun snapshot item
    let totalAmount = 0;
    const preparedItems = [];
    const availableVariants = dbVariants || [];

    for (const item of items) {
      const matchedVariant = availableVariants.find(
        (v) => v.id === item.variant_id && v.product_id === item.product_id
      );

      if (!matchedVariant || !matchedVariant.products || !matchedVariant.products.is_available) {
        return sendError(
          res,
          400,
          'VALIDATION_ERROR',
          `Produk atau varian (${item.variant_id}) tidak ditemukan atau sedang tidak tersedia`
        );
      }

      const quantity = item.box_count * matchedVariant.pcs_per_box;
      const subtotal = matchedVariant.price * item.box_count;
      totalAmount += subtotal;

      preparedItems.push({
        product_id: matchedVariant.product_id,
        variant_id: matchedVariant.id,
        product_name: matchedVariant.products.name,
        flavor: matchedVariant.flavor,
        pcs_per_box: matchedVariant.pcs_per_box,
        variant_name: `${matchedVariant.flavor} - ${matchedVariant.pcs_per_box} pcs`,
        price: matchedVariant.price,
        box_count: item.box_count,
        quantity,
        subtotal
      });
    }

    // Simpan ke tabel orders (retry jika terjadi bentrok order_code)
    let newOrder = null;
    let orderError = null;

    for (let attempt = 0; attempt < MAX_ORDER_INSERT_RETRIES; attempt++) {
      const orderCode = generateOrderCode();
      const result = await supabase
        .from('orders')
        .insert({
          order_code: orderCode,
          status: 'BELUM_DIBAYAR',
          customer_name,
          customer_wa: normalizedWa,
          notes: notes || null,
          total_amount: totalAmount
        })
        .select()
        .single();

      newOrder = result.data;
      orderError = result.error;

      if (!orderError || orderError.code !== '23505') {
        break;
      }
    }

    if (orderError) {
      console.error('[POST /orders] orderError:', orderError.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }

    // Simpan rincian ke tabel order_items
    const itemsWithOrderId = preparedItems.map((item) => ({
      ...item,
      order_id: newOrder.id
    }));

    const { error: itemsError } = await supabase.from('order_items').insert(itemsWithOrderId);

    if (itemsError) {
      console.error('[POST /orders] itemsError:', itemsError.message);
      // Rollback: hapus pesanan utama yang sudah tersimpan
      const { error: rollbackError } = await supabase.from('orders').delete().eq('id', newOrder.id);
      if (rollbackError) {
        console.error('[POST /orders] rollbackError (pesanan gantung id=' + newOrder.id + '):', rollbackError.message);
      }
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }

    const responseItems = preparedItems.map(({ product_id, variant_id, ...rest }) => rest);

    return sendSuccess(res, 201, 'Pesanan berhasil dibuat', formatOrderResponse(newOrder, responseItems));
  } catch (err) {
    console.error('[POST /orders] unexpectedError:', err);
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
  }
});

// Cek status dan nota pesanan
router.get('/:order_code', validateOrderCodeParam, async (req, res) => {
  try {
    const { order_code } = req.params;

    const { data: order, error } = await supabase
      .from('orders')
      .select(`
        order_code,
        status,
        customer_name,
        customer_wa,
        notes,
        total_amount,
        payment_proof_path,
        created_at,
        order_items (
          product_name,
          variant_name,
          flavor,
          pcs_per_box,
          price,
          box_count,
          quantity,
          subtotal
        )
      `)
      .eq('order_code', order_code.toUpperCase())
      .maybeSingle();

    if (error) {
      console.error('[GET /orders/:order_code] dbError:', error.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }
    if (!order) {
      return sendError(res, 404, 'NOT_FOUND', 'Pesanan tidak ditemukan');
    }

    return sendSuccess(res, 200, 'Detail pesanan berhasil diambil', formatOrderResponse(order, order.order_items));
  } catch (err) {
    console.error('[GET /orders/:order_code] unexpectedError:', err);
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
  }
});

// Bila pembeli membatalkan pesanan
router.patch('/:order_code/cancel', validateOrderCodeParam, async (req, res) => {
  try {
    const { order_code } = req.params;

    const { data: order, error: findError } = await supabase
      .from('orders')
      .select('id, order_code, status')
      .eq('order_code', order_code.toUpperCase())
      .maybeSingle();

    if (findError) {
      console.error('[PATCH /orders/:order_code/cancel] findError:', findError.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }
    if (!order) {
      return sendError(res, 404, 'NOT_FOUND', 'Pesanan tidak ditemukan');
    }

    if (order.status !== 'BELUM_DIBAYAR') {
      return sendError(
        res,
        409,
        'INVALID_STATE_TRANSITION',
        `Pesanan dengan status ${order.status} tidak dapat dibatalkan oleh pembeli`
      );
    }

    const { data: updated, error: updateError } = await supabase
      .from('orders')
      .update({ status: 'DIBATALKAN' })
      .eq('id', order.id)
      .eq('status', 'BELUM_DIBAYAR')
      .select('order_code, status')
      .maybeSingle();

    if (updateError) {
      console.error('[PATCH /orders/:order_code/cancel] updateError:', updateError.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }
    if (!updated) {
      return sendError(
        res,
        409,
        'INVALID_STATE_TRANSITION',
        'Status pesanan telah berubah dan tidak dapat dibatalkan oleh pembeli'
      );
    }

    return sendSuccess(res, 200, 'Pesanan berhasil dibatalkan', {
      order_code: updated.order_code,
      status: updated.status
    });
  } catch (err) {
    console.error('[PATCH /orders/:order_code/cancel] unexpectedError:', err);
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
  }
});

// Upload bukti pembayaran
router.post('/:order_code/payment-proof', validateOrderCodeParam, uploadSingleImage('payment_proof'), async (req, res) => {
  try {
    const { order_code } = req.params;

    if (!req.file) {
      return sendError(res, 400, 'VALIDATION_ERROR', 'File bukti pembayaran wajib diunggah');
    }

    // 1. Cari pesanan berdasarkan order_code
    const { data: order, error: findError } = await supabase
      .from('orders')
      .select('id, order_code, status, total_amount')
      .eq('order_code', order_code.toUpperCase())
      .maybeSingle();

    if (findError) {
      console.error('[POST /orders/:order_code/payment-proof] findError:', findError.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }
    if (!order) {
      return sendError(res, 404, 'NOT_FOUND', 'Pesanan tidak ditemukan');
    }

    // 2. Pastikan hanya pesanan BELUM_DIBAYAR yang bisa upload bukti bayar
    if (order.status !== 'BELUM_DIBAYAR') {
      return sendError(
        res,
        409,
        'INVALID_STATE_TRANSITION',
        `Pesanan dengan status ${order.status} tidak dapat mengunggah bukti pembayaran`
      );
    }

    // 3. Upload ke Supabase Storage (bucket: payment-proofs)
    const fileExt = req.file.detectedExt || 'jpg';
    const contentType = req.file.detectedMimeType || req.file.mimetype;
    const filePath = `${order.order_code}-${Date.now()}.${fileExt}`;

    const { error: uploadError } = await supabase.storage
      .from('payment-proofs')
      .upload(filePath, req.file.buffer, {
        contentType,
        upsert: false
      });

    if (uploadError) {
      console.error('[POST /orders/:order_code/payment-proof] uploadError:', uploadError.message);
      return sendError(res, 500, 'STORAGE_ERROR', 'Gagal mengunggah bukti pembayaran ke penyimpanan');
    }

    // 4. Update status & path bukti bayar hanya jika status masih BELUM_DIBAYAR (cegah race condition)
    const { data: updatedOrder, error: updateError } = await supabase
      .from('orders')
      .update({
        payment_proof_path: filePath,
        payment_proof_uploaded_by: 'BUYER',
        payment_proof_uploaded_at: new Date().toISOString(),
        status: 'MENUNGGU_KONFIRMASI'
      })
      .eq('id', order.id)
      .eq('status', 'BELUM_DIBAYAR')
      .select('order_code, status, payment_proof_path')
      .maybeSingle();

    if (updateError || !updatedOrder) {
      // Hapus file yang baru terupload agar tidak menjadi file yatim (orphan) di storage
      const { error: cleanupError } = await supabase.storage
        .from('payment-proofs')
        .remove([filePath]);

      if (cleanupError) {
        console.error('[POST /orders/:order_code/payment-proof] cleanupError:', cleanupError.message);
      }

      if (updateError) {
        console.error('[POST /orders/:order_code/payment-proof] updateError:', updateError.message);
        return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
      }

      return sendError(
        res,
        409,
        'INVALID_STATE_TRANSITION',
        'Status pesanan telah berubah dan tidak dapat mengunggah bukti pembayaran'
      );
    }

    // 5. Ambil nomor WA penjual untuk generate link wa.me
    const { data: store, error: storeError } = await supabase
      .from('store_settings')
      .select('seller_whatsapp')
      .eq('id', 1)
      .maybeSingle();

    if (storeError) {
      console.error('[POST /orders/:order_code/payment-proof] storeError:', storeError.message);
    }

    const sellerWa = normalizeWhatsapp(store?.seller_whatsapp || '6281234567890');
    const formattedTotal = Number(order.total_amount || 0).toLocaleString('id-ID');
    const message = encodeURIComponent(
      `Halo Kue Bu Fili, saya sudah melakukan pembayaran untuk pesanan ${updatedOrder.order_code} sebesar Rp${formattedTotal}. Mohon konfirmasinya ya.`
    );
    const whatsappUrl = `https://wa.me/${sellerWa}?text=${message}`;

    return sendSuccess(res, 200, 'Bukti pembayaran berhasil diunggah', {
      order_code: updatedOrder.order_code,
      status: updatedOrder.status,
      has_payment_proof: Boolean(updatedOrder.payment_proof_path),
      whatsapp_url: whatsappUrl
    });
  } catch (err) {
    console.error('[POST /orders/:order_code/payment-proof] unexpectedError:', err);
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
  }
});

export default router;
