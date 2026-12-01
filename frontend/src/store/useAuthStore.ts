import { create } from 'zustand';
import { configureApiAuth } from '@/services/apiClient';
import {
  confirmPasswordReset,
  loginUser,
  logoutUser,
  refreshAuthToken,
  registerUser,
  requestPasswordReset,
  type BackendUser,
  type LoginPayload,
  type RegisterPayload,
} from '@/services/authApi';

const REFRESH_STORAGE_KEY = 'kairo.refresh_token';

function readStoredRefreshToken(): string | null {
  try {
    return window.sessionStorage.getItem(REFRESH_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredRefreshToken(token: string | null): void {
  try {
    if (token) {
      window.sessionStorage.setItem(REFRESH_STORAGE_KEY, token);
    } else {
      window.sessionStorage.removeItem(REFRESH_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors in restricted environments.
  }
}

export type AuthStatus = 'initializing' | 'authenticated' | 'unauthenticated';

interface AuthState {
  status: AuthStatus;
  accessToken: string | null;
  refreshToken: string | null;
  user: BackendUser | null;
  lastError: string | null;

  initializeAuth: () => Promise<void>;
  login: (payload: LoginPayload, rememberSession?: boolean) => Promise<BackendUser>;
  register: (payload: RegisterPayload) => Promise<BackendUser>;
  refreshSession: () => Promise<string | null>;
  logout: () => Promise<void>;
  forceSignOut: () => void;
  setUser: (user: BackendUser) => void;
  forgotPassword: (email: string) => Promise<{ message: string; reset_token?: string | null }>;
  resetPassword: (token: string, newPassword: string) => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  status: 'initializing',
  accessToken: null,
  refreshToken: null,
  user: null,
  lastError: null,

  initializeAuth: async () => {
    const storedRefresh = get().refreshToken ?? readStoredRefreshToken();
    if (!storedRefresh) {
      set({
        status: 'unauthenticated',
        accessToken: null,
        refreshToken: null,
        user: null,
      });
      return;
    }

    set({ refreshToken: storedRefresh, status: 'initializing' });
    const nextToken = await get().refreshSession();
    if (!nextToken) {
      set({
        status: 'unauthenticated',
        accessToken: null,
        refreshToken: null,
        user: null,
      });
    }
  },

  login: async (payload, rememberSession = true) => {
    set({ lastError: null });
    const auth = await loginUser(payload);
    writeStoredRefreshToken(rememberSession ? auth.refresh_token : null);
    set({
      status: 'authenticated',
      accessToken: auth.access_token,
      refreshToken: auth.refresh_token,
      user: auth.user,
      lastError: null,
    });
    return auth.user;
  },

  register: async (payload) => {
    set({ lastError: null });
    const auth = await registerUser(payload);
    writeStoredRefreshToken(auth.refresh_token);
    set({
      status: 'authenticated',
      accessToken: auth.access_token,
      refreshToken: auth.refresh_token,
      user: auth.user,
      lastError: null,
    });
    return auth.user;
  },

  refreshSession: async () => {
    const token = get().refreshToken ?? readStoredRefreshToken();
    if (!token) {
      return null;
    }
    try {
      const auth = await refreshAuthToken(token);
      writeStoredRefreshToken(auth.refresh_token);
      set({
        status: 'authenticated',
        accessToken: auth.access_token,
        refreshToken: auth.refresh_token,
        user: auth.user,
        lastError: null,
      });
      return auth.access_token;
    } catch {
      writeStoredRefreshToken(null);
      set({
        status: 'unauthenticated',
        accessToken: null,
        refreshToken: null,
        user: null,
      });
      return null;
    }
  },

  logout: async () => {
    const refreshToken = get().refreshToken ?? readStoredRefreshToken();
    const hasAccess = Boolean(get().accessToken);
    writeStoredRefreshToken(null);
    set({
      status: 'unauthenticated',
      accessToken: null,
      refreshToken: null,
      user: null,
      lastError: null,
    });
    if (hasAccess) {
      try {
        await logoutUser(refreshToken);
      } catch {
        // Session state is already cleared client-side.
      }
    }
  },

  forceSignOut: () => {
    writeStoredRefreshToken(null);
    set({
      status: 'unauthenticated',
      accessToken: null,
      refreshToken: null,
      user: null,
    });
  },

  setUser: (user) => set({ user }),

  forgotPassword: async (email) => requestPasswordReset(email),

  resetPassword: async (token, newPassword) => {
    await confirmPasswordReset(token, newPassword);
  },
}));

configureApiAuth({
  getAccessToken: () => useAuthStore.getState().accessToken,
  refreshAccessToken: () => useAuthStore.getState().refreshSession(),
  onUnauthorized: () => useAuthStore.getState().forceSignOut(),
});
