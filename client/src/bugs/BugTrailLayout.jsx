import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { useState } from "react";
import { useAuth } from "../auth/AuthContext.jsx";

export default function BugTrailLayout() {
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
    <div className="app-shell">
      <header className="app-header">
        <Link
          className="app-brand"
          to={user.role === "responder" ? "/incidents" : "/bugs"}
          aria-label="OpsRelay home"
        >
          <span className="brand-mark">O</span>
          <span>OpsRelay<span className="brand-divider">/</span><strong>Response</strong></span>
        </Link>
        <nav className="primary-nav" aria-label="Main navigation">
          {user.role !== "responder" && (
            <NavLink to="/bugs" end className={({ isActive }) => isActive ? "nav-link active" : "nav-link"}>
              BugTrail
            </NavLink>
          )}
          <NavLink to="/incidents" end className={({ isActive }) => isActive ? "nav-link active" : "nav-link"}>
            Incidents
          </NavLink>
        </nav>
        <div className="account-actions">
          <span className="user-chip"><span className="user-avatar">{user.name.slice(0, 1).toUpperCase()}</span><span>{user.name}</span></span>
          <button className="button button-quiet" onClick={handleLogout}>Log out</button>
        </div>
      </header>
      {logoutError && <div className="global-alert error-alert" role="alert">{logoutError}</div>}
      <Outlet />
    </div>
  );
}
