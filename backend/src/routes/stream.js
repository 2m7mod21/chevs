/**
 * /api/stream/:videoId/* — Protected HLS Segment Serving
 *
 * SECURITY:
 * - Segments are NOT served as static files (that would bypass auth)
 * - Every request (manifest + every .ts segment) must pass JWT validation
 * - Path traversal is prevented by strict validation
 * - Hotlinking from other origins is blocked by CORS
 */

const express = require('express');
const path = require('path');
const fs = require('fs');
const { authenticate } = require('../middleware/auth');
const Video = require('../models/Video');

const router = express.Router();
const VIDEOS_DIR = process.env.VIDEOS_DIR || path.join(__dirname, '../../uploads/videos');

// Validate that a path component doesn't escape the expected directory
function safeVideoPath(videoId, filePath) {
  // videoId must be a MongoDB ObjectId
  if (!/^[0-9a-f]{24}$/.test(videoId)) return null;

  // filePath must be a simple filename (no directories, no ..)
  const basename = path.basename(filePath);
  if (basename !== filePath) return null;

  // Must be .m3u8 or .ts
  if (!/\.(m3u8|ts)$/.test(basename)) return null;

  const fullPath = path.join(VIDEOS_DIR, videoId, basename);
  const resolved = path.resolve(fullPath);
  const base = path.resolve(path.join(VIDEOS_DIR, videoId));

  if (!resolved.startsWith(base + path.sep) && resolved !== base) return null;

  return fullPath;
}

// GET /api/stream/:videoId/:file — serve HLS manifest or segment
router.get('/:videoId/:file', authenticate, async (req, res) => {
  try {
    const { videoId, file } = req.params;

    // Validate and resolve the path
    const filePath = safeVideoPath(videoId, file);
    if (!filePath) {
      return res.status(400).json({ error: 'Invalid path' });
    }

    // Load video and check access
    const video = await Video.findById(videoId);
    if (!video || video.status !== 'ready') {
      return res.status(404).json({ error: 'Video not found' });
    }

    if (!video.isAccessibleBy(req.user._id)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Check file exists
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'File not found' });
    }

    // Set appropriate content types
    const ext = path.extname(file);
    const contentType = ext === '.m3u8'
      ? 'application/vnd.apple.mpegurl'
      : 'video/mp2t';

    // SECURITY headers for media content
    res.set({
      'Content-Type': contentType,
      'Cache-Control': 'private, no-store',    // Don't cache segments (prevents offline viewing)
      'X-Content-Type-Options': 'nosniff',
      'Access-Control-Allow-Origin': process.env.FRONTEND_URL || 'http://localhost:3000',
      'Access-Control-Allow-Credentials': 'true',
    });

    // Stream the file
    const stream = fs.createReadStream(filePath);
    stream.on('error', (err) => {
      console.error('Stream error:', err);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Streaming error' });
      }
    });
    stream.pipe(res);
  } catch (err) {
    console.error('Stream route error:', err);
    res.status(500).json({ error: 'Streaming failed' });
  }
});

module.exports = router;
