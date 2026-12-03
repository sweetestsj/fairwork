import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { userService } from '../services/api';
import { AUTH_UNAUTHORIZED_EVENT } from '../services/httpClient';
import type { User } from '../types/api';

export interface AuthContextValue {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (token: string, user: User) => void;
  logout: () => void;
  refreshUser: () => Promise<User | null>;
  updateSession: (user: User, newToken?: string) => void;
}

const defaultAuthContext: AuthContextValue = {
  user: null,
  token: null,
  isAuthenticated: false,
  isLoading: false,
  login: (newToken: string) => {
    localStorage.setItem('token', newToken);
  },
  logout: () => {
    localStorage.removeItem('token');
  },
  refreshUser: async () => null,
  updateSession: (_user: User, newToken?: string) => {
    if (newToken) {
      localStorage.setItem('token', newToken);
    }
  },
};

const AuthContext = createContext<AuthContextValue>(defaultAuthContext);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('token'));
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(() => Boolean(localStorage.getItem('token')));

  const clearSession = useCallback(() => {
    localStorage.removeItem('token');
    setToken(null);
    setUser(null);
    setIsLoading(false);
  }, []);

  const refreshUser = useCallback(async (): Promise<User | null> => {
    const activeToken = localStorage.getItem('token');
    if (!activeToken) {
      setToken(null);
      setUser(null);
      setIsLoading(false);
      return null;
    }

    try {
      const response = await userService.getProfile();
      if (response?.user) {
        setToken(activeToken);
        setUser(response.user);
        return response.user;
      }
      clearSession();
      return null;
    } catch {
      clearSession();
      return null;
    } finally {
      setIsLoading(false);
    }
  }, [clearSession]);

  useEffect(() => {
    let active = true;
    const initialToken = localStorage.getItem('token');

    if (!initialToken) {
      setIsLoading(false);
      return;
    }

    const hydrate = async () => {
      try {
        const response = await userService.getProfile();
        if (!active) return;
        if (response?.user) {
          setToken(initialToken);
          setUser(response.user);
        } else {
          clearSession();
        }
      } catch {
        if (!active) return;
        clearSession();
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    };

    hydrate();

    return () => {
      active = false;
    };
  }, [clearSession]);

  useEffect(() => {
    const handleUnauthorized = () => {
      clearSession();
    };

    window.addEventListener(AUTH_UNAUTHORIZED_EVENT, handleUnauthorized);
    return () => {
      window.removeEventListener(AUTH_UNAUTHORIZED_EVENT, handleUnauthorized);
    };
  }, [clearSession]);

  const login = useCallback((newToken: string, loggedInUser: User) => {
    localStorage.setItem('token', newToken);
    setToken(newToken);
    setUser(loggedInUser);
    setIsLoading(false);
  }, []);

  const updateSession = useCallback((updatedUser: User, newToken?: string) => {
    if (newToken) {
      localStorage.setItem('token', newToken);
      setToken(newToken);
    }
    setUser(updatedUser);
  }, []);

  const logout = useCallback(() => {
    clearSession();
  }, [clearSession]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      token,
      isAuthenticated: Boolean(token && user),
      isLoading,
      login,
      logout,
      refreshUser,
      updateSession,
    }),
    [user, token, isLoading, login, logout, refreshUser, updateSession]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextValue => useContext(AuthContext);
