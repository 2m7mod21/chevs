/**
 * api.ts — Centralized API client
 *
 * SECURITY: Every request automatically attaches the JWT from localStorage.
 * For the HLS key endpoint, the custom XHR loader (in SecurePlayer) also
 * uses this token so that decryption key fetches are authenticated.
 */

import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

export const api = axios.create({
  baseURL: `${API_URL}/api`,
  withCredentials: true,
  timeout: 30000,
});

// ── Request interceptor: attach JWT ──────────────────────────────────────────
api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = typeof window !== 'undefined'
    ? localStorage.getItem('sv_token')
    : null;

  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// ── Response interceptor: handle 401 globally ────────────────────────────────
api.interceptors.response.use(
  (response) => response,
  (error: AxiosError) => {
    if (error.response?.status === 401) {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('sv_token');
        localStorage.removeItem('sv_user');
        // Redirect to login (unless already there)
        if (!window.location.pathname.startsWith('/login')) {
          window.location.href = '/login';
        }
      }
    }
    return Promise.reject(error);
  }
);

// ── Auth ─────────────────────────────────────────────────────────────────────
export interface AuthUser {
  _id: string;
  email: string;
  username: string;
  role: string;
}

export async function register(email: string, username: string, password: string) {
  const { data } = await api.post('/auth/register', { email, username, password });
  return data as { token: string; user: AuthUser };
}

export async function login(email: string, password: string) {
  const { data } = await api.post('/auth/login', { email, password });
  return data as { token: string; user: AuthUser };
}

export async function logout() {
  await api.post('/auth/logout');
  localStorage.removeItem('sv_token');
  localStorage.removeItem('sv_user');
}

export async function getMe() {
  const { data } = await api.get('/auth/me');
  return data.user as AuthUser;
}

// ── Videos ───────────────────────────────────────────────────────────────────
export interface Video {
  _id: string;
  title: string;
  description?: string;
  status: 'uploading' | 'processing' | 'ready' | 'error';
  duration?: number;
  resolution?: string;
  thumbnailPath?: string;
  fileSize?: number;
  createdAt: string;
  streamUrl?: string;
}

export async function getVideos(page = 1, limit = 20) {
  const { data } = await api.get('/videos', { params: { page, limit } });
  return data as { videos: Video[]; pagination: { page: number; total: number; pages: number } };
}

export async function getVideo(id: string) {
  const { data } = await api.get(`/videos/${id}`);
  return data.video as Video;
}

export async function getVideoStatus(id: string) {
  const { data } = await api.get(`/videos/${id}/status`);
  return data as { status: string; error?: string };
}

export async function deleteVideo(id: string) {
  await api.delete(`/videos/${id}`);
}

export async function uploadVideo(
  file: File,
  title: string,
  description: string,
  onProgress?: (pct: number) => void
) {
  const form = new FormData();
  form.append('video', file);
  form.append('title', title);
  form.append('description', description);

  const { data } = await api.post('/videos/upload', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    onUploadProgress: (e) => {
      if (onProgress && e.total) {
        onProgress(Math.round((e.loaded * 100) / e.total));
      }
    },
  });
  return data as { video: Video };
}

// ── Helpers ──────────────────────────────────────────────────────────────────
export function getToken(): string | null {
  return typeof window !== 'undefined' ? localStorage.getItem('sv_token') : null;
}

export function setAuth(token: string, user: AuthUser) {
  localStorage.setItem('sv_token', token);
  localStorage.setItem('sv_user', JSON.stringify(user));
}

export function getStoredUser(): AuthUser | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem('sv_user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function formatDuration(seconds?: number): string {
  if (!seconds) return '--:--';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatBytes(bytes?: number): string {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
