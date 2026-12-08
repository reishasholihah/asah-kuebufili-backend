const PRODUCT_IMAGE_BUCKET_MARKER = '/storage/v1/object/public/product-images/';

//Format baris produk beserta variannya menjadi objek respons standar API.
export function formatProduct(product) {
  return {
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
  };
}

// Parse field variants dari multipart/form-data (JSON string) atau JSON array.
export function parseVariantsInput(rawVariants) {
  if (rawVariants === undefined) {
    return { provided: false, value: undefined, error: null };
  }

  if (typeof rawVariants === 'string') {
    const trimmed = rawVariants.trim();
    if (!trimmed) {
      return { provided: true, value: [], error: null };
    }
    try {
      const parsed = JSON.parse(trimmed);
      return { provided: true, value: parsed, error: null };
    } catch {
      return {
        provided: true,
        value: null,
        error: 'Format JSON variants tidak valid'
      };
    }
  }

  return { provided: true, value: rawVariants, error: null };
}

// Cek apakah terdapat kombinasi flavor + pcs_per_box yang duplikat (case-insensitive).
export function hasDuplicateVariantCombination(variants) {
  const seen = new Set();
  for (const variant of variants) {
    const key = `${variant.flavor.trim().toLowerCase()}:${variant.pcs_per_box}`;
    if (seen.has(key)) {
      return true;
    }
    seen.add(key);
  }
  return false;
}

// Ekstrak path objek di bucket 'product-images' dari public URL Supabase.
export function extractProductImagePath(imageUrl) {
  if (!imageUrl || typeof imageUrl !== 'string') return null;
  const idx = imageUrl.indexOf(PRODUCT_IMAGE_BUCKET_MARKER);
  if (idx === -1) return null;

  const rawPath = imageUrl.slice(idx + PRODUCT_IMAGE_BUCKET_MARKER.length).split('?')[0];
  return rawPath ? decodeURIComponent(rawPath) : null;
}
