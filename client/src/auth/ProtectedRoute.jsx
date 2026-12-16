import { Navigate, Outlet } from "react-router-dom";
import { useAuth } from "./AuthContext.jsx";

export default function ProtectedRoute({ allowedRoles }) {
  const { user, loading, error } = useAuth();

  if (loading) {
    return <main className="auth-shell"><p className="muted">Checking your session…</p></main>;
  }
  if (error) {
    return <main className="auth-shell"><p className="form-error" role="alert">Unable to verify your session: {error}</p></main>;
  }
  if (!user) return <Navigate to="/login" replace />;
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <main className="auth-shell"><p className="form-error">You do not have access to this page.</p></main>;
  }
  return <Outlet />;
}
