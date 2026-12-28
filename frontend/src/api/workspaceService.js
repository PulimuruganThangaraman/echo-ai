import api from './axios'

export const workspaceService = {
  getSettings: async () => (await api.get('/settings')).data,
  getNextPatientId: async () => (await api.get('/settings/next-patient-id')).data,
  saveSettings: async (data) => (await api.put('/settings', data)).data,
  getZScoreReferences: async () => (await api.get('/settings/zscore-references')).data,
  saveZScoreReferences: async (data, user) => {
    const headers = {
      'X-User-Role': user?.role || 'Doctor',
      'X-User-Name': user?.name || 'Doctor',
    }
    return (await api.put('/settings/zscore-references', data, { headers })).data
  },

  getReports: async (params = {}) => (await api.get('/clinical-reports', { params })).data,
  getReport: async (id) => (await api.get(`/clinical-reports/${id}`)).data,
  createReport: async (data) => {
    const res = (await api.post('/clinical-reports', data)).data
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('echoai_reports_updated'))
      window.dispatchEvent(new Event('echoai_scans_updated'))
    }
    return res
  },
  updateReport: async (id, data) => {
    const res = (await api.put(`/clinical-reports/${id}`, data)).data
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('echoai_reports_updated'))
      window.dispatchEvent(new Event('echoai_scans_updated'))
    }
    return res
  },
  deleteReport: async (id) => {
    const res = (await api.delete(`/clinical-reports/${id}`)).data
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('echoai_reports_updated'))
      window.dispatchEvent(new Event('echoai_scans_updated'))
    }
    return res
  },

  getTemplates: async () => (await api.get('/report-templates')).data,
  createTemplate: async (data) => (await api.post('/report-templates', data)).data,
  updateTemplate: async (id, data) => (await api.put(`/report-templates/${id}`, data)).data,
  deleteTemplate: async (id) => (await api.delete(`/report-templates/${id}`)).data,

  getDisclaimerTemplates: async () => (await api.get('/disclaimer-templates')).data,
  createDisclaimerTemplate: async (data) => (await api.post('/disclaimer-templates', data)).data,
  updateDisclaimerTemplate: async (id, data) => (await api.put(`/disclaimer-templates/${id}`, data)).data,
  deleteDisclaimerTemplate: async (id) => (await api.delete(`/disclaimer-templates/${id}`)).data,

  getImpressionTemplates: async () => (await api.get('/impression-templates')).data,
  createImpressionTemplate: async (data) => (await api.post('/impression-templates', data)).data,
  updateImpressionTemplate: async (id, data) => (await api.put(`/impression-templates/${id}`, data)).data,
  deleteImpressionTemplate: async (id) => (await api.delete(`/impression-templates/${id}`)).data,

  list: async (resource) => (await api.get(`/resources/${resource}`)).data,
  create: async (resource, data) => (await api.post(`/resources/${resource}`, data)).data,
  update: async (resource, id, data) => (await api.put(`/resources/${resource}/${id}`, data)).data,
  remove: async (resource, id) => (await api.delete(`/resources/${resource}/${id}`)).data,
  uploadMedia: async (formData, user, onUploadProgress) => {
    const headers = {}
    if (user?.role) headers['X-User-Role'] = user.role
    return (await api.post('/media-upload', formData, {
      headers,
      onUploadProgress,
      timeout: 0,
      maxBodyLength: Infinity,
      maxContentLength: Infinity,
    })).data
  },
  uploadReportImage: async (formData, user, onUploadProgress) => {
    const headers = {}
    if (user?.role) headers['X-User-Role'] = user.role
    return (await api.post('/report-images', formData, {
      headers,
      onUploadProgress,
      timeout: 0,
      maxBodyLength: Infinity,
      maxContentLength: Infinity,
    })).data
  },
  getReportImages: async (patientId, visitId, user) => {
    const headers = {}
    if (user?.role) headers['X-User-Role'] = user.role
    return (await api.get('/report-images', {
      params: { patient_id: patientId, visit_id: visitId || '' },
      headers,
    })).data
  },
  deleteReportImage: async (imageId, user) => {
    const headers = {}
    if (user?.role) headers['X-User-Role'] = user.role
    return (await api.delete(`/report-images/${imageId}`, { headers })).data
  },

  getNotifications: async (user, params = {}) => {
    const headers = {}
    if (user?.role) headers['X-User-Role'] = user.role
    return (await api.get('/notifications', { params, headers })).data
  },
  markNotificationRead: async (id, user) => {
    const headers = {}
    if (user?.role) headers['X-User-Role'] = user.role
    return (await api.patch(`/notifications/${id}/read`, {}, { headers })).data
  },
  markAllNotificationsRead: async (user) => {
    const headers = {}
    if (user?.role) headers['X-User-Role'] = user.role
    return (await api.post('/notifications/mark-all-read', {}, { headers })).data
  },
  deleteNotification: async (id, user) => {
    const headers = {}
    if (user?.role) headers['X-User-Role'] = user.role
    return (await api.delete(`/notifications/${id}`, { headers })).data
  },
}
