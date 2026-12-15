
import React, { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import RaedRedirect from './RaedRedirect';
import { expireSessionAfterCloseGrace } from './sessionTimeout';
import {
  getCurrentUser,
  clearAuthSession
} from '../../services/api';

const PublicRoute = ({
  children,
  allowStaffHome = false
}) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let cancelled = false;

    const verifySession = async () => {
      setLoading(true);
      setError(false);

      expireSessionAfterCloseGrace();

      const token = sessionStorage.getItem('token');
      const version = sessionStorage.getItem(
        'idamag_auth_version'
      );

      if (!token || version !== '2') {
        clearAuthSession();
        setUser(null);
        setLoading(false);
        return;
      }

      try {
        const response = await getCurrentUser();
        const verifiedUser =
          response.data.user || response.data;

        if (cancelled) return;

        if (
          !verifiedUser?.id ||
          !verifiedUser.isActive ||
          !['Admin', 'Staff', 'RAED'].includes(
            verifiedUser.role
          )
        ) {
          clearAuthSession();
          setUser(null);
          return;
        }

        sessionStorage.setItem(
          'user',
          JSON.stringify(verifiedUser)
        );

        setUser(verifiedUser);

      } catch (err) {
        if (cancelled) return;

        if ([401, 403].includes(err.response?.status)) {
          clearAuthSession();
          setUser(null);
        } else {
          setError(true);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    verifySession();

    return () => {
      cancelled = true;
    };
  }, [retry]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="text-center">
          <div className="w-8 h-8 mx-auto mb-3 border-4 border-slate-200 border-t-moss-600 rounded-full animate-spin" />
          <p className="text-sm text-slate-500">
            Verifying session...
          </p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 gap-4">
        <p className="text-sm text-slate-600">
          Unable to verify your session.
        </p>

        <button
          onClick={() => setRetry(prev => prev + 1)}
          className="px-5 py-2 bg-moss-600 text-white rounded-xl text-sm"
        >
          Try Again
        </button>

        <button
          onClick={() => {
            clearAuthSession();
            setUser(null);
            setError(false);
          }}
          className="text-sm text-slate-500"
        >
          Continue as Guest
        </button>
      </div>
    );
  }

  if (user?.role === 'RAED') {
    return <RaedRedirect />;
  }

  if (user?.role === 'Admin') {
    return <Navigate to="/reports" replace />;
  }

  if (user?.role === 'Staff' && !allowStaffHome) {
    return <Navigate to="/" replace />;
  }

  return children;
};

export default PublicRoute;
