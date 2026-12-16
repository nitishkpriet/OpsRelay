import { Link, Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { useState } from "react";
import { AuthProvider, useAuth } from "./auth/AuthContext.jsx";
import AuthPage from "./auth/AuthPage.jsx";
import ProtectedRoute from "./auth/ProtectedRoute.jsx";

function Dashboard() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [logoutError, setLogoutError] = useState("");

  async function handleLogout() {
    setLogoutError("");
    try {
      await logout();
      navigate("/login", { replace: true });
    } catch (error) {
      setLogoutError(error.message);
    }
  }

  return (
    <main className="dashboard-shell">
      <header className="dashboard-header">
        <Link className="brand" to="/">OpsRelay</Link>
        <button className="secondary-button" onClick={handleLogout}>Log out</button>
      </header>
      <section className="dashboard-content">
        <p className="eyebrow">Context, carried forward</p>
        <h1>Welcome, {user.name}</h1>
        <p className="muted">Your OpsRelay workspace is ready.</p>
        {logoutError && <p className="form-error" role="alert">{logoutError}</p>}
        <div className="role-card">
          <span className="muted">Your role</span>
          <strong>{user.role}</strong>
        </div>
      </section>
    </main>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/register" element={<AuthPage mode="register" />} />
        <Route element={<ProtectedRoute />}>
          <Route path="/" element={<Dashboard />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}
