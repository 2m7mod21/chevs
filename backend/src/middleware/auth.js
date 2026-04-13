const jwt = require('jsonwebtoken');
const User = require('../models/User');

/**
 * authenticate middleware
 * Validates the Bearer JWT, attaches req.user.
 * SECURITY: Also checks tokenVersion to allow server-side logout.
 */
const authenticate = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const token = authHeader.split(' ')[1];
    if (!token) {
      return res.status(401).json({ error: 'Token missing' });
    }

    // Verify signature and expiry
    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (err) {
      if (err.name === 'TokenExpiredError') {
        return res.status(401).json({ error: 'Token expired' });
      }
      return res.status(401).json({ error: 'Invalid token' });
    }

    // Load user and verify tokenVersion (server-side revocation support)
    const user = await User.findById(decoded.userId).select('+tokenVersion');
    if (!user) {
      return res.status(401).json({ error: 'User not found' });
    }
    if (user.tokenVersion !== decoded.tokenVersion) {
      // Token was invalidated (e.g. logout, password change)
      return res.status(401).json({ error: 'Token revoked' });
    }

    req.user = user;
    next();
  } catch (err) {
    console.error('Auth middleware error:', err);
    res.status(500).json({ error: 'Authentication error' });
  }
};

/**
 * optionalAuthenticate — same as authenticate but doesn't block unauthenticated
 */
const optionalAuthenticate = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    req.user = null;
    return next();
  }
  return authenticate(req, res, next);
};

/**
 * requireAdmin — must be used after authenticate
 */
const requireAdmin = (req, res, next) => {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
};

module.exports = { authenticate, optionalAuthenticate, requireAdmin };
