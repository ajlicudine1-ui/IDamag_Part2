import React from 'react';
import { Navigate } from 'react-router-dom';
import RaedRedirect from './RaedRedirect';
import { useSession, SessionLoading, SessionError } from './SessionContext';

export default function PublicRoute({ children, allowStaffHome = false }) {
  const { status, user } = useSession();
  if (status === 'loading') return <SessionLoading />;
  if (status === 'error') return <SessionError allowGuest />;
  if (user?.role === 'RAED') return <RaedRedirect />;
  if (user?.role === 'Admin') return <Navigate to="/reports" replace />;
  if (user?.role === 'Staff' && !allowStaffHome) return <Navigate to="/" replace />;
  return children;
}
