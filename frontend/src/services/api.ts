    delete: (id: string) => apiRequest(`/api/peos/${id}`, { method: 'DELETE' })
  },
  psos: {
    list: (params: any = {}) => {
      const qs = new URLSearchParams(params).toString();
      return apiRequest(`/api/psos?${qs}`);
    },
    create: (body: any) => apiRequest('/api/psos', { method: 'POST', body: JSON.stringify(body) }),
    update: (id: string, body: any) => apiRequest(`/api/psos/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
    delete: (id: string) => apiRequest(`/api/psos/${id}`, { method: 'DELETE' })
  },
  courseAssignments: {
    list: (params: any = {}) => {
      const qs = new URLSearchParams(params).toString();
      return apiRequest(`/api/course-assignments?${qs}`);
    },
    listMyCourses: () => apiRequest('/api/course-assignments/my-courses'),
    create: (body: any) => apiRequest('/api/course-assignments', { method: 'POST', body: JSON.stringify(body) }),
    update: (id: string, body: any) => apiRequest(`/api/course-assignments/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
    delete: (id: string) => apiRequest(`/api/course-assignments/${id}`, { method: 'DELETE' })
  },
  courseCategories: {
    list: (regulationId?: string) => {
      const url = regulationId ? `/api/course-types?regulationId=${regulationId}` : '/api/course-types';
      return apiRequest(url);
    },
    create: (body: any) => apiRequest('/api/course-types', { method: 'POST', body: JSON.stringify(body) }),
    update: (id: string, body: any) => apiRequest(`/api/course-types/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
    delete: (id: string) => apiRequest(`/api/course-types/${id}`, { method: 'DELETE' })
  },
  curriculumBooks: {
    reviews: (params: any = {}) => {
      const qs = new URLSearchParams(params).toString();
      return apiRequest(`/api/curriculum-books/reviews?${qs}`);
    },
    updateReviewStatus: (body: any) => apiRequest('/api/curriculum-books/reviews/status', { method: 'PUT', body: JSON.stringify(body) }),
    // Removed unused PDF import endpoints
    exportPdf: async (body: any) => {
      const { accessToken } = useAuthStore.getState();
      const response = await fetch(buildApiUrl('/api/curriculum-books/export/pdf'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        let msg = `Export failed (${response.status})`;
        try { const d = await response.json(); msg = d.message || msg; } catch (_) {}
        throw new Error(msg);
      }
      const blob = await response.blob();
      const cd = response.headers.get('content-disposition') || '';
      const match = cd.match(/filename="?([^"]+)"?/);
      const filename = match?.[1] || 'curriculum_book.pdf';
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      window.URL.revokeObjectURL(url);
    },
    exportDocx: async (params: { regulationId: string; departmentId?: string }) => {
      const { accessToken } = useAuthStore.getState();
      const qs = new URLSearchParams(params as any).toString();
      const response = await fetch(buildApiUrl(`/api/curriculum-books/export/docx?${qs}`), {
        method: 'GET',
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      });
      if (!response.ok) {
        let msg = `Export failed (${response.status})`;
        try { const d = await response.json(); msg = d.message || msg; } catch (_) {}
        throw new Error(msg);
      }
      const blob = await response.blob();
      const cd = response.headers.get('content-disposition') || '';
      const match = cd.match(/filename="?([^"]+)"?/);
      const filename = match?.[1] || 'curriculum_book.docx';
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      window.URL.revokeObjectURL(url);
    },
    // Removed unused livePreview and creditSummary
  }
};
