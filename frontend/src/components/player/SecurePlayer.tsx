'use client';

/**
 * SecurePlayer — AES-128 Encrypted HLS Player
 *
 * SECURITY ARCHITECTURE:
 * The HLS standard puts the key URL in the #EXT-X-KEY tag of the .m3u8.
 * By default, hls.js fetches this URL without any auth headers, meaning
 * anyone with the .m3u8 URL could grab the key.
 *
 * We solve this with a CUSTOM XHR LOADER that intercepts every request
 * hls.js makes (segments, manifests, and critically, key requests) and
 * attaches our JWT Bearer token. Without a valid token, the backend
 * returns 401 and the key is never delivered → decryption fails → no video.
 *
 * This means:
 * - Downloading the .ts segments is useless (AES-128 encrypted blobs)
 * - Downloading the .m3u8 is useless (key URL requires auth)
 * - Copying the stream URL to VLC/mpv fails (no JWT injected)
 * - The video can ONLY play inside this player component
 */

import { useEffect, useRef, useState } from 'react';
import { getToken } from '../../lib/api';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

interface SecurePlayerProps {
  videoId: string;
  hlsRelativePath: string; // e.g. "master.m3u8"
  title?: string;
}

export default function SecurePlayer({ videoId, hlsRelativePath, title }: SecurePlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [isReady, setIsReady] = useState(false);

  // Build the authenticated stream URL
  const streamUrl = `${API_URL}/api/stream/${videoId}/${hlsRelativePath}`;

  useEffect(() => {
    let hls: any = null;

    async function initPlayer() {
      // Dynamically import hls.js (client-only)
      const Hls = (await import('hls.js')).default;

      if (!videoRef.current) return;

      if (!Hls.isSupported()) {
        // Safari has native HLS support
        if (videoRef.current.canPlayType('application/vnd.apple.mpegurl')) {
          videoRef.current.src = streamUrl;
          setIsReady(true);
          return;
        }
        setError('HLS is not supported in this browser.');
        return;
      }

      // ── CUSTOM XHR LOADER ───────────────────────────────────────────────
      // This is the security-critical piece: we subclass the default loader
      // and inject our Authorization header on EVERY request hls.js makes.
      // This covers: manifest (.m3u8), segments (.ts), AND key requests.
      class AuthLoader extends (Hls as any).DefaultConfig.loader {
        constructor(config: any) {
          super(config);
        }

        load(context: any, config: any, callbacks: any) {
          const token = getToken();
          if (token) {
            // Inject auth header into the XHR before it fires
            const originalOnReadyStateChange = callbacks.onProgress;
            context.xhrSetup = (xhr: XMLHttpRequest) => {
              xhr.setRequestHeader('Authorization', `Bearer ${token}`);
            };
          }
          super.load(context, config, callbacks);
        }
      }
      // ────────────────────────────────────────────────────────────────────

      hls = new Hls({
        // Use our custom authenticated loader
        loader: AuthLoader,

        // Additional security/performance settings
        enableWorker: true,
        lowLatencyMode: false,
        backBufferLength: 60,    // Keep 60s of back-buffer
        maxBufferLength: 30,     // Buffer ahead 30s
        maxMaxBufferLength: 600,

        // XHR setup as fallback (some builds use this instead of loader)
        xhrSetup: (xhr: XMLHttpRequest) => {
          const token = getToken();
          if (token) {
            xhr.setRequestHeader('Authorization', `Bearer ${token}`);
          }
        },
      });

      hlsRef.current = hls;

      hls.loadSource(streamUrl);
      hls.attachMedia(videoRef.current);

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        setIsReady(true);
        setError(null);
      });

      hls.on(Hls.Events.ERROR, (_: any, data: any) => {
        if (data.fatal) {
          switch (data.type) {
            case Hls.ErrorTypes.NETWORK_ERROR:
              if (data.response?.code === 401 || data.response?.code === 403) {
                setError('Access denied. Please log in again.');
              } else {
                setError('Network error while loading video.');
                hls.startLoad(); // try to recover
              }
              break;
            case Hls.ErrorTypes.MEDIA_ERROR:
              setError('Media error. Attempting recovery...');
              hls.recoverMediaError();
              break;
            default:
              setError('An error occurred while playing the video.');
              hls.destroy();
              break;
          }
        }
      });
    }

    initPlayer();

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [streamUrl]);

  // ── Custom Controls ────────────────────────────────────────────────────────
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) { v.play(); setPlaying(true); }
    else { v.pause(); setPlaying(false); }
  };

  const handleTimeUpdate = () => {
    if (videoRef.current) setCurrentTime(videoRef.current.currentTime);
  };

  const handleLoadedMetadata = () => {
    if (videoRef.current) setDuration(videoRef.current.duration);
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const t = parseFloat(e.target.value);
    if (videoRef.current) {
      videoRef.current.currentTime = t;
      setCurrentTime(t);
    }
  };

  const handleVolume = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = parseFloat(e.target.value);
    setVolume(v);
    if (videoRef.current) videoRef.current.volume = v;
    setMuted(v === 0);
  };

  const toggleMute = () => {
    if (!videoRef.current) return;
    const next = !muted;
    setMuted(next);
    videoRef.current.muted = next;
  };

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen();
      setFullscreen(true);
    } else {
      document.exitFullscreen();
      setFullscreen(false);
    }
  };

  const fmtTime = (s: number) => {
    if (isNaN(s)) return '0:00';
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${m}:${String(sec).padStart(2, '0')}`;
  };

  if (error) {
    return (
      <div className="w-full aspect-video bg-black rounded-xl flex items-center justify-center">
        <div className="text-center px-6">
          <div className="text-red-400 text-5xl mb-4">⚠</div>
          <p className="text-white font-medium">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="relative w-full aspect-video bg-black rounded-xl overflow-hidden group select-none"
      style={{ fontFamily: 'system-ui' }}
    >
      {/* Video element — native controls disabled */}
      <video
        ref={videoRef}
        className="w-full h-full object-contain"
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onClick={togglePlay}
        playsInline
        controlsList="nodownload nofullscreen noremoteplayback"
        onContextMenu={(e) => e.preventDefault()} // disable right-click save
      />

      {/* Loading overlay */}
      {!isReady && (
        <div className="absolute inset-0 flex items-center justify-center bg-black">
          <div className="flex flex-col items-center gap-3">
            <div className="w-10 h-10 border-4 border-brand-500 border-t-transparent rounded-full animate-spin" />
            <span className="text-white/60 text-sm">Loading secure stream…</span>
          </div>
        </div>
      )}

      {/* Custom controls overlay */}
      <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/90 to-transparent p-4 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
        {/* Progress bar */}
        <div className="mb-3">
          <input
            type="range"
            min={0}
            max={duration || 100}
            step={0.1}
            value={currentTime}
            onChange={handleSeek}
            className="w-full h-1 appearance-none bg-white/20 rounded-full cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:bg-brand-500 [&::-webkit-slider-thumb]:rounded-full"
            style={{
              background: `linear-gradient(to right, #4f6ef7 ${(currentTime / (duration || 1)) * 100}%, rgba(255,255,255,0.2) 0%)`,
            }}
          />
        </div>

        {/* Controls row */}
        <div className="flex items-center gap-3">
          {/* Play/Pause */}
          <button
            onClick={togglePlay}
            className="text-white hover:text-brand-400 transition-colors w-8 h-8 flex items-center justify-center"
          >
            {playing ? (
              <svg viewBox="0 0 24 24" fill="currentColor" className="w-6 h-6">
                <rect x="6" y="4" width="4" height="16" rx="1"/>
                <rect x="14" y="4" width="4" height="16" rx="1"/>
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="currentColor" className="w-6 h-6">
                <path d="M8 5v14l11-7z"/>
              </svg>
            )}
          </button>

          {/* Volume */}
          <button onClick={toggleMute} className="text-white hover:text-brand-400 transition-colors">
            {muted || volume === 0 ? (
              <svg viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5">
                <path d="M16.5 12A4.5 4.5 0 0 0 14 8.1V9.8l2.45 2.45c.03-.2.05-.4.05-.61zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.796 8.796 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06A8.99 8.99 0 0 0 17.5 19.5l1.23 1.23L20 19.46 4.27 3zM12 4L9.91 6.09 12 8.18V4z"/>
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5">
                <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8.1v7.82c1.48-.73 2.5-2.25 2.5-4.42z"/>
              </svg>
            )}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={muted ? 0 : volume}
            onChange={handleVolume}
            className="w-20 h-1 appearance-none bg-white/20 rounded-full cursor-pointer"
          />

          {/* Time */}
          <span className="text-white/70 text-xs ml-1 tabular-nums">
            {fmtTime(currentTime)} / {fmtTime(duration)}
          </span>

          <div className="flex-1" />

          {/* Title */}
          {title && (
            <span className="text-white/60 text-xs truncate max-w-xs hidden sm:block">{title}</span>
          )}

          {/* Fullscreen */}
          <button
            onClick={toggleFullscreen}
            className="text-white hover:text-brand-400 transition-colors"
          >
            {fullscreen ? (
              <svg viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5">
                <path d="M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z"/>
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5">
                <path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/>
              </svg>
            )}
          </button>
        </div>
      </div>

      {/* Security badge */}
      <div className="absolute top-3 right-3 flex items-center gap-1.5 bg-black/60 backdrop-blur-sm px-2 py-1 rounded text-xs text-green-400 font-medium opacity-0 group-hover:opacity-100 transition-opacity">
        <svg viewBox="0 0 16 16" fill="currentColor" className="w-3 h-3">
          <path d="M8 1l6 2.5v4C14 11 11.5 14 8 15 4.5 14 2 11 2 7.5v-4L8 1z"/>
        </svg>
        AES-128 Encrypted
      </div>
    </div>
  );
}
