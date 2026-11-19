import express from 'express';
import { supabase } from '../config/supabase.js';
import { sendSuccess, sendError } from '../utils/response.js';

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
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', error.message);
    }

    const formattedProducts = data.map((product) => ({
      id: product.id,
      name: product.name,
      description: product.description,
      image_url: product.image_url,
      is_available: product.is_available,
      variants: (product.product_variants || []).map((v) => ({
        id: v.id,
        name: `${v.flavor} - ${v.pcs_per_box} pcs`,
        flavor: v.flavor,
        pcs_per_box: v.pcs_per_box,
        price: v.price
      }))
    }));

    return sendSuccess(res, 200, 'Daftar produk berhasil diambil', formattedProducts);
  } catch (err) {
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
  }
});

export default router;