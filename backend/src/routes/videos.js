/**
 * /api/videos — Video Upload & Management
 */

const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const { authenticate } = require('../middleware/auth');
const Video = require('../models/Video');
const { enqueueVideoProcessing } = require('../queue/worker');

const router = express.Router();

// Raw upload directory (files here are temporary — deleted after processing)
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, '../../uploads/raw');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// ─── MULTER CONFIG ─────────────────────────────────────────────────────────────
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    // SECURITY: Never use original filename (could contain path traversal)
    const ext = path.extname(file.originalname).toLowerCase() || '.mp4';
    cb(null, `${uuidv4()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: parseInt(process.env.MAX_FILE_SIZE || '2147483648'), // 2 GB default
    files: 1,
  },
  fileFilter: (req, file, cb) => {
    // Only accept video MIME types
    const allowed = [
      'video/mp4', 'video/quicktime', 'video/x-msvideo',
      'video/x-matroska', 'video/webm', 'video/mpeg',
    ];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only video files are allowed.'));
    }
  },
});

// ─── UPLOAD VIDEO ─────────────────────────────────────────────────────────────
router.post('/upload', authenticate, (req, res) => {
  upload.single('video')(req, res, async (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ error: 'File too large' });
      }
      return res.status(400).json({ error: err.message });
    }
    if (err) {
      return res.status(400).json({ error: err.message });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    try {
      const { title, description } = req.body;
      if (!title || title.trim().length === 0) {
        fs.unlinkSync(req.file.path);
        return res.status(400).json({ error: 'Title is required' });
      }

      // Create video document with 'uploading' status
      const video = await Video.create({
        title: title.trim(),
        description: description?.trim(),
        owner: req.user._id,
        status: 'uploading',
        originalPath: req.file.path,
        fileSize: req.file.size,
      });

      // Update to 'processing' and enqueue the FFmpeg job
      await Video.findByIdAndUpdate(video._id, { status: 'uploading' });
      await enqueueVideoProcessing(video._id.toString(), req.file.path);

      res.status(202).json({
        message: 'Upload received. Processing started.',
        video: {
          _id: video._id,
          title: video.title,
          status: video.status,
        },
      });
    } catch (error) {
      console.error('Upload error:', error);
      if (req.file?.path) {
        try { fs.unlinkSync(req.file.path); } catch (_) {}
      }
      res.status(500).json({ error: 'Upload failed' });
    }
  });
});

// ─── LIST MY VIDEOS ───────────────────────────────────────────────────────────
router.get('/', authenticate, async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page || '1'));
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit || '20')));
    const skip = (page - 1) * limit;

    const [videos, total] = await Promise.all([
      Video.find({ owner: req.user._id })
        .select('-encryptionKeyId -hlsPath -originalPath')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Video.countDocuments({ owner: req.user._id }),
    ]);

    res.json({
      videos,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch videos' });
  }
});

// ─── GET VIDEO DETAILS ────────────────────────────────────────────────────────
router.get('/:id', authenticate, async (req, res) => {
  try {
    const video = await Video.findById(req.params.id).select('-encryptionKeyId');
    if (!video) return res.status(404).json({ error: 'Video not found' });

    if (!video.isAccessibleBy(req.user._id)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Build the stream URL (client will use this as hls.js src)
    const streamUrl = video.status === 'ready'
      ? `/api/stream/${video._id}/master.m3u8`
      : null;

    res.json({ video: { ...video.toObject(), streamUrl } });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch video' });
  }
});

// ─── DELETE VIDEO ─────────────────────────────────────────────────────────────
router.delete('/:id', authenticate, async (req, res) => {
  try {
    const video = await Video.findById(req.params.id);
    if (!video) return res.status(404).json({ error: 'Video not found' });

    if (!video.owner.equals(req.user._id)) {
      return res.status(403).json({ error: 'Only the owner can delete this video' });
    }

    // Delete HLS segments directory
    const { deleteKey } = require('../services/keyManager');
    const VIDEOS_DIR = process.env.VIDEOS_DIR || path.join(__dirname, '../../uploads/videos');

    if (video.encryptionKeyId) {
      deleteKey(video.encryptionKeyId);
    }

    const videoDir = path.join(VIDEOS_DIR, video._id.toString());
    if (fs.existsSync(videoDir)) {
      fs.rmSync(videoDir, { recursive: true, force: true });
    }

    await Video.findByIdAndDelete(video._id);
    res.json({ message: 'Video deleted' });
  } catch (err) {
    console.error('Delete error:', err);
    res.status(500).json({ error: 'Delete failed' });
  }
});

// ─── CHECK PROCESSING STATUS ──────────────────────────────────────────────────
router.get('/:id/status', authenticate, async (req, res) => {
  try {
    const video = await Video.findById(req.params.id).select('status processingError title');
    if (!video) return res.status(404).json({ error: 'Video not found' });
    res.json({ status: video.status, error: video.processingError, title: video.title });
  } catch (err) {
    res.status(500).json({ error: 'Status check failed' });
  }
});

module.exports = router;
