'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { getVideos, deleteVideo, getToken, getStoredUser, formatDuration, formatBytes, Video } from '../../lib/api';

const STATUS_COLORS: Record<string, string> = {
  ready: 'text-green-400 bg-green-400/10',
  processing: 'text-yellow-400 bg-yellow-400/10',
  uploading: 'text-blue-400 bg-blue-400/10',
  error: 'text-red-400 bg-red-400/10',
};

export default function DashboardPage() {
  const router = useRouter();
  const [videos, setVideos] = useState<Video[]>([]);
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState<string | null>(null);
  const user = getStoredUser();

  useEffect(() => {
    if (!getToken()) {
      router.push('/login');
      return;
    }
    fetchVideos();
  }, [router]);

  // Poll for processing updates
  useEffect(() => {
    const hasProcessing = videos.some(v => v.status === 'processing' || v.status === 'uploading');
    if (!hasProcessing) return;
    const interval = setInterval(fetchVideos, 5000);
    return () => clearInterval(interval);
  }, [videos]);

  const fetchVideos = async () => {
    try {
      const data = await getVideos();
      setVideos(data.videos);
    } catch {
      router.push('/login');
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this video and all its encrypted segments?')) return;
    setDeleting(id);
    try {
      await deleteVideo(id);
      setVideos(v => v.filter(x => x._id !== id));
    } catch (e) {
      alert('Delete failed');
    } finally {
      setDeleting(null);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('sv_token');
    localStorage.removeItem('sv_user');
    router.push('/login');
  };

  return (
    <div className="min-h-screen bg-surface-950">
      {/* Navbar */}
      <header className="border-b border-white/5 bg-surface-900/60 backdrop-blur-sm sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <svg viewBox="0 0 32 32" fill="none" className="w-7 h-7">
              <rect width="32" height="32" rx="8" fill="#4f6ef7"/>
              <path d="M16 6l8 3.5v5C24 19.5 20.5 23.5 16 25c-4.5-1.5-8-5.5-8-10.5v-5L16 6z" fill="white" fillOpacity="0.9"/>
            </svg>
            <span className="font-semibold text-white">SecureVid</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-white/40 text-sm hidden sm:block">
              {user?.username}
            </span>
            <Link href="/upload" className="btn-primary text-sm py-1.5 px-4">
              + Upload
            </Link>
            <button onClick={handleLogout} className="btn-ghost text-sm py-1.5">
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold text-white">My Videos</h1>
            <p className="text-white/40 text-sm mt-0.5">{videos.length} video{videos.length !== 1 ? 's' : ''}</p>
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3].map(i => (
              <div key={i} className="card aspect-video animate-pulse bg-white/5" />
            ))}
          </div>
        ) : videos.length === 0 ? (
          <div className="text-center py-20">
            <div className="text-6xl mb-4">🎬</div>
            <h2 className="text-xl font-semibold text-white mb-2">No videos yet</h2>
            <p className="text-white/40 mb-6">Upload your first video to get started</p>
            <Link href="/upload" className="btn-primary">Upload a video</Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 animate-fade-in">
            {videos.map(video => (
              <div key={video._id} className="card overflow-hidden group hover:border-white/20 transition-colors">
                {/* Thumbnail */}
                <Link href={`/video/${video._id}`} className="block relative aspect-video bg-black">
                  {video.thumbnailPath ? (
                    <img
                      src={`${process.env.NEXT_PUBLIC_API_URL}/api/stream/${video._id}/thumb.jpg`}
                      alt={video.title}
                      className="w-full h-full object-cover"
                      onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }}
                    />
                  ) : (
                    <div className="absolute inset-0 flex items-center justify-center">
                      <svg viewBox="0 0 48 48" fill="none" className="w-12 h-12 text-white/20">
                        <path d="M8 8l32 16-32 16V8z" fill="currentColor"/>
                      </svg>
                    </div>
                  )}
                  {/* Duration badge */}
                  {video.duration && (
                    <div className="absolute bottom-2 right-2 bg-black/80 text-white text-xs px-1.5 py-0.5 rounded font-mono">
                      {formatDuration(video.duration)}
                    </div>
                  )}
                  {/* Status badge */}
                  {video.status !== 'ready' && (
                    <div className={`absolute top-2 left-2 text-xs px-2 py-0.5 rounded-full font-medium ${STATUS_COLORS[video.status]}`}>
                      {video.status === 'processing' ? '⟳ Processing…' :
                       video.status === 'uploading' ? '↑ Uploading…' :
                       '✕ Error'}
                    </div>
                  )}
                  {/* Play overlay */}
                  {video.status === 'ready' && (
                    <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/30">
                      <div className="w-12 h-12 bg-brand-500 rounded-full flex items-center justify-center">
                        <svg viewBox="0 0 24 24" fill="white" className="w-6 h-6 ml-0.5">
                          <path d="M8 5v14l11-7z"/>
                        </svg>
                      </div>
                    </div>
                  )}
                </Link>

                {/* Info */}
                <div className="p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <h3 className="text-white font-medium text-sm truncate">{video.title}</h3>
                      <div className="flex items-center gap-2 mt-1 text-xs text-white/30">
                        {video.resolution && <span>{video.resolution}</span>}
                        {video.fileSize && <span>{formatBytes(video.fileSize)}</span>}
                      </div>
                    </div>
                    <button
                      onClick={() => handleDelete(video._id)}
                      disabled={deleting === video._id}
                      className="text-white/20 hover:text-red-400 transition-colors p-1 flex-shrink-0"
                      title="Delete"
                    >
                      {deleting === video._id ? (
                        <div className="w-4 h-4 border border-white/20 border-t-white/60 rounded-full animate-spin" />
                      ) : (
                        <svg viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4">
                          <path fillRule="evenodd" d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z" clipRule="evenodd"/>
                        </svg>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
