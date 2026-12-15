import React, { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import RaedRedirect from './RaedRedirect';
import { expireSessionAfterCloseGrace } from './sessionTimeout';
import { getCurrentUser, clearAuthSession } from '../../services/api';

const VALID_ROLES = ['Admin', 'Staff', 'RAED'];

const ProtectedRoute = ({ children, requiresAdmin = false }) => {
  const location = useLocation();
  const [result, setResult] = useState(null);
  const [retry, setRetry] = useState(0);
  const routeKey = location.key;
  const token = sessionStorage.getItem('token');

  useEffect(() => {
    let cancelled = false;
    const verify = async () => {
      if (expireSessionAfterCloseGrace() || !token ||
          sessionStorage.getItem('idamag_auth_version') !== '2') {
        clearAuthSession();
        if (!cancelled) setResult({ routeKey, token, retry, status: 'denied' });
        return;
      }
      try {
        const { data: user } = await getCurrentUser();
        if (cancelled || sessionStorage.getItem('token') !== token) return;
        if (!user?.id || !user.isActive || !VALID_ROLES.includes(user.role)) {
          clearAuthSession();
          setResult({ routeKey, token, retry, status: 'denied' });
          return;
        }
        sessionStorage.setItem('user', JSON.stringify(user));
        setResult({ routeKey, token, retry, status: 'verified', user });
      } catch (error) {
        if (cancelled) return;
        const denied = [401, 403].includes(error.response?.status);
        if (denied && sessionStorage.getItem('token') === token) clearAuthSession();
        setResult({ routeKey, token, retry, status: denied ? 'denied' : 'error' });
      }
    };
    verify();
    return () => { cancelled = true; };
  }, [routeKey, token, retry]);

  if (!token || sessionStorage.getItem('idamag_auth_version') !== '2') {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }
  if (!result || result.routeKey !== routeKey || result.token !== token || result.retry !== retry) {
    return <div className="min-h-screen flex items-center justify-center text-slate-500" role="status">Verifying session...</div>;
  }
  if (result.status === 'denied') {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }
  if (result.status === 'error') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 text-slate-600">
        <p>Unable to verify your session. Please try again.</p>
        <button type="button" className="rounded-xl bg-moss-600 px-5 py-2 text-white" onClick={() => setRetry(value => value + 1)}>Retry</button>
      </div>
    );
  }
  const { user } = result;
  if (user.role === 'RAED') return <RaedRedirect />;
  if (requiresAdmin && user.role !== 'Admin') return <Navigate to="/" replace />;
  return children;
};

export default ProtectedRoute;
