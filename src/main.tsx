import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import Layout from './components/Layout'
import RequireAuth from './components/RequireAuth'
import Landing from './pages/Landing'
import Login from './pages/Login'
import ForgotPassword from './pages/ForgotPassword'
import SetPassword from './pages/SetPassword'
import ResetPassword from './pages/ResetPassword'
import Projects from './pages/Projects'
import Dashboard from './pages/Dashboard'
import Supervisors from './pages/Supervisors'
import Settings from './pages/Settings'
import Wages from './pages/Wages'
import Equipment from './pages/Equipment'
import Materials from './pages/Materials'
import OtherCosts from './pages/OtherCosts'
import Subcontractors from './pages/Subcontractors'
import SupervisorDetail from './pages/SupervisorDetail'
import Costs from './pages/Costs'
import Reports from './pages/Reports'
import ProjectWorkspace from './pages/ProjectWorkspace'
import ProjectManagement from './pages/ProjectManagement'
import Invoices from './pages/Invoices'
import '@fontsource/poppins/400.css'
import '@fontsource/poppins/500.css'
import '@fontsource/poppins/600.css'
import './index.css'
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><QueryClientProvider client={new QueryClient()}><BrowserRouter>
    <Routes><Route path="/" element={<Landing />} /><Route path="login" element={<Login />} />
      <Route path="forgot-password" element={<ForgotPassword />} />
      <Route path="set-password" element={<SetPassword />} />
      <Route path="reset-password" element={<ResetPassword />} />
      <Route element={<RequireAuth><Layout /></RequireAuth>}>
      <Route path="projects" element={<Projects />} />
      <Route path="projects/:projectId/:tab?" element={<ProjectWorkspace />} />
      <Route path="supervisors" element={<Supervisors />} />
      <Route path="supervisors/:id" element={<SupervisorDetail />} />
      <Route path="wages" element={<Wages />} />
      <Route path="equipment" element={<Equipment />} />
      <Route path="materials" element={<Materials />} />
      <Route path="other-costs" element={<OtherCosts />} />
      <Route path="subcontractors" element={<Subcontractors />} />
      <Route path="settings" element={<Settings />} />
      <Route path="dashboard" element={<Dashboard />} />
      <Route path="project-management" element={<ProjectManagement />} />
      <Route path="invoices" element={<Invoices />} />
      <Route path="project-management/work-done" element={<Costs />} />
      <Route path="project-management/:projectId/:tab?" element={<ProjectWorkspace />} />
      <Route path="reports" element={<Reports />} />
    </Route></Routes></BrowserRouter></QueryClientProvider></React.StrictMode>)

