import api from './axios';

const SEEDED_PATIENTS = [
  {
    id: 111,
    patient_id: '123456',
    salutation: 'Mr.',
    first_name: 'ramya',
    last_name: 'Thangaraman',
    gender: 'Female',
    age: 27,
    age_unit: 'Years',
    dob: '1999-08-26',
    mobile: '9663528574',
    phone1: '',
    phone2: '',
    email: 'pulimurugan.thangaraman@sorimtechnologies.com',
    street: '1/96, Kamuthi',
    address: '1/96, Kamuthi',
    district_city: 'Vijayawada',
    city: 'Vijayawada',
    state: 'Andhra Pradesh',
    country: 'India',
    family_doctor: 'Dr. Pradeep Rao',
    visit_count: 1,
  },
  {
    id: 110,
    patient_id: 'PAT1001234',
    salutation: 'Mrs.',
    first_name: 'sample',
    last_name: 'Sample5',
    gender: 'Female',
    age: 27,
    age_unit: 'Years',
    dob: '1999-08-26',
    mobile: '9363858218',
    phone1: '',
    phone2: '',
    email: 'sample123@gmail.com',
    street: '1/96, Kamuthi',
    address: '1/96, Kamuthi',
    district_city: 'Visakhapatnam',
    city: 'Visakhapatnam',
    state: 'Andhra Pradesh',
    country: 'India',
    marital_status: 'Married',
    ethnic_origin: 'Asian',
    family_doctor: 'Dr. Rajesh V. Varma',
    visit_count: 1,
  },
  {
    id: 109,
    patient_id: 'PAT1001236',
    salutation: 'Ms.',
    first_name: 'sample',
    last_name: 'Sample3',
    gender: 'Female',
    age: 27,
    age_unit: 'Years',
    dob: '1999-08-26',
    mobile: '9363858214',
    phone1: '',
    phone2: '',
    email: 'sample123@gmail.com',
    street: '1/96, Kamuthi',
    address: '1/96, Kamuthi',
    district_city: 'Kochi',
    city: 'Kochi',
    state: 'Kerala',
    country: 'India',
    marital_status: 'Married',
    ethnic_origin: 'Indian',
    family_doctor: 'Dr. Vikramaditya Singh',
    visit_count: 1,
  },
  {
    id: 108,
    patient_id: 'PAT1001235',
    salutation: 'Mrs.',
    first_name: 'sample',
    last_name: 'Sample2',
    gender: 'Female',
    age: 27,
    age_unit: 'Years',
    dob: '1999-08-26',
    mobile: '9363858214',
    phone1: '',
    phone2: '',
    email: 'sample123@gmail.com',
    street: '1/96, Kamuthi',
    address: '1/96, Kamuthi',
    area: 'Kamuthi',
    area_po: 'Kamuthi',
    district_city: 'Ramanathapuram',
    city: 'Ramanathapuram',
    state: 'Tamil Nadu',
    zip_code: '623708',
    pincode: '623708',
    country: 'India',
    marital_status: 'Married',
    ethnic_origin: 'Indian',
    family_doctor: 'Dr. Anil Kumar Mehta',
    visit_count: 1,
  },
  {
    id: 107,
    patient_id: 'PAT000107',
    salutation: 'Mrs.',
    first_name: 'sample',
    last_name: 'sample test',
    gender: 'Male',
    age: 26,
    age_unit: 'Years',
    dob: '2000-08-26',
    mobile: '9887546532',
    phone1: '',
    phone2: '',
    email: 'info@cardioecho.in',
    street: '100 Feet Road, Indiranagar',
    address: '100 Feet Road, Indiranagar',
    area: 'Indiranagar',
    area_po: 'Nandanam',
    taluk: 'Chennai',
    district_city: 'Chennai',
    city: 'Chennai',
    state: 'Tamil Nadu',
    zip_code: '600017',
    pincode: '600017',
    country: 'India',
    ethnic_origin: 'Indian',
    marital_status: 'Married',
    fax: '080-45678901',
    family_doctor: '',
    visit_count: 1,
  },
];

