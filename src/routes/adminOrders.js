import express from 'express';
import Joi from 'joi';
import { supabase } from '../config/supabase.js';
import authMiddleware from '../middleware/auth.js';
import { uploadSingleImage } from '../middleware/upload.js';
import { validateOrderCodeParam } from '../middleware/validateOrderCode.js';
import { sendSuccess, sendError } from '../utils/response.js';
import { normalizeWhatsapp } from '../utils/orderHelper.js';

const router = express.Router();

router.use(authMiddleware);

const VALID_STATUSES = [
  'BELUM_DIBAYAR',
  'MENUNGGU_KONFIRMASI',
  'LUNAS',
  'DIPROSES',
  'SELESAI',
  'DIBATALKAN'
];

const ALLOWED_TRANSITIONS = {
  BELUM_DIBAYAR: ['DIBATALKAN'],
  MENUNGGU_KONFIRMASI: ['LUNAS', 'DIBATALKAN'],
  LUNAS: ['DIPROSES', 'DIBATALKAN'],
  DIPROSES: ['SELESAI', 'DIBATALKAN'],
  SELESAI: [],
  DIBATALKAN: []
};

const PAYMENT_PROOF_UPLOAD_STATUSES = ['BELUM_DIBAYAR', 'MENUNGGU_KONFIRMASI'];
const SIGNED_URL_EXPIRES_IN_SECONDS = 3600;

const updateOrderStatusSchema = Joi.object({
  status: Joi.string()
    .valid(...VALID_STATUSES)
    .required(),
  cancel_reason: Joi.string().trim().max(200).allow('', null).optional()
}).required();

/**
 * Buat signed URL sementara untuk bukti pembayaran di bucket private 'payment-proofs'.
 */
async function createPaymentProofSignedUrl(filePath) {
  if (!filePath) return null;
  const { data, error } = await supabase.storage
    .from('payment-proofs')
    .createSignedUrl(filePath, SIGNED_URL_EXPIRES_IN_SECONDS);

  if (error) {
    console.error('[adminOrders] createSignedUrl error:', error.message);
    return null;
  }
  return data?.signedUrl || null;
}

/**
 * Buat link wa.me ke pembeli untuk notifikasi status LUNAS atau SELESAI.
 */
function buildBuyerWhatsappRedirectUrl(order, targetStatus) {
  if (targetStatus !== 'LUNAS' && targetStatus !== 'SELESAI') {
    return null;
  }

  const buyerWa = normalizeWhatsapp(order.customer_wa);
  const formattedTotal = Number(order.total_amount || 0).toLocaleString('id-ID');

  const message =
    targetStatus === 'LUNAS'
      ? `Halo Kak ${order.customer_name}, pembayaran untuk pesanan ${order.order_code} sebesar Rp${formattedTotal} sudah kami terima (LUNAS). Pesanan sedang kami siapkan ya!`
      : `Halo Kak ${order.customer_name}, pesanan ${order.order_code} sudah SELESAI dan siap diambil di toko Kue Bu Fili. Terima kasih!`;

  return `https://wa.me/${buyerWa}?text=${encodeURIComponent(message)}`;
}

// Daftar pesanan admin + jumlah notifikasi belum dibaca (lonceng)
router.get('/', async (req, res) => {
  try {
    const rawStatus = req.query.status;
    let statusFilter = null;

    if (typeof rawStatus === 'string' && rawStatus.trim() !== '') {
      statusFilter = rawStatus.trim().toUpperCase();
      if (!VALID_STATUSES.includes(statusFilter)) {
        return sendError(res, 400, 'VALIDATION_ERROR', 'Filter status pesanan tidak valid');
      }
    }

    let listQuery = supabase
      .from('orders')
      .select('order_code, customer_name, customer_wa, total_amount, status, is_seen, created_at')
      .order('created_at', { ascending: false });

    if (statusFilter) {
      listQuery = listQuery.eq('status', statusFilter);
    }

    const unreadQuery = supabase
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'MENUNGGU_KONFIRMASI')
      .eq('is_seen', false);

    const [listResult, unreadResult] = await Promise.all([listQuery, unreadQuery]);

    if (listResult.error || unreadResult.error) {
      console.error(
        '[GET /admin/orders] dbError:',
        listResult.error?.message || unreadResult.error?.message
      );
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }

    return sendSuccess(res, 200, 'Daftar pesanan admin berhasil diambil', {
      unread_notification_count: unreadResult.count || 0,
      orders: listResult.data || []
    });
  } catch (err) {
    console.error('[GET /admin/orders] unexpectedError:', err);
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
  }
});

