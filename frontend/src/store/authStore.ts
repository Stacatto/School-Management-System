import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface User {
  id: string;
  name: string;
  email: string;
  role: string;
  avatar?: string;
  phone?: string | null;
}

interface AuthState {
  user: User | null;
  accessToken: string | null;
  refreshToken: null;
  setAuth: (user: User, accessToken: string, refreshToken?: string) => void;
  clearAuth: () => void;
  isAuthenticated: () => boolean;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: null,
      accessToken: null,
      refreshToken: null,
      setAuth: (user, accessToken, _refreshToken) => set({ user, accessToken, refreshToken: null }),
      clearAuth: () => set({ user: null, accessToken: null, refreshToken: null }),
      isAuthenticated: () => !!get().accessToken && !!get().user,
    }),
    {
      name: 'sms-auth',
      version: 2,
      partialize: (state) => ({ user: state.user, accessToken: state.accessToken, refreshToken: null }),
      migrate: (persistedState: any) => ({ ...persistedState, refreshToken: null }),
    }
  )
);
