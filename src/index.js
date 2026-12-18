import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import storeRoutes from './routes/store.js';
import productRoutes from './routes/products.js';
import orderRoutes from './routes/orders.js';
import authRoutes from './routes/auth.js';
import adminStoreRoutes from './routes/adminStore.js';
import adminOrdersRoutes from './routes/adminOrders.js';
import adminProductsRoutes from './routes/adminProducts.js';
import analyticsRoutes from './routes/analytics.js';
import webhookRoutes from './routes/webhook.js';
import internalRoutes from './routes/internal.js';
import { sendError } from './utils/response.js';

const app = express();
app.set('trust proxy', 1);
const PORT = process.env.PORT || 3000;

const corsOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(',').map((origin) => origin.trim()).filter(Boolean)
  : '*';

app.use(cors({ origin: corsOrigins }));
app.use(
  express.json({
    verify: (req, _res, buf) => {
      if (req.originalUrl.startsWith('/webhook/whatsapp') || req.originalUrl.startsWith('/api/webhook/whatsapp')) {
        req.rawBody = buf;
      }
    }
  })
);

app.get('/', (req, res) => {
  res.json({ success: true, message: 'API Kue Bu Fili berjalan!' });
});

app.get('/api', (req, res) => {
  res.json({ success: true, message: 'API Kue Bu Fili berjalan!' });
});

app.use('/api/store', storeRoutes);
app.use('/api/products', productRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/admin/store', adminStoreRoutes);
app.use('/api/admin/orders', adminOrdersRoutes);
app.use('/api/admin/products', adminProductsRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/internal', internalRoutes);
app.use('/webhook', webhookRoutes);
app.use('/api/webhook', webhookRoutes);

app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Format JSON tidak valid');
  }
  console.error('[Express] unexpectedError:', err);
  return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server');
});

if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`Server berjalan di http://localhost:${PORT}/api`);
  });
}

export default app;