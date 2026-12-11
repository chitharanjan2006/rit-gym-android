import { Router } from 'express';
import { auth, allow } from '../middleware.js';
import GymProduct from '../models/GymProduct.js';
import ProductOrder from '../models/ProductOrder.js';
import Notification from '../models/Notification.js';
import User from '../models/User.js';
import SystemConfig, {
  getSystemConfig,
  getStorePaymentState,
  invalidateSystemConfigCache,
} from '../models/SystemConfig.js';

const router = Router();
router.use(auth);

const ALLOWED_CATEGORIES = ['Protein', 'Pre-Workout', 'Creatine & Amino', 'Vitamins', 'Accessories'];
const ALLOWED_STATUSES = ['pending', 'confirmed', 'delivered', 'cancelled'];

const MAX_IMAGE_DATA_URL_LEN = 650000;

function validateAndNormalizeProduct(body = {}, existing = null) {
  const name = body.name !== undefined ? String(body.name).trim() : existing?.name || '';
  const category = ALLOWED_CATEGORIES.includes(body.category)
    ? body.category
    : existing?.category || 'Protein';
  const sizeLabel = body.sizeLabel !== undefined ? String(body.sizeLabel).trim() : existing?.sizeLabel || '';
  const price = body.price !== undefined ? Number(body.price) : Number(existing?.price ?? 0);
  const stock = body.stock !== undefined ? Number(body.stock) : Number(existing?.stock ?? 0);
  const description =
    body.description !== undefined ? String(body.description).trim() : existing?.description || '';
  const rawImage = body.imageUrl !== undefined ? String(body.imageUrl || '').trim() : existing?.imageUrl || '';
  const active = body.active !== undefined ? Boolean(body.active) : existing?.active ?? true;

  if (!name) return { error: 'Product name is required.' };
  if (!Number.isFinite(price) || price < 0) return { error: 'Valid non-negative price is required.' };
  if (!Number.isFinite(stock) || stock < 0) return { error: 'Valid non-negative stock is required.' };
  if (rawImage) {
    const validHttp = /^https?:\/\/.+/i.test(rawImage) && rawImage.length <= 2048;
    const validData = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=]+$/i.test(rawImage);
    if (!validHttp && !validData) {
      return { error: 'Product photo must be an uploaded image or http(s) URL.' };
    }
    if (rawImage.length > MAX_IMAGE_DATA_URL_LEN) {
      return { error: 'Product photo is too large. Please upload a smaller photo.' };
    }
  }

  return {
    data: {
      name,
      category,
      sizeLabel,
      price: Math.round(price * 100) / 100,
      stock: Math.floor(stock),
      description,
      imageUrl: rawImage,
      active,
    },
  };
}

router.get('/catalog', async (req, res) => {
  try {
    const canManage = ['owner', 'trainer', 'superadmin'].includes(req.user.role);
    const productQuery = canManage ? {} : { active: true };
    const orderQuery = canManage ? {} : { buyerId: String(req.user.id) };

    const [products, orders, cfg] = await Promise.all([
      GymProduct.find(productQuery).sort({ active: -1, createdAt: -1 }).lean(),
      ProductOrder.find(orderQuery).sort({ createdAt: -1 }).limit(100).lean(),
      getSystemConfig(),
    ]);

    res.json({
      products,
      orders,
      storePayment: getStorePaymentState(cfg),
    });
  } catch (err) {
    console.error('[STORE CATALOG ERROR]', err);
    res.status(500).json({ message: 'Failed to load Gym Store catalog.' });
  }
});

router.post('/products', allow('owner', 'trainer', 'superadmin'), async (req, res) => {
  try {
    const { data, error } = validateAndNormalizeProduct(req.body);
    if (error) {
      return res.status(400).json({ message: error });
    }

    const actor = await User.findById(req.user.id).select('name').lean();
    const created = await GymProduct.create({
      ...data,
      createdById: String(req.user.id || ''),
      createdByName: String(actor?.name || req.user.role || 'Staff'),
    });
    res.status(201).json({ product: created.toObject() });
  } catch (err) {
    console.error('[STORE CREATE PRODUCT ERROR]', err);
    res.status(500).json({ message: 'Failed to add product.' });
  }
});

router.patch('/products/:id', allow('owner', 'trainer', 'superadmin'), async (req, res) => {
  try {
    const existing = await GymProduct.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ message: 'Product not found.' });
    }
    const { data, error } = validateAndNormalizeProduct(req.body, existing);
    if (error) {
      return res.status(400).json({ message: error });
    }

    Object.assign(existing, data);
    await existing.save();
    res.json({ product: existing.toObject() });
  } catch (err) {
    console.error('[STORE UPDATE PRODUCT ERROR]', err);
    res.status(500).json({ message: 'Failed to update product.' });
  }
});

router.delete('/products/:id', allow('owner', 'trainer', 'superadmin'), async (req, res) => {
  try {
    const deleted = await GymProduct.findByIdAndDelete(req.params.id);
    if (!deleted) {
      return res.status(404).json({ message: 'Product not found.' });
    }
    res.json({ ok: true, id: req.params.id });
  } catch (err) {
    console.error('[STORE DELETE PRODUCT ERROR]', err);
    res.status(500).json({ message: 'Failed to delete product.' });
  }
});

