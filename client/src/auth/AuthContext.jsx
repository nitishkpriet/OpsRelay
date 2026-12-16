import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { authApi } from "./api.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    authApi.currentUser()
      .then((currentUser) => {
        if (active) setUser(currentUser);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const value = useMemo(() => ({
    user,
    loading,
    error,
    async login(credentials) {
      const loggedInUser = await authApi.login(credentials);
      setUser(loggedInUser);
      setError("");
      return loggedInUser;
    },
    async register(details) {
      const registeredUser = await authApi.register(details);
      setUser(registeredUser);
      setError("");
      return registeredUser;
    },
    async logout() {
      await authApi.logout();
      setUser(null);
    }
  }), [user, loading, error]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider");
  return context;
}
