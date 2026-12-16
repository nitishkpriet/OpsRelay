import { Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./auth/AuthContext.jsx";
import AuthPage from "./auth/AuthPage.jsx";
import ProtectedRoute from "./auth/ProtectedRoute.jsx";
import BugCreatePage from "./bugs/BugCreatePage.jsx";
import BugDashboard from "./bugs/BugDashboard.jsx";
import BugDetailPage from "./bugs/BugDetailPage.jsx";
import BugTrailLayout from "./bugs/BugTrailLayout.jsx";
import IncidentCreatePage from "./incidents/IncidentCreatePage.jsx";
import IncidentDashboard from "./incidents/IncidentDashboard.jsx";
import IncidentDetailPage from "./incidents/IncidentDetailPage.jsx";

const incidentRoles = ["admin", "tester", "developer", "responder"];
const bugTrailRoles = ["admin", "tester", "developer"];

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/register" element={<AuthPage mode="register" />} />
        <Route element={<ProtectedRoute allowedRoles={incidentRoles} />}>
          <Route element={<BugTrailLayout />}>
            <Route element={<ProtectedRoute allowedRoles={bugTrailRoles} />}>
              <Route path="/" element={<Navigate to="/bugs" replace />} />
              <Route path="/bugs" element={<BugDashboard />} />
              <Route path="/bugs/new" element={<BugCreatePage />} />
              <Route path="/bugs/:bugId" element={<BugDetailPage />} />
            </Route>
            <Route path="/incidents" element={<IncidentDashboard />} />
            <Route path="/incidents/new" element={<IncidentCreatePage />} />
            <Route path="/incidents/:incidentId" element={<IncidentDetailPage />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/bugs" replace />} />
      </Routes>
    </AuthProvider>
  );
}
