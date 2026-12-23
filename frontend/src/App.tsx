import { lazy, Suspense, type ReactNode } from "react";
import { BrowserRouter, Link, Navigate, Outlet, Route, Routes } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import AdminLayout from "./layouts/AdminLayout";
import { ChatProvider } from "./context/ChatContext";
import { ProfileContext, useProfile } from "./context/ProfileContext";
import { fetchCurrentProfile, profileQueryKey, type PortalRole } from "./lib/roleApi";
import { PageSkeleton } from "./components/ui/Skeleton";
import ServerWakeBanner from "./components/ServerWakeBanner";

// Every page is its own chunk: the browser only downloads the screen the person actually opens.
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Leads = lazy(() => import("./pages/Leads"));
const ModulePages = lazy(() => import("./pages/ModulePages"));
const SkylantLogin = lazy(() => import("./pages/login"));
const SalesDashboard = lazy(() => import("./pages/SalesDashboard"));
const GroupsAmbassadors = lazy(() => import("./pages/GroupsAmbassadors"));
const Notifications = lazy(() => import("./pages/Notifications"));
const Workspace = lazy(() => import("./pages/Workspace"));
const Chat = lazy(() => import("./pages/Chat"));
const DailyReports = lazy(() => import("./pages/DailyReports"));
const PublicReferralPage = lazy(() => import("./pages/PublicReferralPage"));
const AdminAccounts = lazy(() => import("./pages/AdminAccounts"));

const ALL: PortalRole[] = ["admin", "manager", "sales_executive", "other"];
const STAFF: PortalRole[] = ["admin", "manager", "sales_executive"];
const MANAGEMENT: PortalRole[] = ["admin", "manager"];

/** Where each role lands when it opens a page it is not allowed to see. */
const homeFor = (role: PortalRole) => (role === "sales_executive" ? "/sales-dashboard" : role === "other" ? "/workspace" : "/dashboard");

/** Loads the signed-in user ONCE for the whole session and keeps the sidebar/header mounted while pages change. */
function AuthShell() {
  const query = useQuery({ queryKey: profileQueryKey(), queryFn: fetchCurrentProfile, staleTime: 5 * 60_000, retry: false });
  if (query.isLoading) return <div className="boot-screen"><PageSkeleton /></div>;
  if (query.isError) return <div className="empty-state-panel boot-error" role="alert"><strong>Cannot reach the server</strong><span>Check your connection, then try again.</span><button className="primary-button" onClick={() => void query.refetch()}>Retry</button></div>;
  const profile = query.data;
  if (!profile || profile.is_active === false) return <Navigate to="/login" replace />;
  if (profile.must_change_password) return <Navigate to="/login?changePassword=1" replace />; // temporary password: choose your own first
  return <ProfileContext.Provider value={profile}>
    <ChatProvider>
      <AdminLayout profile={profile}><Suspense fallback={<PageSkeleton />}><Outlet /></Suspense></AdminLayout>
    </ChatProvider>
  </ProfileContext.Provider>;
}

/** Blocks a page for roles that should not see it (the API enforces the same rules on the server). */
function RoleGate({ allowed, children }: { allowed: PortalRole[]; children: ReactNode }) {
  const profile = useProfile();
  return allowed.includes(profile.role) ? <>{children}</> : <Navigate to={homeFor(profile.role)} replace />;
}

function NotFound() {
  return <div className="not-found"><h1>404</h1><p>We could not find that page.</p><Link className="primary-button" to="/login">Go to the portal</Link></div>;
}

/** Team and program management are for admin/manager only; settings and follow-ups are open to everyone with a login. */
<<<<<<< HEAD
const moduleRoles = (path: string): PortalRole[] => (["/sales-team", "/programs", "/reports"].includes(path) ? MANAGEMENT : ["/follow-ups", "/settings"].includes(path) ? ALL : STAFF);
=======
const moduleRoles = (path: string): PortalRole[] => (["/sales-team", "/programs"].includes(path) ? MANAGEMENT : ["/follow-ups", "/settings"].includes(path) ? ALL : STAFF);
>>>>>>> origin/main
const modulePaths = ["/sales-team", "/colleges", "/programs", "/follow-ups", "/reports", "/excel-import", "/excel-export", "/settings"];

export default function App() {
  const gate = (allowed: PortalRole[], element: ReactNode) => <RoleGate allowed={allowed}>{element}</RoleGate>;
  return <BrowserRouter>
    <ServerWakeBanner />
    <Suspense fallback={<div className="boot-screen"><PageSkeleton /></div>}>
      <Routes>
        <Route path="/login" element={<SkylantLogin />} />
        <Route path="/r/:referralCode" element={<PublicReferralPage />} />
        <Route element={<AuthShell />}>
          <Route path="/dashboard" element={gate(MANAGEMENT, <Dashboard />)} />
          <Route path="/sales-dashboard" element={gate(["sales_executive"], <SalesDashboard />)} />
          <Route path="/workspace" element={gate(ALL, <Workspace />)} />
          <Route path="/admin/accounts" element={gate(["admin"], <AdminAccounts />)} />
          <Route path="/notifications" element={gate(ALL, <Notifications />)} />
          <Route path="/chat" element={gate(ALL, <Chat />)} />
          <Route path="/daily-reports" element={gate(ALL, <DailyReports />)} />
          <Route path="/groups-campus-ambassadors" element={gate(STAFF, <GroupsAmbassadors />)} />
          <Route path="/leads" element={<Navigate to="/leads/all" replace />} />
          <Route path="/leads/:section" element={gate(STAFF, <Leads />)} />
          {modulePaths.map((path) => <Route key={path} path={path} element={gate(moduleRoles(path), <ModulePages path={path} />)} />)}
        </Route>
        <Route path="/" element={<Navigate to="/login" replace />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  </BrowserRouter>;
}
