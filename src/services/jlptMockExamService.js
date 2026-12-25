import api from '../utils/api';

const mockExamBaseUrl = '/jlpt/mock-exams';

export const getMockExamList = async (params = {}) => {
    const response = await api.get(mockExamBaseUrl, { params });
    return response.data.data;
};

export const getMockExamDetail = async (examId) => {
    const response = await api.get(`${mockExamBaseUrl}/${examId}`);
    return response.data.data;
};

export const createMockExamAttempt = async (examId, selectedSectionIds) => {
    const response = await api.post(`${mockExamBaseUrl}/${examId}/attempts`, {
        selectedSectionIds,
    });
    return response.data.data;
};

export const getMockExamAttempts = async (examId) => {
    const response = await api.get(`${mockExamBaseUrl}/${examId}/attempts`);
    return response.data.data;
};

export const getMockExamAttemptDetail = async (examId, attemptId) => {
    const response = await api.get(`${mockExamBaseUrl}/${examId}/attempts/${attemptId}`);
    return response.data.data;
};

export const resumeMockExamAttempt = async (examId, attemptId) => {
    const response = await api.post(`${mockExamBaseUrl}/${examId}/attempts/${attemptId}/resume`);
    return response.data.data;
};

export const restartMockExamAttempt = async (examId, attemptId) => {
    const response = await api.post(`${mockExamBaseUrl}/${examId}/attempts/${attemptId}/restart`);
    return response.data.data;
};

export const getMockExamAttemptSessions = async (examId, attemptId) => {
    const response = await api.get(`${mockExamBaseUrl}/${examId}/attempts/${attemptId}/sessions`);
    return response.data.data;
};

export const getMockExamAttemptSession = async (examId, attemptId, sessionId) => {
    const response = await api.get(
        `${mockExamBaseUrl}/${examId}/attempts/${attemptId}/sessions/${sessionId}`,
    );
    return response.data.data;
};

export const getMockExamAttemptSessionState = async (examId, attemptId, sessionId) => {
    const response = await api.get(
        `${mockExamBaseUrl}/${examId}/attempts/${attemptId}/sessions/${sessionId}/state`,
    );
    return response.data.data;
};

export const startMockExamAttemptSession = async (examId, attemptId, sessionId) => {
    const response = await api.post(
        `${mockExamBaseUrl}/${examId}/attempts/${attemptId}/sessions/${sessionId}/start`,
    );
    return response.data.data;
};

export const autosaveMockExamAnswer = async (examId, attemptId, answer) => {
    const response = await api.put(
        `${mockExamBaseUrl}/${examId}/attempts/${attemptId}/answers`,
        answer,
        { timeout: 10000 },
    );
    return response.data.data;
};

export const submitMockExamAttemptSession = async (examId, attemptId, sessionId) => {
    const response = await api.post(
        `${mockExamBaseUrl}/${examId}/attempts/${attemptId}/sessions/${sessionId}/submit`,
        {},
        { timeout: 10000 },
    );
    return response.data.data;
};

export const submitMockExamAttempt = async (examId, attemptId) => {
    const response = await api.post(
        `${mockExamBaseUrl}/${examId}/attempts/${attemptId}/submit`,
        {},
        { timeout: 15000 },
    );
    return response.data.data;
};

export const getMockExamAttemptResult = async (examId, attemptId) => {
    const response = await api.get(`${mockExamBaseUrl}/${examId}/attempts/${attemptId}/result`);
    return response.data.data;
};
