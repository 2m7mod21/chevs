const mongoose = require('mongoose');

const videoSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true,
    trim: true,
    maxlength: 200,
  },
  description: {
    type: String,
    trim: true,
    maxlength: 2000,
  },
  owner: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  // Processing state machine
  status: {
    type: String,
    enum: ['uploading', 'processing', 'ready', 'error'],
    default: 'uploading',
  },
  // Path to master .m3u8 playlist (relative to storage root)
  hlsPath: String,
  // Original upload path (deleted after processing)
  originalPath: String,
  // AES-128 encryption key ID — actual key stored securely server-side
  // SECURITY: We store a reference, not the key itself, in the DB
  encryptionKeyId: {
    type: String,
    required: false,
  },
  // Storage backend: 'local' | 's3'
  storageBackend: {
    type: String,
    enum: ['local', 's3'],
    default: 'local',
  },
  // S3 bucket/prefix (only used for s3 backend)
  s3Bucket: String,
  s3Prefix: String,
  // Video metadata from FFmpeg probe
  duration: Number,      // seconds
  resolution: String,    // e.g. "1920x1080"
  bitrate: Number,       // bps
  codec: String,
  thumbnailPath: String,
  fileSize: Number,      // bytes of original
  // Access control: if empty, only owner can access
  allowedUsers: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
  }],
  isPublicWithinPlatform: {
    type: Boolean,
    default: false, // true = any logged-in user can watch
  },
  // Watermark config per user (advanced)
  watermarkEnabled: {
    type: Boolean,
    default: false,
  },
  processingError: String,
  createdAt: {
    type: Date,
    default: Date.now,
  },
  updatedAt: Date,
});

videoSchema.pre('save', function (next) {
  this.updatedAt = new Date();
  next();
});

// Virtual: is this video accessible by a given user?
videoSchema.methods.isAccessibleBy = function (userId) {
  if (this.owner.equals(userId)) return true;
  if (this.isPublicWithinPlatform) return true;
  return this.allowedUsers.some(id => id.equals(userId));
};

module.exports = mongoose.model('Video', videoSchema);
