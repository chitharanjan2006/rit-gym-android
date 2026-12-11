import mongoose from 'mongoose';

const gymProductSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    category: {
      type: String,
      enum: ['Protein', 'Pre-Workout', 'Creatine & Amino', 'Vitamins', 'Accessories'],
      default: 'Protein',
    },
    sizeLabel: { type: String, default: '', trim: true },
    price: { type: Number, required: true, min: 0 },
    stock: { type: Number, required: true, min: 0, default: 0 },
    description: { type: String, default: '', trim: true },
    imageUrl: { type: String, default: '', trim: true },
    active: { type: Boolean, default: true },
    createdById: { type: String, default: '' },
    createdByName: { type: String, default: '' },
  },
  { timestamps: true }
);

export default mongoose.model('GymProduct', gymProductSchema);
