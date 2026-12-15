
import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
});

// ============================================================
// SESSION MANAGEMENT
// ============================================================

export const clearAuthSession = () => {
  sessionStorage.removeItem('token');
  sessionStorage.removeItem('user');
  sessionStorage.removeItem('idamag_auth_version');
  sessionStorage.removeItem('idamag_pending_close_at');
};

// ============================================================
// REQUEST INTERCEPTOR
// Attach verified JWT instead of X-User-Id
// ============================================================

api.interceptors.request.use(
  (config) => {
    const token = sessionStorage.getItem('token');

    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    return config;
  },
  (error) => Promise.reject(error)
);

// ============================================================
// RESPONSE INTERCEPTOR
// Handle invalid or expired authentication
// ============================================================

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const requestUrl = error.config?.url || '';

    const isPublicAuthRequest =
      requestUrl === '/login' ||
      requestUrl === '/register';

    if (
      status === 401 &&
      !isPublicAuthRequest &&
      requestUrl !== '/logout' &&
      !requestUrl.endsWith('/password') &&
      sessionStorage.getItem('token')
    ) {
      clearAuthSession();

      if (window.location.pathname !== '/login') {
        window.location.replace('/login');
      }
    }

    return Promise.reject(error);
  }
);

// ============================================================
// AUTHENTICATION
// ============================================================

export const login = (data) =>
  api.post('/login', data);

export const register = (data) =>
  api.post('/register', data);

export const getCurrentUser = () =>
  api.get('/me');

export const logLogout = () =>
  api.post('/logout');

// ============================================================
// OFFICES
// ============================================================

export const getOffices = () =>
  api.get('/offices');

export const createOffice = (data) =>
  api.post('/offices', data);

export const updateOffice = (id, data) =>
  api.put(`/offices/${id}`, data);

export const deleteOffice = (id) =>
  api.delete(`/offices/${id}`);

// ============================================================
// DIVISIONS
// ============================================================

export const getDivisions = (officeId) => {
  const url = officeId
    ? `/divisions?officeId=${officeId}`
    : '/divisions';

  return api.get(url);
};

export const createDivision = (data) =>
  api.post('/divisions', data);

export const updateDivision = (id, data) =>
  api.put(`/divisions/${id}`, data);

export const deleteDivision = (id) =>
  api.delete(`/divisions/${id}`);

// ============================================================
// REPORTS
// ============================================================

export const getReports = (params = {}) => {
  const query = new URLSearchParams(params).toString();

  return api.get(`/reports?${query}`);
};

export const createReport = (data) =>
  api.post('/reports', data);

export const updateReport = (id, data) =>
  api.put(`/reports/${id}`, data);

export const deleteReport = (id) =>
  api.delete(`/reports/${id}`);

// ============================================================
// WORKSHEETS
// ============================================================

export const getWorksheets = (dashboardId) =>
  api.get('/worksheets', {
    params: dashboardId ? { dashboardId } : {}
  });

export const createWorksheet = (data) =>
  api.post('/worksheets', data);

export const updateWorksheet = (id, data) =>
  api.put(`/worksheets/${id}`, data);

export const deleteWorksheet = (id) =>
  api.delete(`/worksheets/${id}`);

// ============================================================
// USER MANAGEMENT — ADMIN ONLY
// ============================================================

export const getUsers = () =>
  api.get('/users');

export const createUser = (data) =>
  api.post('/users', data);

export const updateUser = (id, data) =>
  api.put(`/users/${id}`, data);

export const deleteUser = (id) =>
  api.delete(`/users/${id}`);

export const updateUserStatus = (id, isActive) =>
  api.patch(`/users/${id}/status`, { isActive });

// ============================================================
// PASSWORD MANAGEMENT
// ============================================================

export const changePassword = (id, data) =>
  api.put(`/users/${id}/password`, data);

// ============================================================
// ACTIVITY LOGS
// ============================================================

export const getActivityLogs = (params = {}) => {
  const query = new URLSearchParams(params).toString();

  return api.get(`/activity-logs?${query}`);
};

// ============================================================
// FEEDBACK
// ============================================================

export const getDashboardFeedback = () =>
  api.get('/dashboard-feedback');

export const submitDashboardFeedback = (data) =>
  api.post('/dashboard-feedback', data);

export const getWebsiteFeedback = () =>
  api.get('/website-feedback');

export const submitWebsiteFeedback = (data) =>
  api.post('/website-feedback', data);

export default api;
