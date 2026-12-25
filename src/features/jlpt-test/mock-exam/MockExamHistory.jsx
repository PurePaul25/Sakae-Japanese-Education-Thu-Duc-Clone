import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Loader2, RotateCcw, Play } from 'lucide-react';
import SEO from '../../../hooks/useSEO';
import {
    getMockExamAttempts,
    resumeMockExamAttempt,
    restartMockExamAttempt,
} from '../../../services/jlptMockExamService';
import MockExamStatusBadge from './MockExamStatusBadge';

const getErrorMessage = (error) =>
    error?.response?.data?.message || 'Không thể xử lý lịch sử lượt thi. Vui lòng thử lại.';

const MockExamHistory = () => {
    const { examId } = useParams();
    const navigate = useNavigate();
    const [history, setHistory] = useState(null);
    const [loading, setLoading] = useState(true);
    const [actionId, setActionId] = useState(null);
    const [error, setError] = useState('');

    const loadHistory = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            setHistory(await getMockExamAttempts(examId));
        } catch (loadError) {
            setError(getErrorMessage(loadError));
        } finally {
            setLoading(false);
        }
    }, [examId]);

    useEffect(() => {
        loadHistory();
    }, [loadHistory]);

    const resumeAttempt = async (attempt) => {
        setActionId(attempt.id);
        setError('');
        try {
            const resumed = await resumeMockExamAttempt(examId, attempt.id);
            navigate(`/thi-thu-JLPT/mock-test/${examId}/attempts/${attempt.id}/prepare`, {
                state: { attempt: resumed },
            });
        } catch (actionError) {
            setError(getErrorMessage(actionError));
        } finally {
            setActionId(null);
        }
    };

    const restartAttempt = async (attempt) => {
        const confirmed = window.confirm(
            'Làm lại sẽ xóa tất cả câu trả lời đã lưu của Attempt này. Quota không thay đổi. Bạn có chắc chắn?',
        );
        if (!confirmed) return;

        setActionId(attempt.id);
        setError('');
        try {
            const restarted = await restartMockExamAttempt(examId, attempt.id);
            navigate(`/thi-thu-JLPT/mock-test/${examId}/attempts/${attempt.id}/prepare`, {
                state: { attempt: restarted },
            });
        } catch (actionError) {
            setError(getErrorMessage(actionError));
        } finally {
            setActionId(null);
        }
    };

    return (
        <div className="pt-24 pb-14 bg-slate-50 min-h-screen">
            <SEO page="jlptTest" />
            <div className="max-w-5xl mx-auto px-4">
                <button
                    onClick={() => navigate(`/thi-thu-JLPT/mock-test/${examId}`)}
                    className="flex items-center gap-2 text-slate-500 hover:text-red-600 font-bold mb-6"
                >
                    <ArrowLeft size={20} />
                    <span>Quay lại chi tiết đề</span>
                </button>

                <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
                    <div>
                        <h1 className="text-3xl font-black text-slate-900">Lịch sử lượt thi</h1>
                        <p className="mt-2 text-slate-500">Chỉ hiển thị các Attempt thuộc tài khoản của bạn.</p>
                    </div>
                    {history?.quota && (
                        <div className="bg-white border border-slate-100 rounded-2xl px-5 py-3">
                            <p className="text-xs text-slate-400 font-black uppercase tracking-widest">Quota</p>
                            <p className="text-xl font-black text-slate-900">
                                {history.quota.used}/{history.quota.limit}
                                <span className="text-sm text-slate-400 ml-2">còn {history.quota.remaining}</span>
                            </p>
                        </div>
                    )}
                </div>

                {loading && (
                    <div className="flex flex-col items-center py-24 gap-4">
                        <Loader2 className="animate-spin text-red-600" size={36} />
                        <p className="text-slate-500 font-bold">Đang tải lịch sử...</p>
                    </div>
                )}

                {!loading && error && (
                    <div className="flex items-start gap-3 p-5 rounded-2xl bg-red-50 border border-red-100 text-red-700 font-bold mb-6">
                        <AlertCircle size={20} className="shrink-0" />
                        {error}
                    </div>
                )}

                {!loading && history?.items?.length === 0 && (
                    <div className="bg-white rounded-[2rem] border border-slate-100 p-16 text-center">
                        <h2 className="text-xl font-black text-slate-800">Chưa có lượt thi nào</h2>
                        <button
                            onClick={() => navigate(`/thi-thu-JLPT/mock-test/${examId}`)}
                            className="mt-5 px-6 py-3 rounded-xl bg-red-600 text-white font-black"
                        >
                            Tạo lượt thi đầu tiên
                        </button>
                    </div>
                )}

                {!loading &&
                    history?.items?.map((attempt) => {
                        const canContinue =
                            attempt.status === 'IN_PROGRESS' || attempt.status === 'PAUSED';
                        return (
                            <article
                                key={attempt.id}
                                className="bg-white border border-slate-100 rounded-2xl p-5 md:p-6 mb-4"
                            >
                                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                                    <div>
                                        <div className="flex items-center gap-3 mb-2">
                                            <span className="text-sm font-black text-slate-400">
                                                Lượt #{attempt.attemptNumber}
                                            </span>
                                            <MockExamStatusBadge status={attempt.status} />
                                        </div>
                                        <h2 className="text-lg font-black text-slate-900">
                                            {attempt.mode === 'FULL_EXAM'
                                                ? 'Thi đầy đủ'
                                                : attempt.mode === 'TWO_SECTIONS'
                                                  ? 'Hai Section'
                                                  : 'Một Section'}
                                        </h2>
                                        <p className="mt-1 text-sm text-slate-500">
                                            {attempt.questionCount} câu hỏi ·{' '}
                                            {(attempt.selectedSections || []).map((section) => section.title || section.type).join(' · ')}
                                        </p>
                                    </div>

                                    {canContinue && (
                                        <div className="flex flex-wrap gap-3">
                                            <button
                                                onClick={() => resumeAttempt(attempt)}
                                                disabled={actionId === attempt.id}
                                                className="px-4 py-2.5 rounded-xl bg-red-600 text-white font-black flex items-center gap-2 disabled:opacity-50"
                                            >
                                                {actionId === attempt.id ? (
                                                    <Loader2 size={18} className="animate-spin" />
                                                ) : (
                                                    <Play size={18} />
                                                )}
                                                Tiếp tục
                                            </button>
                                            <button
                                                onClick={() => restartAttempt(attempt)}
                                                disabled={actionId === attempt.id}
                                                className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 font-black flex items-center gap-2 disabled:opacity-50"
                                            >
                                                <RotateCcw size={18} />
                                                Làm lại
                                            </button>
                                        </div>
                                    )}
                                    {attempt.status === 'COMPLETED' && (
                                        <button
                                            type="button"
                                            onClick={() =>
                                                navigate(
                                                    `/thi-thu-JLPT/mock-test/${examId}/attempts/${attempt.id}/result`,
                                                )
                                            }
                                            className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-black text-white"
                                        >
                                            Xem kết quả
                                        </button>
                                    )}
                                </div>
                            </article>
                        );
                    })}
            </div>
        </div>
    );
};

export default MockExamHistory;
