import { useEffect } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import type { UserRole } from '../../types';

export function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function AuthCheckSkeleton() {
  return (
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl min-h-[60vh]">
      <div className="animate-pulse flex flex-col gap-md">
        <div className="h-8 w-56 rounded-md bg-border-line" />
        <div className="h-44 w-full rounded-lg bg-border-line/70" />
      </div>
    </div>
  );
}

export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) return <AuthCheckSkeleton />;
  if (!user) {
    const returnTo = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?returnTo=${encodeURIComponent(returnTo)}`} replace />;
  }
  return <>{children}</>;
}

export function RequireRole({
  roles,
  loginPath = '/login',
  fallbackTo,
  children,
}: {
  roles: UserRole[];
  loginPath?: string;
  fallbackTo?: string;
  children: React.ReactNode;
}) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) return <AuthCheckSkeleton />;

  if (!user) {
    const returnTo = `${location.pathname}${location.search}`;
    return <Navigate to={`${loginPath}?returnTo=${encodeURIComponent(returnTo)}`} replace />;
  }

  if (!roles.includes(user.role)) {
    if (fallbackTo) {
      return <Navigate to={fallbackTo} replace />;
    }
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}
