import express from 'express';
import Joi from 'joi';
import { supabase } from '../config/supabase.js';
import authMiddleware from '../middleware/auth.js';
import { uploadSingleImage } from '../middleware/upload.js';
import { sendSuccess, sendError } from '../utils/response.js';
import {
  formatProduct,
  parseVariantsInput,
  hasDuplicateVariantCombination,
  extractProductImagePath
} from '../utils/productHelper.js';

const router = express.Router();

router.use(authMiddleware);

const PRODUCT_SELECT = `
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
`;

const uuidParamSchema = Joi.string().uuid().required();

const variantItemSchema = Joi.object({
  id: Joi.string().uuid().optional(),
  flavor: Joi.string().trim().min(1).max(50).required(),
  pcs_per_box: Joi.number().integer().min(1).max(100000).required(),
  price: Joi.number().integer().min(1).max(2000000000).required()
});

const createProductSchema = Joi.object({
  name: Joi.string().trim().min(1).max(100).required(),
  description: Joi.string().trim().max(1000).allow('', null).optional(),
  is_available: Joi.boolean().default(true),
  variants: Joi.array().min(1).items(variantItemSchema).required()
}).required();

const updateProductSchema = Joi.object({
  name: Joi.string().trim().min(1).max(100).optional(),
  description: Joi.string().trim().max(1000).allow('', null).optional(),
  is_available: Joi.boolean().optional(),
  variants: Joi.array().min(1).items(variantItemSchema).optional()
});

function optionalUploadProductImage(req, res, next) {
  if (req.is('multipart/form-data')) {
    return uploadSingleImage('image')(req, res, next);
  }
  return next();
}

function validateUuidParam(req, res, next) {
  const { error } = uuidParamSchema.validate(req.params.id);
  if (error) {
    return sendError(res, 404, 'NOT_FOUND', 'Produk tidak ditemukan');
  }
  return next();
}

async function uploadProductImageToStorage(file) {
  const fileExt = file.detectedExt || 'jpg';
  const contentType = file.detectedMimeType || file.mimetype;
  const filePath = `product-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${fileExt}`;

  const { error: uploadError } = await supabase.storage
    .from('product-images')
    .upload(filePath, file.buffer, {
      contentType,
      upsert: false
    });

  if (uploadError) {
    return { error: uploadError, filePath: null, publicUrl: null };
  }

  const { data: publicUrlData } = supabase.storage
    .from('product-images')
    .getPublicUrl(filePath);

  return { error: null, filePath, publicUrl: publicUrlData.publicUrl };
}

async function removeProductImageFromStorage(filePath, contextLabel) {
  if (!filePath) return;
  const { error } = await supabase.storage.from('product-images').remove([filePath]);
  if (error) {
    console.error(`[${contextLabel}] removeStorageError:`, error.message);
  }
}

/**
 * Rencanakan sinkronisasi varian produk pada PUT dalam 2 tahap:
 * 1) Cocokkan varian yang membawa ID, 2) Cocokkan sisa varian lewat flavor + pcs_per_box.
 * Sekaligus cek FK order_items sebelum ada mutasi DB/storage.
 */
async function prepareVariantSyncPlan(productId, existingVariants, incomingVariants) {
  const existingById = new Map(existingVariants.map((v) => [v.id, v]));
  const existingByKey = new Map(
    existingVariants.map((v) => [`${v.flavor.trim().toLowerCase()}:${v.pcs_per_box}`, v])
  );

  const matchedIds = new Set();
  const matchedByIndex = new Array(incomingVariants.length).fill(null);

  // Tahap 1: utamakan pencocokan berdasarkan ID agar tidak tertukar dengan item baru tanpa ID
  for (let i = 0; i < incomingVariants.length; i++) {
    const variant = incomingVariants[i];
    if (variant.id && existingById.has(variant.id) && !matchedIds.has(variant.id)) {
      const matched = existingById.get(variant.id);
      matchedIds.add(matched.id);
      matchedByIndex[i] = matched;
    }
  }

  // Tahap 2: cocokkan sisa item tanpa ID berdasarkan flavor + pcs_per_box
  for (let i = 0; i < incomingVariants.length; i++) {
    if (matchedByIndex[i]) continue;
    const variant = incomingVariants[i];
    const key = `${variant.flavor.trim().toLowerCase()}:${variant.pcs_per_box}`;
    const candidate = existingByKey.get(key);
    if (candidate && !matchedIds.has(candidate.id)) {
      matchedIds.add(candidate.id);
      matchedByIndex[i] = candidate;
    }
  }

  const toUpdate = [];
  const toInsert = [];

  for (let i = 0; i < incomingVariants.length; i++) {
    const variant = incomingVariants[i];
    const matched = matchedByIndex[i];
    if (matched) {
      toUpdate.push({
        id: matched.id,
        flavor: variant.flavor,
        pcs_per_box: variant.pcs_per_box,
        price: variant.price
      });
    } else {
      toInsert.push({
        product_id: productId,
        flavor: variant.flavor,
        pcs_per_box: variant.pcs_per_box,
        price: variant.price
      });
    }
  }

  const toDeleteIds = existingVariants
    .filter((v) => !matchedIds.has(v.id))
    .map((v) => v.id);

  if (toDeleteIds.length > 0) {
    const { data: referencedItems, error: refError } = await supabase
      .from('order_items')
      .select('variant_id')
      .in('variant_id', toDeleteIds)
      .limit(1);

    if (refError) {
      return { error: { status: 500, code: 'INTERNAL_SERVER_ERROR', message: 'Terjadi kesalahan pada server', detail: refError.message }, plan: null };
    }
    if (referencedItems && referencedItems.length > 0) {
      return {
        error: {
          status: 409,
          code: 'INVALID_STATE_TRANSITION',
          message: 'Varian yang sudah pernah dipesan tidak dapat dihapus'
        },
        plan: null
      };
    }
  }

  return { error: null, plan: { toUpdate, toInsert, toDeleteIds } };
}

