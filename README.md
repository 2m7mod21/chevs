# 🔐 SecureVid — Production-Ready Encrypted Video Streaming Platform

A complete, production-grade platform for securely hosting and streaming videos. Every segment is AES-128 encrypted. Downloaded files are unplayable without an authenticated key. Videos can **only** be viewed through the platform's player.

---

## Security Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                        SECURITY LAYERS                              │
├──────────────────────┬──────────────────────────────────────────────┤
│ Transport            │ HTTPS (TLS 1.2+) on all endpoints           │
│ Authentication       │ JWT (HS256) with server-side revocation      │
│ Video Encryption     │ AES-128 CBC per-video unique key             │
│ Key Delivery         │ Auth-gated /api/keys/:id endpoint            │
│ Segment Serving      │ Auth middleware on every .ts + .m3u8 request │
│ Rate Limiting        │ Tiered: general / auth / key endpoints        │
│ CORS                 │ Strict origin whitelist                       │
│ Path Traversal       │ UUID validation + path.resolve checks        │
│ Storage              │ Keys in 0700 dir, never in DB, never in CDN  │
│ Original Files       │ Deleted after successful processing           │
└──────────────────────┴──────────────────────────────────────────────┘
```

### Why Downloaded Files Are Useless

1. **Segments (`.ts` files)** — AES-128 encrypted. Without the key, they're random bytes.
2. **Manifest (`.m3u8` file)** — contains `#EXT-X-KEY` pointing to `/api/keys/:id`.
3. **Key endpoint** — requires a valid JWT. No JWT → 401 → decryption impossible.
4. **Hotlinking** — CORS blocks requests from domains other than the registered frontend.
5. **VLC/MPV attack** — They can't inject an Authorization header for the key request, so decryption fails.

---

## Project Structure

```
securevid/
├── backend/
│   ├── src/
│   │   ├── index.js                  # Express app, middleware, routes
│   │   ├── models/
│   │   │   ├── User.js               # User schema (bcrypt passwords)
│   │   │   └── Video.js              # Video schema + access control
│   │   ├── middleware/
│   │   │   └── auth.js               # JWT validation + tokenVersion check
│   │   ├── routes/
│   │   │   ├── auth.js               # POST /register /login /logout GET /me
│   │   │   ├── videos.js             # Upload, list, get, delete, status
│   │   │   ├── keys.js               # 🔑 GET /api/keys/:keyId (auth-gated)
│   │   │   └── stream.js             # GET /api/stream/:videoId/:file (auth-gated)
│   │   ├── services/
│   │   │   ├── keyManager.js         # Generate/retrieve/delete AES keys on disk
│   │   │   └── videoProcessor.js     # FFmpeg → HLS + AES-128
│   │   └── queue/
│   │       └── worker.js             # BullMQ job queue + worker
│   ├── keys/                         # 🔒 AES key files (chmod 700, NOT web-served)
│   ├── uploads/
│   │   ├── raw/                      # Temp uploads (deleted after processing)
│   │   └── videos/                   # Encrypted HLS segments
│   └── .env.example
│
├── frontend/
│   ├── src/
│   │   ├── app/
│   │   │   ├── login/page.tsx        # Login
│   │   │   ├── register/page.tsx     # Register
│   │   │   ├── dashboard/page.tsx    # Video library
│   │   │   ├── upload/page.tsx       # Upload + drag-drop
│   │   │   └── video/[id]/page.tsx   # Player page
│   │   ├── components/
│   │   │   └── player/
│   │   │       └── SecurePlayer.tsx  # 🎬 HLS.js + custom auth XHR loader
│   │   ├── lib/
│   │   │   └── api.ts                # Axios client + auth interceptors
│   │   └── hooks/
│   │       └── useAuth.ts
│   └── .env.example
│
├── docker/
│   ├── Dockerfile.backend            # Node 20 + FFmpeg
│   └── Dockerfile.frontend           # Next.js standalone build
├── docker-compose.yml
└── .env.example
```

---

## Quick Start

### Prerequisites
- **Docker + Docker Compose** (recommended)  
  OR Node.js 20+, MongoDB 7, Redis 7, FFmpeg

### Option A: Docker (Recommended)

