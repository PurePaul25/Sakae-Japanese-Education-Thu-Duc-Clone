import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Loader2, Play, RotateCcw, Send } from 'lucide-react';
import SEO from '../../../hooks/useSEO';
import {
    getMockExamAttemptDetail,
    getMockExamAttemptResult,
    getMockExamAttemptSessionState,
    resumeMockExamAttempt,
    restartMockExamAttempt,
    submitMockExamAttempt,
} from '../../../services/jlptMockExamService';
import MockExamStatusBadge from './MockExamStatusBadge';
import useMockExamAutosave from './useMockExamAutosave';
import { useUser } from '../../../contexts/UserContext';

const getErrorMessage = (error) =>
    error?.response?.data?.message || 'Không thể khôi phục lượt thi. Vui lòng thử lại.';

const formatDuration = (seconds) => {
    if (!Number.isFinite(seconds)) return null;
    const minutes = Math.round(seconds / 60);
    return `${minutes} phút`;
};

const MockExamPrepare = () => {
    const { examId, attemptId } = useParams();
    const location = useLocation();
    const navigate = useNavigate();
    const { user } = useUser();
    const [attempt, setAttempt] = useState(location.state?.attempt ?? null);
    const [loading, setLoading] = useState(!location.state?.attempt);
    const [acting, setActing] = useState(false);
    const [error, setError] = useState('');
    const submitInFlightRef = useRef(false);
    const {
        waitForAttemptAutosaveSettled,
        crossTabWarning,
        beginAttemptSubmission,
        notifyAttemptCompleted,
    } = useMockExamAutosave({
        examId,
        attemptId,
        userId: user?.id,
    });

    const loadAttempt = useCallback(async ({ preserveError = false } = {}) => {
        setLoading(true);
        if (!preserveError) setError('');
        try {
            const loaded = await getMockExamAttemptDetail(examId, attemptId);
            setAttempt(loaded);
            return loaded;
        } catch (loadError) {
            if (!preserveError) setError(getErrorMessage(loadError));
            return null;
        } finally {
            setLoading(false);
        }
    }, [attemptId, examId]);

    useEffect(() => {
        if (!location.state?.attempt) loadAttempt();
    }, [loadAttempt, location.state]);

    const resumeAttempt = async () => {
        setActing(true);
        setError('');
        try {
            setAttempt(await resumeMockExamAttempt(examId, attemptId));
            navigate(`/thi-thu-JLPT/mock-test/${examId}/attempts/${attemptId}/take`);
        } catch (actionError) {
            setError(getErrorMessage(actionError));
        } finally {
            setActing(false);
        }
    };

    const restartAttempt = async () => {
        const confirmed = window.confirm(
            'Làm lại sẽ xóa tất cả câu trả lời đã lưu của Attempt này. Quota không thay đổi. Bạn có chắc chắn?',
        );
        if (!confirmed) return;

        setActing(true);
        setError('');
        try {
            setAttempt(await restartMockExamAttempt(examId, attemptId));
        } catch (actionError) {
            setError(getErrorMessage(actionError));
        } finally {
            setActing(false);
        }
    };

    const submitAttempt = async () => {
        if (submitInFlightRef.current) return;
        if (attempt?.status === 'COMPLETED') {
            navigate(`/thi-thu-JLPT/mock-test/${examId}/attempts/${attemptId}/result`);
            return;
        }

        submitInFlightRef.current = true;
        setActing(true);
        setError('');
        let releaseAttemptSubmission;
        try {
            if (!navigator.onLine) {
                setError('Bạn đang offline. Hãy kết nối để nộp và xác nhận kết quả từ máy chủ.');
                return;
            }

            const states = await Promise.all(
                (attempt?.sessions || []).map(async (session) => {
                    const state = await getMockExamAttemptSessionState(examId, attemptId, session.id);
                    return { session, state };
                }),
            );
            const pending = states.filter(({ session, state }) =>
                session.status === 'PENDING' || state.status === 'PENDING',
            );
            const active = states.filter(({ state }) =>
                state.status === 'IN_PROGRESS' || state.status === 'PAUSED',
            );
            const completed = states.filter(({ state }) => state.status === 'COMPLETED');
            const expired = states.filter(({ state }) => state.status === 'EXPIRED');
            const unanswered = states.reduce(
                (total, { session, state }) =>
                    total +
                    Math.max(
                        0,
                        (session.questionCount || 0) - (state.answeredCount || 0),
                    ),
                0,
            );

            if (pending.length) {
                setError(
                    `Còn ${pending.length} Session chưa bắt đầu. Hãy hoàn tất hoặc chuyển trạng thái Session trước khi nộp toàn bộ Attempt.`,
                );
                return;
            }

            const warningParts = [
                active.length ? `${active.length} Session đang làm` : null,
                completed.length ? `${completed.length} Session đã hoàn thành` : null,
                expired.length ? `${expired.length} Session đã hết hạn` : null,
                unanswered ? `${unanswered} câu chưa trả lời` : null,
            ].filter(Boolean);
            const confirmed = window.confirm(
                `Xác nhận nộp toàn bộ Attempt?\n${warningParts.join('\n')}`,
            );
            if (!confirmed) return;

            releaseAttemptSubmission = beginAttemptSubmission();
            if (!releaseAttemptSubmission) {
                setError(
                    'Không thể bắt đầu nộp vì một tab khác đang xử lý Attempt hoặc không thể xác minh trạng thái giữa các tab.',
                );
                return;
            }

            const autosaveSettled = await waitForAttemptAutosaveSettled({
                sessions: attempt?.sessions || [],
                timeoutMs: 15000,
            });
            if (!autosaveSettled) {
                const latestAttempt = await loadAttempt({ preserveError: true });
                if (latestAttempt?.status === 'COMPLETED') {
                    try {
                        const result = await getMockExamAttemptResult(examId, attemptId);
                        notifyAttemptCompleted();
                        navigate(`/thi-thu-JLPT/mock-test/${examId}/attempts/${attemptId}/result`, {
                            state: { result },
                        });
                        return;
                    } catch {
                        // Fall through to show error if Result cannot be loaded.
                    }
                }
                setError(
                    'Còn đáp án chưa được xác nhận hoặc không thể đối soát trên toàn bộ Attempt. Hãy thử đồng bộ lại trước khi nộp.',
                );
                return;
            }

            const result = await submitMockExamAttempt(examId, attemptId);
            notifyAttemptCompleted();
            setAttempt((current) => current ? { ...current, status: 'COMPLETED' } : current);
            navigate(`/thi-thu-JLPT/mock-test/${examId}/attempts/${attemptId}/result`, {
                state: { result },
            });
        } catch (submitError) {
            const status = submitError?.response?.status;
            if (!submitError?.response) {
                try {
                    const result = await getMockExamAttemptResult(examId, attemptId);
                    notifyAttemptCompleted();
                    navigate(`/thi-thu-JLPT/mock-test/${examId}/attempts/${attemptId}/result`, {
                        state: { result },
                    });
                    return;
                } catch {
                    setError('Không xác nhận được kết quả nộp Attempt. Hãy kiểm tra lại hoặc thử đồng bộ.');
                    return;
                }
            }
            if (status === 409) {
                try {
                    const result = await getMockExamAttemptResult(examId, attemptId);
                    notifyAttemptCompleted();
                    navigate(`/thi-thu-JLPT/mock-test/${examId}/attempts/${attemptId}/result`, {
                        state: { result },
                    });
                    return;
                } catch {
                    setError(getErrorMessage(submitError));
                    await loadAttempt({ preserveError: true });
                }
            } else {
                setError(getErrorMessage(submitError));
            }
        } finally {
            releaseAttemptSubmission?.();
            submitInFlightRef.current = false;
            setActing(false);
        }
    };

    const canContinue = attempt?.status === 'IN_PROGRESS' || attempt?.status === 'PAUSED';

    return (
        <div className="pt-24 pb-14 bg-slate-50 min-h-screen">
            <SEO page="jlptTest" />
            <div className="max-w-4xl mx-auto px-4">
                <button
                    onClick={() => navigate(`/thi-thu-JLPT/mock-test/${examId}/attempts`)}
                    className="flex items-center gap-2 text-slate-500 hover:text-red-600 font-bold mb-6"
                >
                    <ArrowLeft size={20} />
                    <span>Quay lại lịch sử lượt thi</span>
                </button>

                {loading && (
                    <div className="flex flex-col items-center py-24 gap-4">
                        <Loader2 className="animate-spin text-red-600" size={36} />
                        <p className="text-slate-500 font-bold">Đang khôi phục lượt thi...</p>
                    </div>
                )}

                {!loading && !attempt && (
                    <div className="bg-white border border-slate-100 rounded-[2rem] p-12 text-center">
                        <AlertCircle size={40} className="mx-auto mb-4 text-red-500" />
                        <p className="font-bold text-slate-700">{error || 'Không tìm thấy lượt thi.'}</p>
                        <button
                            onClick={loadAttempt}
                            className="mt-5 px-6 py-3 rounded-xl bg-slate-900 text-white font-black"
                        >
                            Thử lại
                        </button>
                    </div>
                )}

                {!loading && attempt && (
                    <div className="bg-white border border-slate-100 rounded-[2rem] p-6 md:p-8">
                        <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
                            <div>
                                <p className="text-xs font-black uppercase tracking-widest text-slate-400">
                                    Lượt thi #{attempt.attemptNumber}
                                </p>
                                <h1 className="mt-2 text-3xl font-black text-slate-900">Chuẩn bị làm bài</h1>
                            </div>
                            <MockExamStatusBadge status={attempt.status} />
                        </div>

                        {error && (
                            <div className="mb-5 flex items-start gap-3 p-4 rounded-xl bg-red-50 border border-red-100 text-red-700 text-sm font-bold">
                                <AlertCircle size={18} className="shrink-0 mt-0.5" />
                                {error}
                            </div>
                        )}

                        {crossTabWarning && (
                            <div
                                className="mb-5 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm font-bold text-amber-800"
                                role="alert"
                            >
                                <AlertCircle size={18} className="mt-0.5 shrink-0" />
                                {crossTabWarning}
                            </div>
                        )}

                        <div className="grid md:grid-cols-2 gap-4 mb-6">
                            <div className="rounded-2xl bg-slate-50 p-5">
                                <p className="text-xs font-black uppercase tracking-widest text-slate-400">Chế độ</p>
                                <p className="mt-2 font-black text-slate-900">
                                    {attempt.mode === 'FULL_EXAM'
                                        ? 'Thi đầy đủ'
                                        : attempt.mode === 'TWO_SECTIONS'
                                          ? 'Hai Section'
                                          : 'Một Section'}
                                </p>
                            </div>
                            <div className="rounded-2xl bg-slate-50 p-5">
                                <p className="text-xs font-black uppercase tracking-widest text-slate-400">Câu hỏi</p>
                                <p className="mt-2 font-black text-slate-900">{attempt.questionCount}</p>
                            </div>
                        </div>

                        <div className="mb-6">
                            <h2 className="text-lg font-black text-slate-900 mb-3">Section đã chọn</h2>
                            <div className="space-y-3">
                                {(attempt.selectedSections || []).map((section) => (
                                    <div
                                        key={section.id}
                                        className="flex flex-col md:flex-row md:items-center justify-between gap-3 border border-slate-100 rounded-xl p-4"
                                    >
                                        <div>
                                            <p className="text-xs font-black text-slate-400 uppercase">{section.type}</p>
                                            <p className="mt-1 font-black text-slate-900">
                                                {section.title || `Section ${section.order + 1}`}
                                            </p>
                                        </div>
                                        <div className="text-sm text-slate-500 font-bold">
                                            {section.questionCount} câu ·{' '}
                                            {formatDuration(section.standaloneDurationSeconds) || 'Theo cấu hình đề'}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>

                        <div className="mb-6">
                            <h2 className="text-lg font-black text-slate-900 mb-3">Phiên thi</h2>
                            <div className="space-y-3">
                                {(attempt.sessions || []).map((session) => (
                                    <div
                                        key={session.id}
                                        className="flex flex-col md:flex-row md:items-center justify-between gap-3 rounded-xl bg-slate-50 p-4"
                                    >
                                        <div>
                                            <p className="font-black text-slate-900">{session.title}</p>
                                            <p className="mt-1 text-sm text-slate-500">
                                                {session.questionCount} câu · {formatDuration(session.durationSeconds)}
                                            </p>
                                        </div>
                                        <MockExamStatusBadge status={session.status} />
                                    </div>
                                ))}
                            </div>
                        </div>

                        {canContinue ? (
                            <div className="flex flex-wrap gap-3">
                                <button
                                    onClick={resumeAttempt}
                                    disabled={acting}
                                    className="px-6 py-3 rounded-xl bg-red-600 text-white font-black flex items-center gap-2 disabled:opacity-50"
                                >
                                    {acting ? <Loader2 size={18} className="animate-spin" /> : <Play size={18} />}
                                    Vào các phiên thi
                                </button>
                                <button
                                    onClick={submitAttempt}
                                    disabled={acting}
                                    className="px-6 py-3 rounded-xl bg-slate-900 text-white font-black flex items-center gap-2 disabled:opacity-50"
                                >
                                    {acting ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
                                    Nộp toàn bộ bài
                                </button>
                                <button
                                    onClick={restartAttempt}
                                    disabled={acting}
                                    className="px-6 py-3 rounded-xl border border-slate-200 text-slate-700 font-black flex items-center gap-2 disabled:opacity-50"
                                >
                                    <RotateCcw size={18} />
                                    Làm lại
                                </button>
                            </div>
                        ) : (
                            <div className="flex flex-wrap items-center gap-3">
                                <p className="text-sm font-bold text-slate-500">
                                    Attempt này không còn cho phép tiếp tục hoặc làm lại.
                                </p>
                                {attempt.status === 'COMPLETED' && (
                                    <button
                                        type="button"
                                        onClick={() =>
                                            navigate(`/thi-thu-JLPT/mock-test/${examId}/attempts/${attemptId}/result`)
                                        }
                                        className="rounded-xl bg-slate-900 px-5 py-3 text-sm font-black text-white"
                                    >
                                        Xem kết quả
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

export default MockExamPrepare;