router.patch('/payment-settings', allow('owner', 'superadmin'), async (req, res) => {
  try {
    const upiId = String(req.body?.upiId ?? '').trim();
    const upiNumber = String(req.body?.upiNumber ?? '').trim();
    const payeeName = String(req.body?.payeeName ?? '').trim();
    const instructions = String(req.body?.instructions ?? '').trim();

    await SystemConfig.findOneAndUpdate(
      { key: 'global' },
      { $set: { storePayment: { upiId, upiNumber, payeeName, instructions } } },
      { new: true, upsert: true }
    );
    invalidateSystemConfigCache();

    const freshCfg = await getSystemConfig({ fresh: true });
    res.json({ storePayment: getStorePaymentState(freshCfg) });
  } catch (err) {
    console.error('[STORE PAYMENT SETTINGS ERROR]', err);
    res.status(500).json({ message: 'Failed to update store UPI details.' });
  }
});

router.post('/orders', allow('client', 'trainer', 'owner', 'superadmin'), async (req, res) => {
  try {
    const { productId, quantity = 1, paymentMethod = 'upi', transactionId = '', note = '' } = req.body || {};
    const qty = Math.floor(Number(quantity));
    if (!productId || !Number.isFinite(qty) || qty < 1 || qty > 50) {
      return res.status(400).json({ message: 'Select a valid product and quantity (1-50).' });
    }

    const method = paymentMethod === 'desk' ? 'desk' : 'upi';
    const cleanUtr = String(transactionId || '').trim();
    if (method === 'upi' && cleanUtr.length < 4) {
      return res.status(400).json({ message: 'Please enter your UPI Transaction ID / UTR after paying.' });
    }

    const [updatedProduct, buyerUser] = await Promise.all([
      GymProduct.findOneAndUpdate(
        { _id: productId, active: true, stock: { $gte: qty } },
        { $inc: { stock: -qty } },
        { new: true }
      ),
      User.findById(req.user.id).select('name').lean(),
    ]);

    if (!updatedProduct) {
      const check = await GymProduct.findById(productId).lean();
      if (!check || !check.active) {
        return res.status(404).json({ message: 'Product is unavailable right now.' });
      }
      return res.status(409).json({ message: `Only ${check.stock} unit(s) remaining in stock.` });
    }

    const totalAmount = Math.round(updatedProduct.price * qty * 100) / 100;
    const order = await ProductOrder.create({
      productId: updatedProduct._id,
      productName: updatedProduct.name,
      category: updatedProduct.category,
      sizeLabel: updatedProduct.sizeLabel || '',
      unitPrice: updatedProduct.price,
      quantity: qty,
      totalAmount,
      buyerId: String(req.user.id || ''),
      buyerName: String(buyerUser?.name || 'Member'),
      buyerRole: req.user.role,
      paymentMethod: method,
      transactionId: cleanUtr,
      status: 'pending',
      note: String(note || '').trim(),
    });

    try {
      const owners = await User.find({ role: 'owner' }).select('_id').lean();
      if (owners.length) {
        await Notification.insertMany(
          owners.map((ow) => ({
            recipientId: ow._id,
            recipientRole: 'owner',
            senderId: req.user.id,
            type: 'owner_message',
            title: `Gym Store Order: ${updatedProduct.name} x${qty}`,
            message: `${order.buyerName} (${order.buyerRole}) ordered ${updatedProduct.name} x${qty} (₹${totalAmount}) via ${method.toUpperCase()}${cleanUtr ? ` · UTR: ${cleanUtr}` : ''}.`,
            urgent: false,
            read: false,
          }))
        );
      }
    } catch {
      // Non-fatal if notification insert fails
    }

    res.status(201).json({
      order: order.toObject(),
      product: updatedProduct.toObject(),
    });
  } catch (err) {
    console.error('[STORE ORDER ERROR]', err);
    res.status(500).json({ message: 'Failed to place order.' });
  }
});

router.patch('/orders/:id/status', allow('owner', 'trainer', 'superadmin'), async (req, res) => {
  try {
    const nextStatus = String(req.body?.status || '').trim();
    if (!ALLOWED_STATUSES.includes(nextStatus)) {
      return res.status(400).json({ message: 'Invalid order status.' });
    }

    const order = await ProductOrder.findById(req.params.id);
    if (!order) {
      return res.status(404).json({ message: 'Order not found.' });
    }

    const prevStatus = order.status;
    if (prevStatus === nextStatus) {
      return res.json({ order: order.toObject() });
    }

    // Restore stock when transitioning into cancelled; re-deduct if un-cancelling
    let updatedProduct = null;
    if (prevStatus !== 'cancelled' && nextStatus === 'cancelled') {
      updatedProduct = await GymProduct.findByIdAndUpdate(
        order.productId,
        { $inc: { stock: order.quantity } },
        { new: true }
      ).lean();
    } else if (prevStatus === 'cancelled' && nextStatus !== 'cancelled') {
      updatedProduct = await GymProduct.findOneAndUpdate(
        { _id: order.productId, stock: { $gte: order.quantity } },
        { $inc: { stock: -order.quantity } },
        { new: true }
      ).lean();
      if (!updatedProduct) {
        return res.status(409).json({ message: 'Insufficient stock to reactivate cancelled order.' });
      }
    }

    order.status = nextStatus;
    await order.save();

    res.json({ order: order.toObject(), product: updatedProduct });
  } catch (err) {
    console.error('[STORE ORDER STATUS ERROR]', err);
    res.status(500).json({ message: 'Failed to update order status.' });
  }
});

export default router;
