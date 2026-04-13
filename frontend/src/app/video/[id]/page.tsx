'use client';
import { useEffect, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import Link from 'next/link';
import { getVideo, getToken, formatDuration, formatBytes, Video } from '../../../lib/api';
import SecurePlayer from '../../../components/player/SecurePlayer';

export default function VideoPage() {
  const router = useRouter();
  const params = useParams();
  const id = params.id as string;

  const [video, setVideo] = useState<Video | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!getToken()) { router.push('/login'); return; }
    if (!id) return;

    getVideo(id)
      .then(v => setVideo(v))
      .catch(err => {
        if (err?.response?.status === 403) setError('You do not have access to this video.');
        else if (err?.response?.status === 404) setError('Video not found.');
        else setError('Failed to load video.');
      })
      .finally(() => setLoading(false));
  }, [id, router]);

  if (loading) {
    return (
      <div className="min-h-screen bg-surface-950 flex items-center justify-center">
        <div className="w-10 h-10 border-4 border-brand-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (error || !video) {
    return (
      <div className="min-h-screen bg-surface-950 flex items-center justify-center">
        <div className="text-center">
          <div className="text-5xl mb-4">⚠️</div>
          <p className="text-white text-lg font-medium">{error || 'Video unavailable'}</p>
          <Link href="/dashboard" className="mt-6 btn-primary inline-block">← Back to dashboard</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-surface-950">
      {/* Navbar */}
      <header className="border-b border-white/5 bg-surface-900/60 backdrop-blur-sm sticky top-0 z-10">
        <div className="max-w-5xl mx-auto px-4 h-14 flex items-center gap-4">
          <Link href="/dashboard" className="text-white/40 hover:text-white transition-colors text-sm">
            ← Dashboard
          </Link>
          <span className="text-white/20">/</span>
          <span className="text-white text-sm truncate max-w-xs">{video.title}</span>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-8">
        {/* Player */}
        {video.status === 'ready' ? (
          <div className="animate-fade-in">
            <SecurePlayer
              videoId={video._id}
              hlsRelativePath="master.m3u8"
              title={video.title}
            />
          </div>
        ) : video.status === 'processing' || video.status === 'uploading' ? (
          <div className="aspect-video bg-black rounded-xl flex items-center justify-center">
            <div className="text-center">
              <div className="w-12 h-12 border-4 border-brand-500 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
              <p className="text-white font-medium">Encrypting video…</p>
              <p className="text-white/40 text-sm mt-1">This may take a few minutes</p>
            </div>
          </div>
        ) : (
          <div className="aspect-video bg-black rounded-xl flex items-center justify-center">
            <div className="text-center">
              <div className="text-5xl mb-4">⚠</div>
              <p className="text-white font-medium">Processing failed</p>
              <p className="text-white/40 text-sm mt-1">{video.status}</p>
            </div>
          </div>
        )}

        {/* Video info */}
        <div className="mt-6 animate-slide-up">
          <h1 className="text-2xl font-bold text-white">{video.title}</h1>
          {video.description && (
            <p className="text-white/50 mt-2 leading-relaxed">{video.description}</p>
          )}

          {/* Metadata row */}
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 mt-4 text-sm text-white/30">
            {video.duration && (
              <span className="flex items-center gap-1.5">
                <svg viewBox="0 0 16 16" fill="currentColor" className="w-3.5 h-3.5">
                  <path d="M8 1a7 7 0 100 14A7 7 0 008 1zm.5 6.5V4h-1v4l2.83 2.83.7-.71L8.5 7.5z"/>
                </svg>
                {formatDuration(video.duration)}
              </span>
            )}
            {video.resolution && (
              <span className="flex items-center gap-1.5">
                <svg viewBox="0 0 16 16" fill="currentColor" className="w-3.5 h-3.5">
                  <path d="M1 2h14v12H1V2zm1 1v10h12V3H2z"/>
                </svg>
                {video.resolution}
              </span>
            )}
            {video.fileSize && (
              <span>{formatBytes(video.fileSize)}</span>
            )}
            <span className="flex items-center gap-1.5 text-green-400">
              <svg viewBox="0 0 16 16" fill="currentColor" className="w-3.5 h-3.5">
                <path d="M8 1l6 2.5v3.5C14 11 11.5 14 8 15 4.5 14 2 11 2 7V3.5L8 1z"/>
              </svg>
              AES-128 encrypted
            </span>
          </div>
        </div>

        {/* Security info panel */}
        <div className="mt-6 p-4 card">
          <h3 className="text-sm font-semibold text-white/60 mb-3 uppercase tracking-wider">Security Details</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
            <div>
              <div className="text-white/30 text-xs mb-1">Encryption</div>
              <div className="text-white font-medium">AES-128 CBC</div>
            </div>
            <div>
              <div className="text-white/30 text-xs mb-1">Format</div>
              <div className="text-white font-medium">HLS (encrypted segments)</div>
            </div>
            <div>
              <div className="text-white/30 text-xs mb-1">Key Delivery</div>
              <div className="text-white font-medium">JWT-authenticated API</div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
