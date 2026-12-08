import express from 'express';
import { supabase } from '../config/supabase.js';
import apiKeyMiddleware from '../middleware/apiKey.js';
import { sendSuccess, sendError } from '../utils/response.js';

const router = express.Router();

router.use(apiKeyMiddleware);

const ANALYTICS_STATUSES = ['LUNAS', 'DIPROSES', 'SELESAI'];
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const PAGE_SIZE = 500;

function isValidCalendarDate(dateStr) {
  if (!DATE_REGEX.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function getNextWibDayStartUtcIso(dateStr) {
  const startWib = new Date(`${dateStr}T00:00:00.000+07:00`);
  return new Date(startWib.getTime() + DAY_MS).toISOString();
}

function toWibDateAndHour(isoTimestamp) {
  if (!isoTimestamp) {
    return { order_date: null, order_hour: null };
  }
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    return { order_date: null, order_hour: null };
  }

  const wib = new Date(date.getTime() + WIB_OFFSET_MS);
  const yyyy = wib.getUTCFullYear();
  const mm = String(wib.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(wib.getUTCDate()).padStart(2, '0');

  return {
    order_date: `${yyyy}-${mm}-${dd}`,
    order_hour: wib.getUTCHours()
  };
}

// Data pesanan untuk dashboard analytics (1 baris per item produk, tanpa data pribadi pelanggan)
router.get('/orders', async (req, res) => {
  try {
    if (
      (req.query.start_date !== undefined && typeof req.query.start_date !== 'string') ||
      (req.query.end_date !== undefined && typeof req.query.end_date !== 'string')
    ) {
      return sendError(
        res,
        400,
        'VALIDATION_ERROR',
        'Parameter start_date dan end_date hanya boleh dikirim satu kali'
      );
    }

    const startDate =
      typeof req.query.start_date === 'string' ? req.query.start_date.trim() : '';
    const endDate =
      typeof req.query.end_date === 'string' ? req.query.end_date.trim() : '';

    if (startDate && !isValidCalendarDate(startDate)) {
      return sendError(
        res,
        400,
        'VALIDATION_ERROR',
        'Format start_date harus YYYY-MM-DD yang valid'
      );
    }

    if (endDate && !isValidCalendarDate(endDate)) {
      return sendError(
        res,
        400,
        'VALIDATION_ERROR',
        'Format end_date harus YYYY-MM-DD yang valid'
      );
    }

    if (startDate && endDate && startDate > endDate) {
      return sendError(
        res,
        400,
        'VALIDATION_ERROR',
        'start_date tidak boleh lebih besar dari end_date'
      );
    }

    const startUtcIso = startDate
      ? new Date(`${startDate}T00:00:00.000+07:00`).toISOString()
      : null;
    const endExclusiveUtcIso = endDate ? getNextWibDayStartUtcIso(endDate) : null;

    const orders = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      let query = supabase
        .from('orders')
        .select(`
          order_code,
          status,
          payment_proof_path,
          created_at,
          order_items (
            product_name,
            flavor,
            pcs_per_box,
            box_count,
            quantity,
            subtotal
          )
        `)
        .in('status', ANALYTICS_STATUSES)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, from + PAGE_SIZE - 1);

      if (startUtcIso) {
        query = query.gte('created_at', startUtcIso);
      }

      if (endExclusiveUtcIso) {
        query = query.lt('created_at', endExclusiveUtcIso);
      }

      const { data: batch, error } = await query;

      if (error) {
        console.error('[GET /analytics/orders] dbError:', error.message);
        return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
      }

      if (batch && batch.length > 0) {
        orders.push(...batch);
      }

      if (!batch || batch.length < PAGE_SIZE) {
        break;
      }
    }

    const rows = [];
    for (const order of orders) {
      const { order_date, order_hour } = toWibDateAndHour(order.created_at);
      const isHistorical =
        order.order_code?.startsWith('HIS-') ||
        order.payment_proof_path === 'historical-import';
      for (const item of order.order_items || []) {
        rows.push({
          order_code: order.order_code,
          order_date,
          order_hour: isHistorical ? null : order_hour,
          product_name: item.product_name,
          flavor: item.flavor ?? null,
          pcs_per_box: item.pcs_per_box ?? null,
          box_count: item.box_count ?? null,
          quantity: item.quantity,
          revenue: item.subtotal,
          status: order.status
        });
      }
    }

    return sendSuccess(res, 200, 'Data analytics pesanan berhasil diambil', rows);
  } catch (err) {
    console.error('[GET /analytics/orders] unexpectedError:', err);
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
  }
});

export default router;