// Detail pesanan admin (sekaligus menandai is_seen = true)
router.get('/:order_code', validateOrderCodeParam, async (req, res) => {
  try {
    const orderCode = req.params.order_code.toUpperCase();

    const { data: order, error } = await supabase
      .from('orders')
      .select(`
        id,
        order_code,
        status,
        customer_name,
        customer_wa,
        notes,
        total_amount,
        payment_proof_path,
        payment_proof_uploaded_by,
        payment_proof_uploaded_at,
        is_seen,
        cancel_reason,
        created_at,
        updated_at,
        order_items (
          id,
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
      .eq('order_code', orderCode)
      .maybeSingle();

    if (error) {
      console.error('[GET /admin/orders/:order_code] dbError:', error.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }
    if (!order) {
      return sendError(res, 404, 'NOT_FOUND', 'Pesanan tidak ditemukan');
    }

    let isSeen = order.is_seen;
    if (!isSeen) {
      const { error: seenError } = await supabase
        .from('orders')
        .update({ is_seen: true, updated_at: new Date().toISOString() })
        .eq('id', order.id)
        .eq('is_seen', false);

      if (seenError) {
        console.error('[GET /admin/orders/:order_code] seenError:', seenError.message);
      } else {
        isSeen = true;
      }
    }

    const paymentProofUrl = await createPaymentProofSignedUrl(order.payment_proof_path);

    return sendSuccess(res, 200, 'Detail pesanan admin berhasil diambil', {
      order_code: order.order_code,
      status: order.status,
      customer_name: order.customer_name,
      customer_wa: order.customer_wa,
      notes: order.notes,
      items: order.order_items || [],
      total_amount: order.total_amount,
      has_payment_proof: Boolean(order.payment_proof_path),
      payment_proof_url: paymentProofUrl,
      payment_proof_uploaded_by: order.payment_proof_uploaded_by,
      payment_proof_uploaded_at: order.payment_proof_uploaded_at,
      is_seen: isSeen,
      cancel_reason: order.cancel_reason,
      created_at: order.created_at,
      updated_at: order.updated_at
    });
  } catch (err) {
    console.error('[GET /admin/orders/:order_code] unexpectedError:', err);
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
  }
});

// Unggah bukti pembayaran oleh admin atas nama pembeli
router.post(
  '/:order_code/payment-proof',
  validateOrderCodeParam,
  uploadSingleImage('payment_proof'),
  async (req, res) => {
    try {
      if (!req.file) {
        return sendError(res, 400, 'VALIDATION_ERROR', 'File bukti pembayaran wajib diunggah');
      }

      const orderCode = req.params.order_code.toUpperCase();

      const { data: order, error: findError } = await supabase
        .from('orders')
        .select('id, order_code, status, payment_proof_path')
        .eq('order_code', orderCode)
        .maybeSingle();

      if (findError) {
        console.error('[POST /admin/orders/:order_code/payment-proof] findError:', findError.message);
        return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
      }
      if (!order) {
        return sendError(res, 404, 'NOT_FOUND', 'Pesanan tidak ditemukan');
      }

      if (!PAYMENT_PROOF_UPLOAD_STATUSES.includes(order.status)) {
        return sendError(
          res,
          409,
          'INVALID_STATE_TRANSITION',
          `Pesanan dengan status ${order.status} tidak dapat mengunggah bukti pembayaran`
        );
      }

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
        console.error('[POST /admin/orders/:order_code/payment-proof] uploadError:', uploadError.message);
        return sendError(res, 500, 'STORAGE_ERROR', 'Gagal mengunggah bukti pembayaran ke penyimpanan');
      }

      const nowIso = new Date().toISOString();
      const { data: updatedOrder, error: updateError } = await supabase
        .from('orders')
        .update({
          payment_proof_path: filePath,
          payment_proof_uploaded_by: 'ADMIN',
          payment_proof_uploaded_at: nowIso,
          status: 'MENUNGGU_KONFIRMASI',
          is_seen: true,
          updated_at: nowIso
        })
        .eq('id', order.id)
        .in('status', PAYMENT_PROOF_UPLOAD_STATUSES)
        .select('order_code, status, payment_proof_path, payment_proof_uploaded_by, is_seen')
        .maybeSingle();

      if (updateError || !updatedOrder) {
        const { error: cleanupError } = await supabase.storage
          .from('payment-proofs')
          .remove([filePath]);
        if (cleanupError) {
          console.error('[POST /admin/orders/:order_code/payment-proof] cleanupError:', cleanupError.message);
        }

        if (updateError) {
          console.error('[POST /admin/orders/:order_code/payment-proof] updateError:', updateError.message);
          return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
        }

        return sendError(
          res,
          409,
          'INVALID_STATE_TRANSITION',
          'Status pesanan telah berubah dan tidak dapat mengunggah bukti pembayaran'
        );
      }

      if (order.payment_proof_path && order.payment_proof_path !== filePath) {
        const { error: removeOldError } = await supabase.storage
          .from('payment-proofs')
          .remove([order.payment_proof_path]);
        if (removeOldError) {
          console.error('[POST /admin/orders/:order_code/payment-proof] removeOldError:', removeOldError.message);
        }
      }

      const paymentProofUrl = await createPaymentProofSignedUrl(updatedOrder.payment_proof_path);

      return sendSuccess(res, 200, 'Bukti pembayaran berhasil diunggah oleh admin', {
        order_code: updatedOrder.order_code,
        status: updatedOrder.status,
        has_payment_proof: Boolean(updatedOrder.payment_proof_path),
        payment_proof_url: paymentProofUrl,
        payment_proof_uploaded_by: updatedOrder.payment_proof_uploaded_by,
        is_seen: updatedOrder.is_seen
      });
    } catch (err) {
      console.error('[POST /admin/orders/:order_code/payment-proof] unexpectedError:', err);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }
  }
);

// Ubah status pesanan oleh admin (urutan ketat atau dibatalkan)
router.patch('/:order_code/status', validateOrderCodeParam, async (req, res) => {
  try {
    const { error: validationError, value } = updateOrderStatusSchema.validate(req.body, {
      abortEarly: false
    });
    if (validationError) {
      const details = validationError.details.map((d) => d.message);
      return sendError(res, 400, 'VALIDATION_ERROR', 'Data perubahan status tidak valid', details);
    }

    const orderCode = req.params.order_code.toUpperCase();
    const targetStatus = value.status;

    const { data: order, error: findError } = await supabase
      .from('orders')
      .select('id, order_code, status, customer_name, customer_wa, total_amount, payment_proof_path')
      .eq('order_code', orderCode)
      .maybeSingle();

    if (findError) {
      console.error('[PATCH /admin/orders/:order_code/status] findError:', findError.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }
    if (!order) {
      return sendError(res, 404, 'NOT_FOUND', 'Pesanan tidak ditemukan');
    }

    const allowedNext = ALLOWED_TRANSITIONS[order.status] || [];
    if (!allowedNext.includes(targetStatus)) {
      return sendError(
        res,
        409,
        'INVALID_STATE_TRANSITION',
        `Status pesanan tidak dapat diubah dari ${order.status} ke ${targetStatus}`
      );
    }

    if (targetStatus === 'LUNAS' && !order.payment_proof_path) {
      return sendError(
        res,
        409,
        'INVALID_STATE_TRANSITION',
        'Pesanan tidak dapat diubah menjadi LUNAS sebelum ada bukti pembayaran'
      );
    }

    const updatePayload = {
      status: targetStatus,
      updated_at: new Date().toISOString()
    };
    if (targetStatus === 'DIBATALKAN' && value.cancel_reason) {
      updatePayload.cancel_reason = value.cancel_reason;
    }

    const { data: updated, error: updateError } = await supabase
      .from('orders')
      .update(updatePayload)
      .eq('id', order.id)
      .eq('status', order.status)
      .select('order_code, status')
      .maybeSingle();

    if (updateError) {
      console.error('[PATCH /admin/orders/:order_code/status] updateError:', updateError.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }
    if (!updated) {
      return sendError(
        res,
        409,
        'INVALID_STATE_TRANSITION',
        'Status pesanan telah berubah dan tidak dapat diperbarui'
      );
    }

    return sendSuccess(res, 200, 'Status pesanan berhasil diperbarui', {
      order_code: updated.order_code,
      status: updated.status,
      whatsapp_redirect_url: buildBuyerWhatsappRedirectUrl(order, targetStatus)
    });
  } catch (err) {
    console.error('[PATCH /admin/orders/:order_code/status] unexpectedError:', err);
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
  }
});

export default router;
