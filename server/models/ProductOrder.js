import mongoose from 'mongoose';

const productOrderSchema = new mongoose.Schema(
  {
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'GymProduct', required: true },
    productName: { type: String, required: true, trim: true },
    category: { type: String, default: 'Protein', trim: true },
    sizeLabel: { type: String, default: '', trim: true },
    unitPrice: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 1 },
    totalAmount: { type: Number, required: true, min: 0 },
    buyerId: { type: String, required: true, trim: true },
    buyerName: { type: String, required: true, trim: true },
    buyerRole: { type: String, enum: ['client', 'trainer', 'owner', 'superadmin'], required: true },
    paymentMethod: { type: String, enum: ['upi', 'desk'], default: 'upi' },
    transactionId: { type: String, default: '', trim: true },
    status: { type: String, enum: ['pending', 'confirmed', 'delivered', 'cancelled'], default: 'pending' },
    note: { type: String, default: '', trim: true },
  },
  { timestamps: true }
);

export default mongoose.model('ProductOrder', productOrderSchema);
