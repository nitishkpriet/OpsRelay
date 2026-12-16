import { Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./auth/AuthContext.jsx";
import AuthPage from "./auth/AuthPage.jsx";
import ProtectedRoute from "./auth/ProtectedRoute.jsx";
import BugCreatePage from "./bugs/BugCreatePage.jsx";
import BugDashboard from "./bugs/BugDashboard.jsx";
import BugDetailPage from "./bugs/BugDetailPage.jsx";
import BugTrailLayout from "./bugs/BugTrailLayout.jsx";

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/register" element={<AuthPage mode="register" />} />
        <Route element={<ProtectedRoute allowedRoles={["admin", "tester", "developer"]} />}>
          <Route element={<BugTrailLayout />}>
            <Route path="/" element={<Navigate to="/bugs" replace />} />
            <Route path="/bugs" element={<BugDashboard />} />
            <Route path="/bugs/new" element={<BugCreatePage />} />
            <Route path="/bugs/:bugId" element={<BugDetailPage />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/bugs" replace />} />
      </Routes>
    </AuthProvider>
  );
}
