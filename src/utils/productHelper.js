/**
 * Format baris produk beserta variannya menjadi objek respons standar API.
 */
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
