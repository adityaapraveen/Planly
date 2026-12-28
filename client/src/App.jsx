import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext'
import { AppLayout } from './components/layout/AppLayout'
import { Landing } from './pages/Landing'
import { Login } from './pages/Login'
import { Register } from './pages/Register'
import { Dashboard } from './pages/Dashboard'
import { Projects } from './pages/Projects'
import { ProjectDetail } from './pages/ProjectDetail'
import { Settings } from './pages/Settings'
import { DrawingReport } from './pages/DrawingReport'
import { RevisionComparison } from './pages/RevisionComparison'
import { PlanStudio } from './pages/PlanStudio'

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        {import.meta.env.VITE_BACKEND_AVAILABLE === 'false' && (
          <div
            role="status"
            style={{
              padding: '9px 16px',
              background: '#e8f2ff',
              color: '#2c4768',
              fontSize: 13,
              textAlign: 'center',
            }}
          >
            <a href="/plan-studio-demo">
              <strong>Plan Studio</strong>
            </a>{' '}
            saves to this browser. Sign-in, AI and cloud history are awaiting database setup.
          </div>
        )}
        <Routes>
          {/* Public routes */}
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/plan-studio-demo" element={<PlanStudio demo />} />

          {/* Authenticated routes */}
          <Route element={<AppLayout />}>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/projects" element={<Projects />} />
            <Route path="/projects/:projectId" element={<ProjectDetail />} />
            <Route path="/drawings/:drawingId/report" element={<DrawingReport />} />
            <Route path="/drawings/:drawingId/compare" element={<RevisionComparison />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/plan-studio" element={<PlanStudio />} />
          </Route>

          {/* Fallback */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
