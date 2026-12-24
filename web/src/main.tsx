import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createBrowserRouter, Navigate, Route, RouterProvider, Routes, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/auth";
import { Layout } from "./components/Layout";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Button, Loading } from "./components/ui";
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
import FeedPage from "./pages/FeedPage";
import ChatPage from "./pages/ChatPage";
import ModerationPage from "./pages/ModerationPage";
import StaffAttendancePage from "./pages/StaffAttendancePage";
import LeaderboardPage from "./pages/LeaderboardPage";
import BackupPage from "./pages/BackupPage";
import HelpPage from "./pages/HelpPage";
import "@fontsource-variable/inter";
import "./index.css";

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: (n, err) => n < 1 && !(err as { status?: number }).status, refetchOnWindowFocus: false } },
});

function Protected() {
  const { user, loading, offline, retry, isAdmin } = useAuth();
  if (loading) return <Loading />;
  if (offline)
    return (
      <div role="alert" className="mx-auto max-w-md px-6 py-24 text-center">
        <h1 className="text-xl font-semibold text-slate-900">Can't reach the server</h1>
        <p className="mt-2 text-sm text-slate-600">You're still signed in. Check your internet connection, then try again.</p>
        <Button className="mt-5" onClick={retry}>
          Try again
        </Button>
      </div>
    );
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
  const { pathname } = useLocation();
  return (
    <Layout>
      <ErrorBoundary key={pathname}>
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
        <Route path="/feed" element={<FeedPage />} />
        <Route path="/chat" element={<ChatPage />} />
        {isAdmin && <Route path="/moderation" element={<ModerationPage />} />}
        {isAdmin && <Route path="/attendance" element={<StaffAttendancePage />} />}
        {isAdmin && <Route path="/staff/:id" element={<StaffDetailPage />} />}
        {isAdmin && <Route path="/results" element={<ResultsPage />} />}
        {isAdmin && <Route path="/terms" element={<TermsPage />} />}
        {isAdmin && <Route path="/leaderboard" element={<LeaderboardPage />} />}
        {isAdmin && <Route path="/backup" element={<BackupPage />} />}
        <Route path="/help" element={<HelpPage />} />
        {isAdmin && <Route path="/settings" element={<SettingsPage />} />}
        {isAdmin && <Route path="/users" element={<UsersPage />} />}
        <Route path="/account" element={<AccountPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </ErrorBoundary>
    </Layout>
  );
}

// A data router, because asking before leaving unsaved work (lib/unsaved.ts) needs one.
const router = createBrowserRouter([{ path: "*", element: <Protected /> }]);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  </React.StrictMode>,
);
