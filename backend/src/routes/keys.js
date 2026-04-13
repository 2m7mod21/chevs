/**
 * /api/keys/:keyId — Protected AES-128 Key Delivery
 *
 * SECURITY MODEL:
 * 1. Request must carry a valid JWT (Authorization: Bearer <token>)
 * 2. We look up which video owns this keyId
 * 3. We verify the user has access to that video
 * 4. Only then do we return the raw 16-byte key
 *
 * The HLS player (Video.js/hls.js) calls this endpoint automatically
 * when it encounters an #EXT-X-KEY tag in the .m3u8 playlist.
 * We intercept this call via a custom XHR loader that attaches the JWT.
 *
 * Without a valid token → 401
 * With a valid token but no access → 403
 * With valid token and access → 200 + raw binary key
 */

const express = require('express');
const { authenticate } = require('../middleware/auth');
const { getKeyBytes } = require('../services/keyManager');
const Video = require('../models/Video');

const router = express.Router();

router.get('/:keyId', authenticate, async (req, res) => {
  try {
    const { keyId } = req.params;

    // Validate keyId format (UUID v4)
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(keyId)) {
      return res.status(400).json({ error: 'Invalid key ID' });
    }

    // Find the video that owns this key
    const video = await Video.findOne({ encryptionKeyId: keyId });
    if (!video) {
      // Don't reveal whether the key exists — same response
      return res.status(403).json({ error: 'Access denied' });
    }

    // Check if the authenticated user has access to this video
    if (!video.isAccessibleBy(req.user._id)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Video must be in 'ready' state
    if (video.status !== 'ready') {
      return res.status(404).json({ error: 'Video not available' });
    }

    // Retrieve the key bytes
    const keyBytes = getKeyBytes(keyId);
    if (!keyBytes) {
      console.error(`Key ${keyId} not found on disk`);
      return res.status(500).json({ error: 'Key not available' });
    }

    // SECURITY: Set headers that prevent caching/logging of the key
    res.set({
      'Content-Type': 'application/octet-stream',
      'Content-Length': keyBytes.length,
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'Pragma': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      // Prevent the key from being accessed via iframes
      'X-Frame-Options': 'DENY',
    });

    // Send raw binary key
    res.send(keyBytes);
  } catch (err) {
    console.error('Key delivery error:', err);
    // SECURITY: Don't leak error details
    res.status(500).json({ error: 'Key delivery failed' });
  }
});

module.exports = router;