```bash
# 1. Clone and configure
git clone <repo-url> securevid
cd securevid

cp .env.example .env
# Edit .env — set JWT_SECRET and passwords!

# 2. Generate a strong JWT secret
echo "JWT_SECRET=$(openssl rand -base64 64 | tr -d '\n')" >> .env

# 3. Start everything
docker compose up --build

# Frontend: http://localhost:3000
# Backend:  http://localhost:4000
```

### Option B: Local Development

**Backend:**
```bash
cd backend
cp .env.example .env
# Edit .env with your local MongoDB/Redis

npm install
# Terminal 1: API server
npm run dev
# Terminal 2: Video processing worker
npm run worker
```

**Frontend:**
```bash
cd frontend
cp .env.example .env
npm install
npm run dev
# http://localhost:3000
```

---

## API Reference

### Authentication

```http
POST /api/auth/register
Content-Type: application/json

{ "email": "user@example.com", "username": "alice", "password": "secure123" }

→ 201 { "token": "eyJ...", "user": { "_id": "...", "email": "...", "username": "..." } }
```

```http
POST /api/auth/login
Content-Type: application/json

{ "email": "user@example.com", "password": "secure123" }

→ 200 { "token": "eyJ...", "user": { ... } }
```

```http
POST /api/auth/logout
Authorization: Bearer <token>

→ 200 { "message": "Logged out successfully" }
```

### Videos

```http
POST /api/videos/upload
Authorization: Bearer <token>
Content-Type: multipart/form-data

Fields: video (file), title (string), description (string, optional)

→ 202 { "message": "Upload received. Processing started.", "video": { "_id": "...", "status": "uploading" } }
```

```http
GET /api/videos
Authorization: Bearer <token>
Query: ?page=1&limit=20

→ 200 { "videos": [...], "pagination": { "page": 1, "total": 42, "pages": 3 } }
```

```http
GET /api/videos/:id/status
Authorization: Bearer <token>

→ 200 { "status": "processing" | "ready" | "error", "error": "..." }
```

### Secure Streaming

```http
GET /api/stream/:videoId/master.m3u8
Authorization: Bearer <token>

→ 200  (HLS manifest — #EXT-X-KEY points to /api/keys/:keyId)
```

```http
GET /api/keys/:keyId
Authorization: Bearer <token>

→ 200  (16 raw bytes — AES-128 key, only returned if user has video access)
→ 401  (no/invalid token)
→ 403  (valid token but no access to this video)
```

---

## How the Custom XHR Loader Works

```javascript
// In SecurePlayer.tsx — the security-critical piece:

class AuthLoader extends Hls.DefaultConfig.loader {
  load(context, config, callbacks) {
    const token = localStorage.getItem('sv_token');
    if (token) {
      // Every XHR hls.js fires (segments AND key requests) gets the JWT
      context.xhrSetup = (xhr) => {
        xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      };
    }
    super.load(context, config, callbacks);
  }
}

const hls = new Hls({ loader: AuthLoader });
```

Without this, hls.js would fetch the key URL from `#EXT-X-KEY` without any auth header → backend returns 401 → video never decrypts.

---

## Production Hardening Checklist

- [ ] Set unique `JWT_SECRET` (≥64 random chars)
- [ ] Enable HTTPS (nginx reverse proxy + Let's Encrypt)
- [ ] Set `BASE_URL` and `FRONTEND_URL` to your real domains
- [ ] Set `NODE_ENV=production`
- [ ] Remove port exposures for MongoDB/Redis in docker-compose.yml
- [ ] Move key storage to AWS KMS or HashiCorp Vault
- [ ] Move video segments to AWS S3 with signed URLs (replace local stream route)
- [ ] Set up MongoDB authentication and regular backups
- [ ] Configure nginx to block direct `/uploads/` access
- [ ] Enable CloudFront or CDN only for non-sensitive assets (NOT for video segments)
- [ ] Add monitoring (Sentry, Datadog) — never log key material
- [ ] Set up log rotation and audit trails for key access

---

## Advanced Features (Next Steps)

### Widevine DRM (upgrade path)
Replace AES-128 key management with a Widevine license server. The HLS pipeline stays the same; the license delivery changes.

### Per-User Watermarking
Add user ID to FFmpeg `drawtext` filter during processing, or use server-side manifest manipulation.

### Expiring URLs
Add `exp` claim to the JWT checked in key and stream routes. Combine with short-lived signed tokens for share links.

### IP/Session Binding
Store `req.ip` on JWT issue, validate in `authenticate` middleware.

---

## License
MIT — use freely, attribute appreciated.
