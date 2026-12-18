import axios from 'axios';
import { getAccessToken, isMultiTenant, refresh } from './session';

function getApiBaseUrl() {
  const raw = (import.meta.env.VITE_API_URL || '').trim();
  if (!raw || raw === '/api' || raw === '/api/') {
    return '/api';
  }
  let url = raw.replace(/\/+$/, '');
  // On Windows, localhost often resolves to IPv6 (::1) which connection-refuses when backend binds IPv4 127.0.0.1
  url = url.replace('http://localhost:8002', 'http://127.0.0.1:8002');
  if (!url.startsWith('http://') && !url.startsWith('https://') && !url.startsWith('/')) {
    url = `https://${url}`;
  }
  return url.endsWith('/api') ? url : `${url}/api`;
}

const API_BASE_URL = getApiBaseUrl();

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request interceptor
api.interceptors.request.use(
  (config) => {
    if (typeof FormData !== 'undefined' && config.data instanceof FormData && config.headers) {
      delete config.headers['Content-Type'];
    }
    // Multi-tenant mode: the hospital workspace comes from the access token.
    const token = getAccessToken();
    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Response interceptor
api.interceptors.response.use(
  (response) => {
    return response;
  },
  async (error) => {
    const original = error?.config;
    // Multi-tenant mode: an expired access token is renewed once from the refresh cookie.
    // Requests made before sign-in (no token) are simply rejected.
    if (isMultiTenant() && error?.response?.status === 401 && original && !original._retried && getAccessToken()) {
      original._retried = true;
      try {
        await refresh();
        return api(original);
      } catch {
        window.dispatchEvent(new Event('echoai_session_expired'));
      }
    }
    return Promise.reject(error);
  }
);

export default api;