async function applyVariantSyncPlan(productId, { toUpdate, toInsert, toDeleteIds }) {
  for (const item of toUpdate) {
    const { error: updErr } = await supabase
      .from('product_variants')
      .update({
        flavor: item.flavor,
        pcs_per_box: item.pcs_per_box,
        price: item.price
      })
      .eq('id', item.id)
      .eq('product_id', productId);

    if (updErr) {
      return { status: 500, code: 'INTERNAL_SERVER_ERROR', message: 'Terjadi kesalahan pada server', detail: updErr.message };
    }
  }

  if (toDeleteIds.length > 0) {
    const { error: delErr } = await supabase
      .from('product_variants')
      .delete()
      .in('id', toDeleteIds)
      .eq('product_id', productId);

    if (delErr) {
      if (delErr.code === '23503') {
        return {
          status: 409,
          code: 'INVALID_STATE_TRANSITION',
          message: 'Varian yang sudah pernah dipesan tidak dapat dihapus'
        };
      }
      return { status: 500, code: 'INTERNAL_SERVER_ERROR', message: 'Terjadi kesalahan pada server', detail: delErr.message };
    }
  }

  if (toInsert.length > 0) {
    const { error: insErr } = await supabase.from('product_variants').insert(toInsert);
    if (insErr) {
      return { status: 500, code: 'INTERNAL_SERVER_ERROR', message: 'Terjadi kesalahan pada server', detail: insErr.message };
    }
  }

  return null;
}

async function softDeleteProduct(res, productId) {
  const { error: softDeleteError } = await supabase
    .from('products')
    .update({ is_available: false, updated_at: new Date().toISOString() })
    .eq('id', productId);

  if (softDeleteError) {
    console.error('[DELETE /admin/products/:id] softDeleteError:', softDeleteError.message);
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
  }

  return sendSuccess(res, 200, 'Produk dinonaktifkan karena sudah pernah dipesan', {
    id: productId,
    is_available: false,
    deleted_type: 'soft_delete'
  });
}

// Ambil semua produk admin termasuk yang nonaktif (is_available = false)
router.get('/', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('products')
      .select(PRODUCT_SELECT)
      .order('created_at', { ascending: true })
      .order('created_at', { referencedTable: 'product_variants', ascending: true });

    if (error) {
      console.error('[GET /admin/products] dbError:', error.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }

    return sendSuccess(res, 200, 'Daftar produk admin berhasil diambil', (data || []).map(formatProduct));
  } catch (err) {
    console.error('[GET /admin/products] unexpectedError:', err);
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
  }
});

