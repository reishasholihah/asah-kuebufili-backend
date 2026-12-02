import express from 'express';
import { supabase } from '../config/supabase.js';
import { sendSuccess, sendError } from '../utils/response.js';
import { formatProduct } from '../utils/productHelper.js';

const router = express.Router();

router.get('/', async (req, res) => {
  try {
    const { search } = req.query;

    let query = supabase
      .from('products')
      .select(`
        id,
        name,
        description,
        image_url,
        is_available,
        product_variants (
          id,
          flavor,
          pcs_per_box,
          price
        )
      `)
      .eq('is_available', true)
      .order('created_at', { ascending: true });

    if (search && search.trim() !== '') {
      query = query.ilike('name', `%${search.trim()}%`);
    }

    const { data, error } = await query;

    if (error) {
      console.error('[GET /products] dbError:', error.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }

    const formattedProducts = (data || []).map(formatProduct);

    return sendSuccess(res, 200, 'Daftar produk berhasil diambil', formattedProducts);
  } catch (err) {
    console.error('[GET /products] unexpectedError:', err);
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
  }
});

export default router;