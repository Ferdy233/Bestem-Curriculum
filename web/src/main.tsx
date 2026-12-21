import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/auth";
import { Layout } from "./components/Layout";
import { Loading } from "./components/ui";
import LoginPage from "./pages/LoginPage";
import DashboardPage from "./pages/DashboardPage";
import ProgramsPage from "./pages/ProgramsPage";
import ProgramEditorPage from "./pages/ProgramEditorPage";
import StudentsPage from "./pages/StudentsPage";
import StudentDetailPage from "./pages/StudentDetailPage";
import ClassesPage from "./pages/ClassesPage";
import ClassDetailPage from "./pages/ClassDetailPage";
import UsersPage from "./pages/UsersPage";
import AccountPage from "./pages/AccountPage";
import TermsPage from "./pages/TermsPage";
import SettingsPage from "./pages/SettingsPage";
import ResultsPage from "./pages/ResultsPage";
import ReportCardsPage from "./pages/ReportCardsPage";
import SchoolsPage from "./pages/SchoolsPage";
import SchoolDetailPage from "./pages/SchoolDetailPage";
import TimetablePage from "./pages/TimetablePage";
import ReportsPage from "./pages/ReportsPage";
import SessionReportPage from "./pages/SessionReportPage";
import StaffDetailPage from "./pages/StaffDetailPage";
import EventsPage from "./pages/EventsPage";
import "@fontsource-variable/inter";
import "./index.css";

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: (n, err) => n < 1 && !(err as { status?: number }).status, refetchOnWindowFocus: false } },
});

function Protected() {
  const { user, loading, isAdmin } = useAuth();
  if (loading) return <Loading />;
  if (!user) return <LoginPage />;
  return (
    <Routes>
      {/* Report cards print on their own, without the app sidebar. */}
      <Route path="/report-cards/:classId" element={<ReportCardsPage />} />
      <Route path="*" element={<AppPages isAdmin={isAdmin} />} />
    </Routes>
  );
}

function AppPages({ isAdmin }: { isAdmin: boolean }) {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/curriculum" element={<ProgramsPage />} />
        <Route path="/curriculum/:id" element={<ProgramEditorPage />} />
        <Route path="/classes" element={<ClassesPage />} />
        <Route path="/classes/:id" element={<ClassDetailPage />} />
        <Route path="/students" element={<StudentsPage />} />
        <Route path="/students/:id" element={<StudentDetailPage />} />
        <Route path="/schools" element={<SchoolsPage />} />
        <Route path="/schools/:id" element={<SchoolDetailPage />} />
        <Route path="/timetable" element={<TimetablePage />} />
        <Route path="/reports" element={<ReportsPage />} />
        <Route path="/reports/session/:id" element={<SessionReportPage />} />
        <Route path="/events" element={<EventsPage />} />
        {isAdmin && <Route path="/staff/:id" element={<StaffDetailPage />} />}
        {isAdmin && <Route path="/results" element={<ResultsPage />} />}
        {isAdmin && <Route path="/terms" element={<TermsPage />} />}
        {isAdmin && <Route path="/settings" element={<SettingsPage />} />}
        {isAdmin && <Route path="/users" element={<UsersPage />} />}
        <Route path="/account" element={<AccountPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <Protected />
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  </React.StrictMode>,
);
