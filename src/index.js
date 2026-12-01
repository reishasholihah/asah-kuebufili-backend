import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import storeRoutes from './routes/store.js';
import productRoutes from './routes/products.js';
import orderRoutes from './routes/orders.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

app.get('/api', (req, res) => {
  res.json({ success: true, message: 'API Kue Bu Fili berjalan!' });
});

app.use('/api/store', storeRoutes);
app.use('/api/products', productRoutes);
app.use('/api/orders', orderRoutes);

app.listen(PORT, () => {
  console.log(`Server berjalan di http://localhost:${PORT}/api`);
});