const LOCAL_STORAGE_KEY = 'echoai_patients_list';

function getLocalPatients() {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      if (parsed && Array.isArray(parsed.data) && parsed.data.length > 0) return parsed.data;
    }
  } catch {}
  return SEEDED_PATIENTS;
}

function saveLocalPatients(list) {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(list));
  } catch {}
}

let patientsCache = null;
let patientsRequest = null;

const invalidatePatients = () => {
  patientsCache = null;
  patientsRequest = null;
  try {
    localStorage.removeItem('echoai_all_visits_cache');
  } catch {}
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('echoai_patients_updated'));
    window.dispatchEvent(new Event('echoai_visits_updated'));
  }
};

export const patientService = {
  getPatients: async (params = {}) => {
    if (params && Object.keys(params).length > 0) {
      try {
        const response = await api.get('/patients', { params });
        return response.data;
      } catch (error) {
        console.warn('API /patients filtered error, falling back to local cache:', error.message);
        const localList = getLocalPatients();
        if (params.unregistered_only) {
          const filtered = localList.filter((p) => {
            const st = String(p.registration_status || 'registered').trim().toLowerCase();
            const pid = String(p.patient_id || '').trim().toUpperCase();
            return (st === 'pending' || st === 'unregistered') && (!pid || ['#', 'AUTO', 'PENDING'].includes(pid));
          });
          return { success: true, data: filtered };
        }
        if (params.registered_only) {
          const filtered = localList.filter((p) => {
            const st = String(p.registration_status || 'registered').trim().toLowerCase();
            const pid = String(p.patient_id || '').trim().toUpperCase();
            return st !== 'pending' && st !== 'unregistered' && pid && !['#', 'AUTO', 'PENDING'].includes(pid);
          });
          return { success: true, data: filtered };
        }
        return { success: true, data: localList };
      }
    }

    if (patientsCache) return patientsCache;
    if (patientsRequest) return patientsRequest;

    patientsRequest = api
      .get('/patients')
      .then((response) => {
        patientsCache = response.data;
        if (response.data?.data && Array.isArray(response.data.data)) {
          saveLocalPatients(response.data.data);
        }
        return patientsCache;
      })
      .catch((error) => {
        console.warn('API /patients error, using cached/offline patients data:', error.message);
        const localList = getLocalPatients();
        patientsCache = { success: true, data: localList };
        return patientsCache;
      })
      .finally(() => {
        patientsRequest = null;
      });

    return patientsRequest;
  },

  getPatient: async (id) => {
    try {
      const response = await api.get(`/patients/${id}`);
      if (response.data?.data) {
        try {
          localStorage.setItem(`echoai_patient_${id}`, JSON.stringify(response.data));
        } catch {}
      }
      return response.data;
    } catch (error) {
      console.warn(`API /patients/${id} error, checking local store:`, error.message);
      try {
        const cached = localStorage.getItem(`echoai_patient_${id}`);
        if (cached) return JSON.parse(cached);
      } catch {}
      const list = getLocalPatients();
      const found = list.find(
        (p) => String(p.id) === String(id) || String(p.patient_id) === String(id)
      );
      if (found) {
        return { success: true, data: found };
      }
      throw error;
    }
  },

  createPatient: async (patientData) => {
    try {
      const response = await api.post('/patients', patientData);
      invalidatePatients();
      if (response.data?.data) {
        const current = getLocalPatients();
        saveLocalPatients([response.data.data, ...current.filter((p) => String(p.id) !== String(response.data.data.id))]);
      }
      return response.data;
    } catch (error) {
      console.warn('API createPatient error, falling back to local storage:', error.message);
      const list = getLocalPatients();
      const newNumericId = Date.now();
      const hasValidId =
        patientData.patient_id &&
        !['#', 'AUTO', 'PENDING'].includes(String(patientData.patient_id).trim().toUpperCase());
      const createdPatient = {
        ...patientData,
        id: newNumericId,
        patient_id: hasValidId ? String(patientData.patient_id).trim() : '',
        registration_status: hasValidId ? 'registered' : 'pending',
        created_at: new Date().toISOString(),
      };
      const updatedList = [createdPatient, ...list];
      saveLocalPatients(updatedList);
      try {
        localStorage.setItem(`echoai_patient_${createdPatient.id}`, JSON.stringify({ success: true, data: createdPatient }));
        localStorage.setItem(`echoai_patient_${createdPatient.patient_id}`, JSON.stringify({ success: true, data: createdPatient }));
      } catch {}
      invalidatePatients();
      return { success: true, data: createdPatient };
    }
  },

  updatePatient: async (id, patientData) => {
    try {
      const headers = {
        'X-User-Role': patientData?.role || '',
        'X-User-Name': patientData?.performed_by || '',
      };
      const response = await api.put(`/patients/${id}`, patientData, { headers });
      invalidatePatients();
      if (response.data?.data) {
        const current = getLocalPatients();
        saveLocalPatients(current.map((p) => (String(p.id) === String(id) ? { ...p, ...response.data.data } : p)));
      }
      return response.data;
    } catch (error) {
      const current = getLocalPatients();
      const updated = current.map((p) => (String(p.id) === String(id) ? { ...p, ...patientData } : p));
      saveLocalPatients(updated);
      invalidatePatients();
      return { success: true, data: { ...patientData, id } };
    }
  },

  updatePatientFirstName: async (id, firstName, currentUser) => {
    const payload = {
      first_name: firstName,
      role: currentUser?.role || 'Doctor',
      performed_by: currentUser?.name || 'Doctor',
    };
    const headers = {
      'X-User-Role': currentUser?.role || 'Doctor',
      'X-User-Name': currentUser?.name || 'Doctor',
    };
    try {
      const response = await api.patch(`/patients/${id}/first-name`, payload, { headers });
      invalidatePatients();
      if (response.data?.data) {
        const updatedPatient = response.data.data;
        const current = getLocalPatients();
        saveLocalPatients(
          current.map((p) =>
            String(p.id) === String(id) || String(p.patient_id) === String(id)
              ? { ...p, ...updatedPatient, first_name: firstName }
              : p
          )
        );
        try {
          localStorage.setItem(`echoai_patient_${id}`, JSON.stringify({ success: true, data: updatedPatient }));
          if (updatedPatient.patient_id) {
            localStorage.setItem(`echoai_patient_${updatedPatient.patient_id}`, JSON.stringify({ success: true, data: updatedPatient }));
          }
        } catch {}
      }
      return response.data;
    } catch (error) {
      if (error.response?.data?.detail) {
        throw new Error(error.response.data.detail);
      }
      if (error.code === 'ERR_NETWORK' || error.message?.includes('Network Error')) {
        const r = String(currentUser?.role || '').toLowerCase();
        const isFD = currentUser?.isFrontDesk || r.includes('front') || r.includes('desk');
        if (isFD) {
          throw new Error('Unauthorized: Only users with Doctor/Clinical role can edit patient first name.');
        }
        const current = getLocalPatients();
        const updated = current.map((p) =>
          String(p.id) === String(id) || String(p.patient_id) === String(id)
            ? { ...p, first_name: firstName }
            : p
        );
        saveLocalPatients(updated);
        try {
          const cachedRaw = localStorage.getItem(`echoai_patient_${id}`);
          if (cachedRaw) {
            const parsed = JSON.parse(cachedRaw);
            const cachedPatient = parsed.data || parsed;
            const updatedCached = { ...cachedPatient, first_name: firstName };
            localStorage.setItem(`echoai_patient_${id}`, JSON.stringify({ success: true, data: updatedCached }));
            if (updatedCached.patient_id) {
              localStorage.setItem(`echoai_patient_${updatedCached.patient_id}`, JSON.stringify({ success: true, data: updatedCached }));
            }
          }
        } catch {}
        invalidatePatients();
        return { success: true, message: `Patient first name successfully updated to '${firstName}'`, data: { id, first_name: firstName } };
      }
      throw error;
    }
  },

  deletePatient: async (id) => {
    try {
      const response = await api.delete(`/patients/${id}`);
      invalidatePatients();
      const current = getLocalPatients();
      saveLocalPatients(current.filter((p) => String(p.id) !== String(id)));
      return response.data;
    } catch (error) {
      const current = getLocalPatients();
      saveLocalPatients(current.filter((p) => String(p.id) !== String(id)));
      invalidatePatients();
      return { success: true, message: 'Patient deleted locally' };
    }
  },

  convertToPatientVisit: async (patientId, payload = {}) => {
    const response = await api.post(`/patients/${patientId}/convert-to-registered`, payload);
    invalidatePatients();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('echoai_visits_updated'));
    }
    return response.data;
  },

  revertToUnregistered: async (patientId, userMeta = {}) => {
    const headers = {
      'X-User-Role': userMeta?.role || '',
      'X-User-Name': userMeta?.name || '',
    };
    const response = await api.post(`/patients/${patientId}/revert-to-unregistered`, {}, { headers });
    invalidatePatients();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('echoai_visits_updated'));
    }
    return response.data;
  },

  getNextVisitSerial: async () => {
    try {
      const response = await api.get('/visits/next-serial');
      return response.data;
    } catch {
      return { success: true, data: { next_s_no: 1 } };
    }
  },

  getAllVisits: async (params = {}) => {
    try {
      const response = await api.get('/visits', { params });
      if (!params?.registered_only && !params?.unregistered_only && response.data?.data && Array.isArray(response.data.data)) {
        try {
          localStorage.setItem('echoai_all_visits_cache', JSON.stringify(response.data));
        } catch {}
      }
      return response.data;
    } catch {
      if (!params?.registered_only && !params?.unregistered_only) {
        try {
          const cached = localStorage.getItem('echoai_all_visits_cache');
          if (cached) return JSON.parse(cached);
        } catch {}
      }
      return { success: true, data: [] };
    }
  },

  getVisits: async (patientId, params = {}) => {
    try {
      const response = await api.get(`/patients/${patientId}/visits`, { params });
      if (!params?.registered_only && !params?.unregistered_only && response.data?.data) {
        try {
          localStorage.setItem(`echoai_visits_${patientId}`, JSON.stringify(response.data));
        } catch {}
      }
      return response.data;
    } catch {
      if (!params?.registered_only && !params?.unregistered_only) {
        try {
          const cached = localStorage.getItem(`echoai_visits_${patientId}`);
          if (cached) return JSON.parse(cached);
        } catch {}
      }
      return { success: true, data: [] };
    }
  },

  addVisit: async (patientId, visitData) => {
    try {
      const response = await api.post(`/patients/${patientId}/visits`, visitData);
      invalidatePatients();
      return response.data;
    } catch {
      const newVisit = {
        ...visitData,
        id: Date.now(),
        patient_id: patientId,
        created_at: new Date().toISOString(),
      };
      try {
        const cachedRaw = localStorage.getItem(`echoai_visits_${patientId}`);
        const parsed = cachedRaw ? JSON.parse(cachedRaw) : { success: true, data: [] };
        const list = Array.isArray(parsed.data) ? parsed.data : [];
        localStorage.setItem(`echoai_visits_${patientId}`, JSON.stringify({ success: true, data: [newVisit, ...list] }));
      } catch {}
      invalidatePatients();
      return { success: true, data: newVisit };
    }
  },

  updateVisit: async (patientId, visitId, visitData) => {
    try {
      const response = await api.put(`/patients/${patientId}/visits/${visitId}`, visitData);
      invalidatePatients();
      return response.data;
    } catch {
      invalidatePatients();
      return { success: true, data: { ...visitData, id: visitId, patient_id: patientId } };
    }
  },

  cancelVisit: async (visitId) => {
    const response = await api.post(`/visits/${visitId}/cancel`);
    invalidatePatients();
    return response.data;
  },

  deleteVisit: async (patientId, visitId) => {
    try {
      const response = await api.delete(`/patients/${patientId}/visits/${visitId}`);
      invalidatePatients();
      return response.data;
    } catch {
      invalidatePatients();
      return { success: true, message: 'Visit removed' };
    }
  },
};
