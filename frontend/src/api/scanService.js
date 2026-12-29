import api from './axios';

let dashboardStatsCache = null;
let dashboardStatsRequest = null;

const invalidateDashboardStats = () => {
  dashboardStatsCache = null;
  dashboardStatsRequest = null;
};

export const scanService = {
  getScans: async (params = {}) => {
    const response = await api.get('/scans', { params });
    return response.data;
  },

  getScan: async (id) => {
    const response = await api.get(`/scans/${id}`);
    return response.data;
  },

  getScansByPatient: async (patientId) => {
    const response = await api.get(`/scans/patient/${patientId}`);
    return response.data;
  },

  createScan: async (scanData) => {
    const response = await api.post('/scans', scanData);
    invalidateDashboardStats();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('echoai_scans_updated'));
    }
    return response.data;
  },

  updateScan: async (id, scanData) => {
    const response = await api.put(`/scans/${id}`, scanData);
    invalidateDashboardStats();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('echoai_scans_updated'));
    }
    return response.data;
  },

  updateScanPriority: async (id, priority, role) => {
    const response = await api.patch(
      `/scans/${id}/priority`,
      { priority, role },
      { headers: { 'x-user-role': role || '' } }
    );
    invalidateDashboardStats();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('echoai_scans_updated'));
      window.dispatchEvent(new Event('echoai_visits_updated'));
    }
    return response.data;
  },

  updateVisitPriority: async (visitId, priority, role) => {
    const response = await api.patch(
      `/visits/${visitId}/priority`,
      { priority, role },
      { headers: { 'x-user-role': role || '' } }
    );
    invalidateDashboardStats();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('echoai_scans_updated'));
      window.dispatchEvent(new Event('echoai_visits_updated'));
    }
    return response.data;
  },

  updateScanStatus: async (id, status, role) => {
    const response = await api.patch(
      `/scans/${id}/status`,
      { status, role },
      { headers: { 'x-user-role': role || '' } }
    );
    invalidateDashboardStats();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('echoai_scans_updated'));
      window.dispatchEvent(new Event('echoai_visits_updated'));
    }
    return response.data;
  },

  confirmPrintOptions: async (scanId, printSections, userMeta = {}) => {
    const response = await api.post(`/scans/${scanId}/confirm-print-options`, {
      print_sections: printSections,
      confirmed_by: userMeta?.name || '',
      role: userMeta?.role || '',
    });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('echoai_scans_updated'));
    }
    return response.data;
  },

    deleteScan: async (id) => {
    const response = await api.delete(`/scans/${id}`);
    invalidateDashboardStats();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('echoai_scans_updated'));
    }
    return response.data;
  },

  getDashboardStats: async () => {
    if (dashboardStatsCache) return dashboardStatsCache;
    if (dashboardStatsRequest) return dashboardStatsRequest;

    try {
      dashboardStatsRequest = api.get('/dashboard/stats')
        .then((response) => {
          dashboardStatsCache = response.data;
          return dashboardStatsCache;
        })
        .finally(() => {
          dashboardStatsRequest = null;
        });

      return await dashboardStatsRequest;
    } catch (error) {
      console.warn('Backend unavailable, using demo dashboard stats');
      return {
        success: true,
        data: {
          total_patients: 0,
          total_scans: 0,
          adult_echo: 0,
          fetal_echo: 0,
          pediatric_echo: 0,
        },
      };
    }
  },
};
