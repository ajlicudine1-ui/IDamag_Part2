import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import RaedRedirect from './RaedRedirect';
import { useSession, SessionLoading, SessionError } from './SessionContext';

export default function ProtectedRoute({ children, requiresAdmin = false }) {
  const location = useLocation();
  const { status, user } = useSession();
  if (status === 'loading') return <SessionLoading />;
  if (status === 'error') return <SessionError />;
  if (status !== 'verified' || !user) return <Navigate to="/login" state={{ from: location }} replace />;
  if (user.role === 'RAED') return <RaedRedirect />;
  if (requiresAdmin && user.role !== 'Admin') return <Navigate to="/" replace />;
  return children;
}