// Tambah produk baru beserta variannya (multipart/form-data)
router.post('/', uploadSingleImage('image'), async (req, res) => {
  let uploadedFilePath = null;

  try {
    const rawBody = req.body || {};
    const parsedVariants = parseVariantsInput(rawBody.variants);
    if (parsedVariants.error) {
      return sendError(res, 400, 'VALIDATION_ERROR', parsedVariants.error);
    }

    const payloadToValidate = {
      name: rawBody.name,
      description: rawBody.description,
      is_available: rawBody.is_available,
      variants: parsedVariants.value
    };

    const { error: validationError, value } = createProductSchema.validate(payloadToValidate, {
      abortEarly: false
    });
    if (validationError) {
      const details = validationError.details.map((d) => d.message);
      return sendError(res, 400, 'VALIDATION_ERROR', 'Data produk tidak valid', details);
    }

    if (hasDuplicateVariantCombination(value.variants)) {
      return sendError(
        res,
        400,
        'VALIDATION_ERROR',
        'Kombinasi rasa dan isi per kotak tidak boleh duplikat dalam satu produk'
      );
    }

    let imageUrl = null;
    if (req.file) {
      const uploadResult = await uploadProductImageToStorage(req.file);
      if (uploadResult.error) {
        console.error('[POST /admin/products] uploadError:', uploadResult.error.message);
        return sendError(res, 500, 'STORAGE_ERROR', 'Gagal mengunggah gambar produk ke penyimpanan');
      }
      uploadedFilePath = uploadResult.filePath;
      imageUrl = uploadResult.publicUrl;
    }

    const { data: createdProduct, error: productError } = await supabase
      .from('products')
      .insert({
        name: value.name,
        description: value.description || null,
        image_url: imageUrl,
        is_available: value.is_available
      })
      .select('id')
      .single();

    if (productError) {
      await removeProductImageFromStorage(uploadedFilePath, 'POST /admin/products');
      console.error('[POST /admin/products] productError:', productError.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }

    const variantRows = value.variants.map((v) => ({
      product_id: createdProduct.id,
      flavor: v.flavor,
      pcs_per_box: v.pcs_per_box,
      price: v.price
    }));

    const { error: variantsError } = await supabase.from('product_variants').insert(variantRows);

    if (variantsError) {
      await supabase.from('products').delete().eq('id', createdProduct.id);
      await removeProductImageFromStorage(uploadedFilePath, 'POST /admin/products');
      console.error('[POST /admin/products] variantsError:', variantsError.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }

    const { data: fullProduct, error: fetchError } = await supabase
      .from('products')
      .select(PRODUCT_SELECT)
      .eq('id', createdProduct.id)
      .order('created_at', { referencedTable: 'product_variants', ascending: true })
      .single();

    if (fetchError) {
      console.error('[POST /admin/products] fetchError:', fetchError.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }

    return sendSuccess(res, 201, 'Produk berhasil ditambahkan', formatProduct(fullProduct));
  } catch (err) {
    await removeProductImageFromStorage(uploadedFilePath, 'POST /admin/products');
    console.error('[POST /admin/products] unexpectedError:', err);
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
  }
});

// Ubah produk (mendukung multipart/form-data maupun application/json)
router.put('/:id', validateUuidParam, optionalUploadProductImage, async (req, res) => {
  let newlyUploadedPath = null;

  try {
    const { id } = req.params;

    const { data: existingProduct, error: findError } = await supabase
      .from('products')
      .select(PRODUCT_SELECT)
      .eq('id', id)
      .maybeSingle();

    if (findError) {
      console.error('[PUT /admin/products/:id] findError:', findError.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }
    if (!existingProduct) {
      return sendError(res, 404, 'NOT_FOUND', 'Produk tidak ditemukan');
    }

    const rawBody = req.body || {};
    const parsedVariants = parseVariantsInput(rawBody.variants);
    if (parsedVariants.error) {
      return sendError(res, 400, 'VALIDATION_ERROR', parsedVariants.error);
    }

    const payloadToValidate = {};
    if (rawBody.name !== undefined) payloadToValidate.name = rawBody.name;
    if (rawBody.description !== undefined) payloadToValidate.description = rawBody.description;
    if (rawBody.is_available !== undefined) payloadToValidate.is_available = rawBody.is_available;
    if (parsedVariants.provided) payloadToValidate.variants = parsedVariants.value;

    if (Object.keys(payloadToValidate).length === 0 && !req.file) {
      return sendError(res, 400, 'VALIDATION_ERROR', 'Minimal satu data produk harus diperbarui');
    }

    const { error: validationError, value } = updateProductSchema.validate(payloadToValidate, {
      abortEarly: false
    });
    if (validationError) {
      const details = validationError.details.map((d) => d.message);
      return sendError(res, 400, 'VALIDATION_ERROR', 'Data perubahan produk tidak valid', details);
    }

    if (value.variants && hasDuplicateVariantCombination(value.variants)) {
      return sendError(
        res,
        400,
        'VALIDATION_ERROR',
        'Kombinasi rasa dan isi per kotak tidak boleh duplikat dalam satu produk'
      );
    }

    let variantSyncPlan = null;
    if (value.variants) {
      const prepared = await prepareVariantSyncPlan(
        id,
        existingProduct.product_variants || [],
        value.variants
      );
      if (prepared.error) {
        if (prepared.error.detail) {
          console.error('[PUT /admin/products/:id] prepareVariantsError:', prepared.error.detail);
        }
        return sendError(res, prepared.error.status, prepared.error.code, prepared.error.message);
      }
      variantSyncPlan = prepared.plan;
    }

    const updateFields = { updated_at: new Date().toISOString() };
    if (value.name !== undefined) updateFields.name = value.name;
    if (value.description !== undefined) updateFields.description = value.description || null;
    if (value.is_available !== undefined) updateFields.is_available = value.is_available;

    if (req.file) {
      const uploadResult = await uploadProductImageToStorage(req.file);
      if (uploadResult.error) {
        console.error('[PUT /admin/products/:id] uploadError:', uploadResult.error.message);
        return sendError(res, 500, 'STORAGE_ERROR', 'Gagal mengunggah gambar produk ke penyimpanan');
      }
      newlyUploadedPath = uploadResult.filePath;
      updateFields.image_url = uploadResult.publicUrl;
    }

    const { error: updateError } = await supabase
      .from('products')
      .update(updateFields)
      .eq('id', id);

    if (updateError) {
      await removeProductImageFromStorage(newlyUploadedPath, 'PUT /admin/products/:id');
      console.error('[PUT /admin/products/:id] updateError:', updateError.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }

    if (variantSyncPlan) {
      const syncErr = await applyVariantSyncPlan(id, variantSyncPlan);
      if (syncErr) {
        if (syncErr.detail) {
          console.error('[PUT /admin/products/:id] applyVariantsError:', syncErr.detail);
        }
        return sendError(res, syncErr.status, syncErr.code, syncErr.message);
      }
    }

    if (newlyUploadedPath) {
      const oldImagePath = extractProductImagePath(existingProduct.image_url);
      if (oldImagePath && oldImagePath !== newlyUploadedPath) {
        await removeProductImageFromStorage(oldImagePath, 'PUT /admin/products/:id');
      }
    }

    const { data: updatedProduct, error: fetchError } = await supabase
      .from('products')
      .select(PRODUCT_SELECT)
      .eq('id', id)
      .order('created_at', { referencedTable: 'product_variants', ascending: true })
      .single();

    if (fetchError) {
      console.error('[PUT /admin/products/:id] fetchError:', fetchError.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }

    return sendSuccess(res, 200, 'Produk berhasil diperbarui', formatProduct(updatedProduct));
  } catch (err) {
    await removeProductImageFromStorage(newlyUploadedPath, 'PUT /admin/products/:id');
    console.error('[PUT /admin/products/:id] unexpectedError:', err);
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
  }
});

// Hapus produk (atau soft delete jika sudah pernah dipesan)
router.delete('/:id', validateUuidParam, async (req, res) => {
  try {
    const { id } = req.params;

    const { data: product, error: findError } = await supabase
      .from('products')
      .select('id, name, image_url, is_available')
      .eq('id', id)
      .maybeSingle();

    if (findError) {
      console.error('[DELETE /admin/products/:id] findError:', findError.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }
    if (!product) {
      return sendError(res, 404, 'NOT_FOUND', 'Produk tidak ditemukan');
    }

    const { data: orderedRef, error: refError } = await supabase
      .from('order_items')
      .select('id')
      .eq('product_id', id)
      .limit(1);

    if (refError) {
      console.error('[DELETE /admin/products/:id] refError:', refError.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }

    if (orderedRef && orderedRef.length > 0) {
      return softDeleteProduct(res, product.id);
    }

    const { error: deleteVariantsError } = await supabase
      .from('product_variants')
      .delete()
      .eq('product_id', id);

    if (deleteVariantsError) {
      if (deleteVariantsError.code === '23503') {
        return softDeleteProduct(res, product.id);
      }
      console.error('[DELETE /admin/products/:id] deleteVariantsError:', deleteVariantsError.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }

    const { error: deleteProductError } = await supabase
      .from('products')
      .delete()
      .eq('id', id);

    if (deleteProductError) {
      if (deleteProductError.code === '23503') {
        return softDeleteProduct(res, product.id);
      }
      console.error('[DELETE /admin/products/:id] deleteProductError:', deleteProductError.message);
      return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
    }

    const imagePath = extractProductImagePath(product.image_url);
    await removeProductImageFromStorage(imagePath, 'DELETE /admin/products/:id');

    return sendSuccess(res, 200, 'Produk berhasil dihapus', {
      id: product.id,
      deleted_type: 'hard_delete'
    });
  } catch (err) {
    console.error('[DELETE /admin/products/:id] unexpectedError:', err);
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
  }
});

export default router;
