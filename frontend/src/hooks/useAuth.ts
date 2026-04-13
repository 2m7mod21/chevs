'use client';
import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { AuthUser, getStoredUser, getToken, logout as apiLogout } from '../lib/api';

export function useAuth() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = getToken();
    const storedUser = getStoredUser();
    if (token && storedUser) {
      setUser(storedUser);
    }
    setLoading(false);
  }, []);

  const logout = useCallback(async () => {
    try { await apiLogout(); } catch (_) {}
    setUser(null);
    router.push('/login');
  }, [router]);

  const requireAuth = useCallback(() => {
    if (!loading && !user) {
      router.push('/login');
    }
  }, [user, loading, router]);

  return { user, loading, logout, requireAuth, setUser };
}
