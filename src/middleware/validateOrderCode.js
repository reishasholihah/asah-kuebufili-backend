import { ORDER_CODE_REGEX } from '../utils/orderHelper.js';
import { sendError } from '../utils/response.js';

/**
 * Validasi format parameter :order_code sebelum query ke database.
 */
export function validateOrderCodeParam(req, res, next) {
  if (!ORDER_CODE_REGEX.test(req.params.order_code)) {
    return sendError(res, 404, 'NOT_FOUND', 'Pesanan tidak ditemukan');
  }
  next();
}

export default validateOrderCodeParam;
