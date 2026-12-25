import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Check, Clock3, Layers3, Loader2, Play } from 'lucide-react';
import SEO from '../../../hooks/useSEO';
import {
    createMockExamAttempt,
    getMockExamAttempts,
    getMockExamDetail,
} from '../../../services/jlptMockExamService';

const getErrorMessage = (error) => {
    if (error?.response?.status === 401) return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
    if (error?.response?.status === 409) {
        return error.response?.data?.message || 'Bạn đã hết lượt thi cho đề này.';
    }
    if (error?.response?.status === 503) {
        return error.response?.data?.message || 'Cấu hình đề thi hiện chưa khả dụng.';
    }
    return error?.response?.data?.message || 'Không thể xử lý yêu cầu. Vui lòng thử lại.';
};

const formatDuration = (seconds) => {
    if (!Number.isFinite(seconds)) return null;
    const minutes = Math.round(seconds / 60);
    return `${minutes} phút`;
};

const MockExamDetail = () => {
    const { examId } = useParams();
    const navigate = useNavigate();
    const [exam, setExam] = useState(null);
    const [attemptHistory, setAttemptHistory] = useState(null);
    const [selectedSectionIds, setSelectedSectionIds] = useState([]);
    const [loading, setLoading] = useState(true);
    const [creating, setCreating] = useState(false);
    const [error, setError] = useState('');
    const [actionError, setActionError] = useState('');

    const loadData = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const [examData, historyData] = await Promise.all([
                getMockExamDetail(examId),
                getMockExamAttempts(examId),
            ]);
            setExam(examData);
            setAttemptHistory(historyData);
            setSelectedSectionIds([]);
        } catch (loadError) {
            setError(getErrorMessage(loadError));
        } finally {
            setLoading(false);
        }
    }, [examId]);

    useEffect(() => {
        loadData();
    }, [loadData]);

    const toggleSection = (sectionId) => {
        setActionError('');
        setSelectedSectionIds((current) => {
            if (current.includes(sectionId)) return current.filter((id) => id !== sectionId);
            if (current.length >= 3) return current;
            return [...current, sectionId];
        });
    };

    const createAttempt = async () => {
        if (selectedSectionIds.length < 1 || selectedSectionIds.length > 3) {
            setActionError('Vui lòng chọn từ 1 đến 3 Section.');
            return;
        }
        if (new Set(selectedSectionIds).size !== selectedSectionIds.length) {
            setActionError('Danh sách Section lựa chọn bị trùng.');
            return;
        }
        if (attemptHistory?.quota?.remaining <= 0) {
            setActionError('Bạn đã sử dụng hết 5 lượt thi cho đề này.');
            return;
        }

        setCreating(true);
        setActionError('');
        try {
            const data = await createMockExamAttempt(examId, selectedSectionIds);
            navigate(
                `/thi-thu-JLPT/mock-test/${examId}/attempts/${data.attempt.id}/prepare`,
                { state: { attempt: data.attempt, quota: data.quota }, replace: true },
            );
        } catch (createError) {
            setActionError(getErrorMessage(createError));
        } finally {
            setCreating(false);
        }
    };

    return (
        <div className="pt-24 pb-14 bg-slate-50 min-h-screen">
            <SEO page="jlptTest" />
            <div className="max-w-5xl mx-auto px-4">
                <button
                    onClick={() => navigate('/thi-thu-JLPT/mock-test')}
                    className="flex items-center gap-2 text-slate-500 hover:text-red-600 font-bold mb-6"
                >
                    <ArrowLeft size={20} />
                    <span>Quay lại danh sách đề</span>
                </button>

                {loading && (
                    <div className="flex flex-col items-center py-24 gap-4">
                        <Loader2 className="animate-spin text-red-600" size={36} />
                        <p className="text-slate-500 font-bold">Đang tải chi tiết đề...</p>
                    </div>
                )}

                {!loading && error && (
                    <div className="flex flex-col items-center py-20 gap-4 text-center">
                        <AlertCircle size={40} className="text-red-500" />
                        <p className="text-slate-700 font-bold">{error}</p>
                        {error.includes('đăng nhập') ? (
                            <button
                                onClick={() => navigate('/dang-nhap')}
                                className="px-6 py-3 bg-red-600 text-white rounded-xl font-black"
                            >
                                Đăng nhập
                            </button>
                        ) : (
                            <button
                                onClick={loadData}
                                className="px-6 py-3 bg-slate-900 text-white rounded-xl font-black"
                            >
                                Thử lại
                            </button>
                        )}
                    </div>
                )}

                {!loading && !error && exam && (
                    <>
                        <div className="bg-white border border-slate-100 rounded-[2rem] p-6 md:p-8 mb-6">
                            <div className="flex flex-wrap items-center gap-3 mb-4">
                                <span className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-black">
                                    {exam.level}
                                </span>
                                <span className="text-xs font-bold text-slate-400">Phiên bản {exam.versionNumber}</span>
                            </div>
                            <h1 className="text-3xl md:text-4xl font-black text-slate-900">{exam.title}</h1>
                            {exam.description && (
                                <p className="mt-4 text-slate-500 leading-relaxed">{exam.description}</p>
                            )}
                            <div className="flex flex-wrap gap-4 mt-6">
                                <div className="flex items-center gap-2 text-sm text-slate-600 font-bold">
                                    <Layers3 size={18} className="text-red-500" />
                                    {exam.sections?.length || 0} Section
                                </div>
                                <div className="flex items-center gap-2 text-sm text-slate-600 font-bold">
                                    <Clock3 size={18} className="text-orange-500" />
                                    {exam.questionCount} câu hỏi
                                </div>
                            </div>
                        </div>

                        {attemptHistory?.quota && (
                            <div className="flex items-center justify-between gap-4 bg-slate-900 text-white rounded-2xl p-5 mb-6">
                                <div>
                                    <p className="text-xs text-slate-300 font-bold uppercase tracking-widest">Lượt thi đã dùng</p>
                                    <p className="mt-1 text-2xl font-black">
                                        {attemptHistory.quota.used}/{attemptHistory.quota.limit}
                                    </p>
                                </div>
                                <button
                                    onClick={() =>
                                        navigate(`/thi-thu-JLPT/mock-test/${examId}/attempts`)
                                    }
                                    className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-sm font-black"
                                >
                                    Xem lịch sử
                                </button>
                            </div>
                        )}

                        <div className="bg-white border border-slate-100 rounded-[2rem] p-6 md:p-8">
                            <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 mb-6">
                                <div>
                                    <h2 className="text-2xl font-black text-slate-900">Chọn Section</h2>
                                    <p className="mt-2 text-sm text-slate-500">
                                        Chọn 1–3 Section. Hệ thống sẽ tạo Attempt theo cấu trúc của đề.
                                    </p>
                                </div>
                                <span className="text-sm font-black text-slate-500">
                                    Đã chọn {selectedSectionIds.length}/3
                                </span>
                            </div>

                            <div className="grid md:grid-cols-2 gap-4">
                                {(exam.sections || []).map((section) => {
                                    const selected = selectedSectionIds.includes(section.id);
                                    return (
                                        <button
                                            key={section.id}
                                            type="button"
                                            onClick={() => toggleSection(section.id)}
                                            className={`text-left p-5 rounded-2xl border-2 transition-all ${selected ? 'border-red-500 bg-red-50' : 'border-slate-100 bg-white hover:border-slate-300'}`}
                                        >
                                            <div className="flex items-start justify-between gap-3">
                                                <div>
                                                    <p className="text-xs font-black uppercase tracking-widest text-slate-400">
                                                        {section.type}
                                                    </p>
                                                    <h3 className="mt-2 font-black text-slate-900">
                                                        {section.title || `Section ${section.order + 1}`}
                                                    </h3>
                                                </div>
                                                <span
                                                    className={`w-7 h-7 rounded-full border flex items-center justify-center shrink-0 ${selected ? 'bg-red-600 border-red-600 text-white' : 'border-slate-300 text-transparent'}`}
                                                >
                                                    <Check size={16} />
                                                </span>
                                            </div>
                                            <div className="grid grid-cols-2 gap-3 mt-5">
                                                <div className="text-xs text-slate-500">
                                                    <span className="block font-bold text-slate-400">Câu hỏi</span>
                                                    <span className="text-sm font-black text-slate-800">{section.questionCount}</span>
                                                </div>
                                                <div className="text-xs text-slate-500">
                                                    <span className="block font-bold text-slate-400">Thời lượng section</span>
                                                    <span className="text-sm font-black text-slate-800">
                                                        {formatDuration(section.standaloneDurationSeconds) || 'Theo cấu hình đề'}
                                                    </span>
                                                </div>
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>

                            {actionError && (
                                <div className="mt-5 flex items-start gap-3 p-4 rounded-xl bg-red-50 border border-red-100 text-red-700 text-sm font-bold">
                                    <AlertCircle size={18} className="shrink-0 mt-0.5" />
                                    {actionError}
                                </div>
                            )}

                            <button
                                type="button"
                                onClick={createAttempt}
                                disabled={creating || selectedSectionIds.length === 0 || attemptHistory?.quota?.remaining <= 0}
                                className="mt-6 w-full md:w-auto px-8 py-4 rounded-xl bg-red-600 text-white font-black flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {creating ? <Loader2 className="animate-spin" size={20} /> : <Play size={20} />}
                                Tạo lượt thi
                            </button>
                        </div>
                    </>
                )}
            </div>
        </div>
    );
};

export default MockExamDetail;
