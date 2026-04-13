'use client';
import { useState, useRef, useCallback, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { uploadVideo, getVideoStatus, getToken, formatBytes } from '../../lib/api';

type Stage = 'idle' | 'uploading' | 'processing' | 'done' | 'error';

export default function UploadPage() {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [stage, setStage] = useState<Stage>('idle');
  const [uploadPct, setUploadPct] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [videoId, setVideoId] = useState<string | null>(null);

  useEffect(() => {
    if (!getToken()) router.push('/login');
  }, [router]);

  // Poll processing status after upload completes
  useEffect(() => {
    if (stage !== 'processing' || !videoId) return;
    const interval = setInterval(async () => {
      try {
        const { status, error } = await getVideoStatus(videoId);
        if (status === 'ready') {
          setStage('done');
          clearInterval(interval);
        } else if (status === 'error') {
          setErrorMsg(error || 'Processing failed');
          setStage('error');
          clearInterval(interval);
        }
      } catch {}
    }, 2500);
    return () => clearInterval(interval);
  }, [stage, videoId]);

  const acceptFile = (f: File) => {
    if (!f.type.startsWith('video/')) {
      setErrorMsg('Please upload a video file');
      return;
    }
    if (f.size > 2 * 1024 * 1024 * 1024) {
      setErrorMsg('File must be under 2 GB');
      return;
    }
    setFile(f);
    setErrorMsg('');
    // Auto-fill title from filename
    if (!title) {
      const name = f.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');
      setTitle(name.charAt(0).toUpperCase() + name.slice(1));
    }
  };

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files[0];
    if (f) acceptFile(f);
  }, [title]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || !title.trim()) return;
    setStage('uploading');
    setErrorMsg('');
    try {
      const { video } = await uploadVideo(file, title, description, (pct) => {
        setUploadPct(pct);
      });
      setVideoId(video._id);
      setStage('processing');
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || 'Upload failed');
      setStage('error');
    }
  };

  const reset = () => {
    setFile(null);
    setTitle('');
    setDescription('');
    setStage('idle');
    setUploadPct(0);
    setErrorMsg('');
    setVideoId(null);
  };

  return (
    <div className="min-h-screen bg-surface-950">
      {/* Navbar */}
      <header className="border-b border-white/5 bg-surface-900/60 backdrop-blur-sm sticky top-0 z-10">
        <div className="max-w-3xl mx-auto px-4 h-14 flex items-center gap-4">
          <Link href="/dashboard" className="text-white/40 hover:text-white transition-colors">
            ← Dashboard
          </Link>
          <span className="text-white/20">/</span>
          <span className="text-white font-medium">Upload Video</span>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-10">
        {/* Done state */}
        {stage === 'done' && (
          <div className="card p-10 text-center animate-fade-in">
            <div className="text-6xl mb-4">🎉</div>
            <h2 className="text-2xl font-bold text-white mb-2">Video is ready!</h2>
            <p className="text-white/40 mb-8">Your video has been encrypted and is ready to stream.</p>
            <div className="flex items-center justify-center gap-3">
              <button onClick={reset} className="btn-ghost">Upload another</button>
              <Link href={`/video/${videoId}`} className="btn-primary">Watch now →</Link>
            </div>
          </div>
        )}

        {/* Processing state */}
        {stage === 'processing' && (
          <div className="card p-10 text-center animate-fade-in">
            <div className="w-16 h-16 mx-auto mb-6 relative">
              <div className="absolute inset-0 border-4 border-brand-500/20 rounded-full" />
              <div className="absolute inset-0 border-4 border-transparent border-t-brand-500 rounded-full animate-spin" />
              <div className="absolute inset-3 flex items-center justify-center">
                <svg viewBox="0 0 24 24" fill="none" className="w-5 h-5 text-brand-400">
                  <path d="M12 2l2 7h7l-6 4.5 2 7L12 17l-5 3.5 2-7L3 9h7z" stroke="currentColor" strokeWidth="1.5"/>
                </svg>
              </div>
            </div>
            <h2 className="text-xl font-bold text-white mb-2">Encrypting your video…</h2>
            <p className="text-white/40 text-sm mb-1">FFmpeg is converting to HLS and applying AES-128 encryption</p>
            <p className="text-white/30 text-xs">This may take a few minutes depending on file size</p>
          </div>
        )}

        {/* Uploading state */}
        {stage === 'uploading' && (
          <div className="card p-10 animate-fade-in">
            <h2 className="text-xl font-bold text-white mb-2">Uploading…</h2>
            <p className="text-white/40 text-sm mb-6">{file?.name}</p>
            <div className="w-full bg-white/10 rounded-full h-2 overflow-hidden">
              <div
                className="h-full bg-brand-500 rounded-full transition-all duration-300"
                style={{ width: `${uploadPct}%` }}
              />
            </div>
            <div className="flex justify-between text-xs text-white/30 mt-2">
              <span>{uploadPct}%</span>
              <span>{formatBytes(file?.size)}</span>
            </div>
          </div>
        )}

        {/* Idle / form state */}
        {(stage === 'idle' || stage === 'error') && (
          <form onSubmit={handleSubmit} className="space-y-6 animate-fade-in">
            {errorMsg && (
              <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-lg text-red-400 text-sm">
                {errorMsg}
              </div>
            )}

            {/* Drop zone */}
            <div
              onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={onDrop}
              onClick={() => !file && fileInput.current?.click()}
              className={`
                relative border-2 border-dashed rounded-xl p-10 text-center cursor-pointer transition-all duration-200
                ${dragOver ? 'border-brand-500 bg-brand-500/10' : 'border-white/10 hover:border-white/20 bg-white/2'}
                ${file ? 'border-green-500/40 bg-green-500/5' : ''}
              `}
            >
              <input
                ref={fileInput}
                type="file"
                accept="video/*"
                className="hidden"
                onChange={e => { const f = e.target.files?.[0]; if (f) acceptFile(f); }}
              />
              {file ? (
                <div>
                  <div className="text-3xl mb-3">🎬</div>
                  <p className="text-white font-medium">{file.name}</p>
                  <p className="text-white/40 text-sm mt-1">{formatBytes(file.size)}</p>
                  <button
                    type="button"
                    onClick={e => { e.stopPropagation(); setFile(null); }}
                    className="mt-3 text-xs text-white/30 hover:text-white/60 transition-colors"
                  >
                    Remove file
                  </button>
                </div>
              ) : (
                <div>
                  <div className="text-4xl mb-4">📁</div>
                  <p className="text-white font-medium mb-1">Drop your video here</p>
                  <p className="text-white/30 text-sm">or click to browse — MP4, MOV, MKV, WebM up to 2 GB</p>
                </div>
              )}
            </div>

            {/* Metadata */}
            <div className="card p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-white/60 mb-1.5">Title *</label>
                <input
                  type="text"
                  required
                  maxLength={200}
                  value={title}
                  onChange={e => setTitle(e.target.value)}
                  placeholder="Enter video title"
                  className="input-field"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-white/60 mb-1.5">Description</label>
                <textarea
                  rows={3}
                  maxLength={2000}
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  placeholder="Optional description…"
                  className="input-field resize-none"
                />
              </div>
            </div>

            {/* Security info */}
            <div className="flex items-start gap-3 p-4 bg-brand-500/5 border border-brand-500/20 rounded-lg">
              <svg viewBox="0 0 20 20" fill="currentColor" className="w-5 h-5 text-brand-400 flex-shrink-0 mt-0.5">
                <path fillRule="evenodd" d="M10 1.944A11.954 11.954 0 012.166 5C2.056 5.649 2 6.319 2 7c0 5.225 3.34 9.67 8 11.317C14.66 16.67 18 12.225 18 7c0-.682-.057-1.35-.166-2.001A11.954 11.954 0 0110 1.944zM11 14a1 1 0 11-2 0 1 1 0 012 0zm0-7a1 1 0 10-2 0v3a1 1 0 102 0V7z" clipRule="evenodd"/>
              </svg>
              <div>
                <p className="text-brand-300 text-sm font-medium">End-to-end encrypted</p>
                <p className="text-white/40 text-xs mt-0.5">
                  Your video will be split into segments and each one AES-128 encrypted.
                  Downloaded files are unplayable without the authenticated key.
                </p>
              </div>
            </div>

            <button
              type="submit"
              disabled={!file || !title.trim()}
              className="btn-primary w-full h-11"
            >
              Upload &amp; Encrypt
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
