const mongoose = require('mongoose');

const TerraVideoSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  activity: { type: mongoose.Schema.Types.ObjectId, ref: 'TerraActivity', required: true, unique: true },
  mimeType: { type: String, enum: ['video/mp4', 'video/webm', 'video/quicktime'], required: true },
  data: { type: Buffer, required: true },
  size: { type: Number, required: true, max: 12 * 1024 * 1024 },
  updatedAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model('TerraVideo', TerraVideoSchema);
