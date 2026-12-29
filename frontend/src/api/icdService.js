import api from './axios';

export const icdService = {
  getDatasets: async () => {
    const response = await api.get('/icd10/datasets');
    return response.data;
  },

  searchCodes: async (query, { fiscalYear, billableOnly = false, limit = 15, signal } = {}) => {
    const params = { q: query, limit };
    if (fiscalYear) params.fiscal_year = fiscalYear;
    if (billableOnly) params.billable_only = true;
    const response = await api.get('/icd10/search', { params, signal });
    return response.data;
  },

  getCodeDetail: async (code, fiscalYear) => {
    const params = fiscalYear ? { fiscal_year: fiscalYear } : {};
    const response = await api.get(`/icd10/codes/${encodeURIComponent(code)}`, { params });
    return response.data;
  },

  getScanIcdCodes: async (scanId) => {
    const response = await api.get(`/scans/${scanId}/icd-codes`);
    return response.data;
  },

  saveScanIcdCodes: async (scanId, entries) => {
    const response = await api.put(`/scans/${scanId}/icd-codes`, { entries });
    return response.data;
  },

  getIcd11Datasets: async () => {
    const response = await api.get('/icd11/datasets');
    return response.data;
  },

  searchIcd11Codes: async (query, { releaseId, categoriesOnly = true, leafOnly = false, limit = 15, signal } = {}) => {
    const params = { q: query, categories_only: categoriesOnly, limit };
    if (releaseId) params.release_id = releaseId;
    if (leafOnly) params.leaf_only = true;
    const response = await api.get('/icd11/search', { params, signal });
    return response.data;
  },

  getIcd11CodeDetail: async (code, releaseId) => {
    const params = releaseId ? { release_id: releaseId } : {};
    const response = await api.get(`/icd11/codes/${encodeURIComponent(code)}`, { params });
    return response.data;
  },
};
