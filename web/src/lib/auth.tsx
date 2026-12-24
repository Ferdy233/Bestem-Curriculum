import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, ApiError, tokenStore, type User } from "./api";
import { askFingerprint } from "./fingerprint";

type AuthState = {
  user: User | null;
  loading: boolean;
  /** Signed in, but the server couldn't be reached to confirm it. */
  offline: boolean;
  retry: () => void;
  /** `appeal` goes to the administrators if the account turns out to be blocked. */
  login: (email: string, password: string, appeal?: string) => Promise<void>;
  loginWithFingerprint: () => Promise<void>;
  logout: () => void;
  isAdmin: boolean;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(!!tokenStore.get());
  const [offline, setOffline] = useState(false);
  const qc = useQueryClient();

  const logout = useCallback(() => {
    tokenStore.clear();
    setUser(null);
    qc.clear();
  }, [qc]);

  const check = useCallback(() => {
    if (!tokenStore.get()) return;
    setLoading(true);
    setOffline(false);
    api<{ user: User }>("/auth/me")
      .then((r) => setUser(r.user))
      // Only a 401 means the sign-in is no longer good (api() clears it). Anything else is a bad connection or server.
      .catch((e) => setOffline(!(e instanceof ApiError && e.status === 401)))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    check();
    const onLogout = () => logout();
    window.addEventListener("bestem:logout", onLogout);
    return () => window.removeEventListener("bestem:logout", onLogout);
  }, [logout, check]);

  const login = async (email: string, password: string, appeal?: string) => {
    const r = await api<{ token: string; user: User }>("/auth/login", { body: { email, password, appeal } });
    tokenStore.set(r.token);
    setUser(r.user);
  };
  const loginWithFingerprint = async () => {
    const r = await api<{ token: string; user: User }>("/auth/fingerprint/login", { body: await askFingerprint("/auth/fingerprint/options") });
    tokenStore.set(r.token);
    setUser(r.user);
  };

  return (
    <AuthContext.Provider value={{ user, loading, offline, retry: check, login, loginWithFingerprint, logout, isAdmin: user?.role === "ADMIN" }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
