import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
    AlertCircle,
    ArrowLeft,
    ChevronLeft,
    ChevronRight,
    Clock3,
    Grid3X3,
    Loader2,
    Play,
    RefreshCw,
    RotateCcw,
    Send,
    WifiOff,
    X,
} from 'lucide-react';
import SEO from '../../../hooks/useSEO';
import { useUser } from '../../../contexts/UserContext';
import useMockExamAutosave from './useMockExamAutosave';
import useMockExamCountdown from './useMockExamCountdown';
import {
    getMockExamAttemptSession,
    getMockExamAttemptSessions,
    getMockExamAttemptSessionState,
    resumeMockExamAttempt,
    startMockExamAttemptSession,
    submitMockExamAttemptSession,
} from '../../../services/jlptMockExamService';
import MockExamStatusBadge from './MockExamStatusBadge';
import MockExamQuestionCard from './MockExamQuestionCard';
import MockExamQuestionPalette from './MockExamQuestionPalette';
import MockExamReadingPassage from './MockExamReadingPassage';

// ─── Helpers ──────────────────────────────────────────────────────────────────

const getErrorMessage = (error) => {
    const status = error?.response?.status;
    const message = error?.response?.data?.message;
    if (Array.isArray(message)) return message.join(' ');
    if (!error?.response) {
        return navigator.onLine
            ? 'Không thể kết nối tới máy chủ. Countdown vẫn tiếp tục; hãy thử đồng bộ lại.'
            : 'Bạn đang offline. Countdown vẫn tiếp tục và trạng thái sẽ đồng bộ khi có mạng.';
    }
    if (status === 401) return 'Phiên đăng nhập không còn hợp lệ. Hãy đăng nhập lại để tiếp tục.';
    if (status === 403) return message || 'Bạn không có quyền truy cập phiên thi này.';
    if (status === 404) return 'Không tìm thấy Attempt hoặc Session. Hãy quay lại lịch sử lượt thi.';
    if (status === 409) return 'Trạng thái Attempt hoặc Session vừa thay đổi. Đang cần đồng bộ lại với máy chủ.';
    if (status >= 500) return message || 'Máy chủ đang gặp sự cố. Hãy thử đồng bộ lại sau.';
    return message || 'Không thể tải dữ liệu phiên thi. Vui lòng thử lại.';
};

const buildQuestionEntries = (session) => {
    const entries = [];
    (session?.sections || []).forEach((section) => {
        (section.groups || []).forEach((group) => {
            (group.questions || []).forEach((question) => {
                entries.push({ section, group, question });
            });
        });
        (section.questions || []).forEach((question) => {
            entries.push({ section, group: null, question });
        });
    });
    return entries;
};

const getSavedAnswerMap = (savedAnswers = []) =>
    savedAnswers.reduce((answers, savedAnswer) => {
        answers[savedAnswer.questionId] = {
            selectedOptionId: savedAnswer.selectedOptionId || null,
            selectedOptionIds: savedAnswer.selectedOptionIds || [],
            freeText: savedAnswer.freeText || '',
        };
        return answers;
    }, {});

const isAnswerComplete = (question, answer) => {
    if (question.questionType === 'SINGLE_CHOICE') return Boolean(answer?.selectedOptionId);
    if (question.questionType === 'MULTIPLE_SELECT') return Boolean(answer?.selectedOptionIds?.length);
    if (question.questionType === 'SHORT_ANSWER') return Boolean(answer?.freeText?.trim());
    return false;
};

const formatDuration = (seconds) => {
    if (!Number.isFinite(seconds)) return null;
    const minutes = Math.round(seconds / 60);
    return `${minutes} phút`;
};

const formatCountdown = (seconds) => {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remaining = seconds % 60;
    const pad = (value) => String(value).padStart(2, '0');
    return hours > 0 ? `${pad(hours)}:${pad(minutes)}:${pad(remaining)}` : `${pad(minutes)}:${pad(remaining)}`;
};

// ─── Submit Confirmation Modal ─────────────────────────────────────────────────
//
// Thay thế window.confirm(). Submit logic thực tế chỉ chạy khi user bấm Xác nhận.
// Modal không gọi API; chỉ thu thập xác nhận của user rồi trả về qua onConfirm().

const MockExamSubmitModal = ({
    open,
    answeredCount,
    totalCount,
    unsavedCount,
    uncertainCount,
    saveErrorCount,
    isSubmitting,
    submitError,
    isOnline,
    onConfirm,
    onCancel,
}) => {
    const modalRef = useRef(null);
    const unansweredCount = Math.max(0, totalCount - answeredCount);

    // ESC đóng modal nếu không đang submit
    useEffect(() => {
        if (!open) return undefined;
        const handleKeyDown = (e) => {
            if (e.key === 'Escape' && !isSubmitting) onCancel();
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [open, isSubmitting, onCancel]);

    // Focus vào modal khi mở
    useEffect(() => {
        if (open && modalRef.current) modalRef.current.focus();
    }, [open]);

    if (!open) return null;

    // Điều kiện chặn submit
    const blocked = !isOnline || saveErrorCount > 0 || uncertainCount > 0;
    const confirmDisabled = isSubmitting || blocked;

    const blockReason = !isOnline
        ? 'Bạn đang offline. Hãy kết nối lại trước khi nộp phiên.'
        : saveErrorCount > 0
          ? `${saveErrorCount} câu chưa được Backend xác nhận. Hãy đồng bộ lại trước khi nộp.`
          : uncertainCount > 0
            ? `${uncertainCount} câu chưa xác minh được trạng thái lưu. Hãy đồng bộ lại trước khi nộp.`
            : null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            {/* Backdrop */}
            <div
                className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm"
                onClick={!isSubmitting ? onCancel : undefined}
                aria-hidden="true"
            />

            {/* Modal box */}
            <div
                ref={modalRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="submit-modal-title"
                tabIndex={-1}
                className="relative z-10 w-full max-w-lg rounded-3xl bg-white p-6 text-center shadow-2xl outline-none sm:p-8"
                style={{ animation: 'mockSubmitModalIn 0.2s ease-out both' }}
            >
                {/* Close button */}
                {!isSubmitting && (
                    <button
                        type="button"
                        onClick={onCancel}
                        className="absolute right-4 top-4 rounded-full p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700"
                        aria-label="Hủy nộp bài"
                    >
                        <X size={18} />
                    </button>
                )}

                {/* Icon */}
                <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-3xl bg-amber-100 text-amber-600 sm:h-20 sm:w-20">
                    <Send size={30} className="sm:hidden" />
                    <Send size={36} className="hidden sm:block" />
                </div>

                {/* Title */}
                <h2 id="submit-modal-title" className="mb-3 text-2xl font-black text-gray-900 sm:text-3xl">
                    Xác nhận nộp phiên?
                </h2>

                {/* Stats */}
                <div className="mb-5 space-y-1.5">
                    <p className="text-sm text-gray-500 sm:text-base">
                        Đã trả lời:{' '}
                        <span className="font-black text-gray-900">{answeredCount}/{totalCount}</span> câu
                    </p>
                    {unansweredCount > 0 && (
                        <p className="text-sm text-gray-500 sm:text-base">
                            Chưa trả lời:{' '}
                            <span className="font-black text-red-600">{unansweredCount}</span> câu
                        </p>
                    )}
                    {unsavedCount > 0 && !blockReason && (
                        <p className="text-xs font-semibold text-amber-700">
                            {unsavedCount} câu đang chờ xác nhận lưu — sẽ được xử lý trước khi nộp.
                        </p>
                    )}
                </div>

                {/* Cảnh báo chặn */}
                {blockReason && (
                    <div className="mb-5 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-left text-sm font-semibold text-red-700">
                        <AlertCircle size={16} className="mt-0.5 shrink-0" />
                        <span>{blockReason}</span>
                    </div>
                )}

                {/* Lỗi submit (hiển thị sau khi thử nộp thất bại) */}
                {submitError && (
                    <div className="mb-5 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-left text-sm font-semibold text-red-700">
                        <AlertCircle size={16} className="mt-0.5 shrink-0" />
                        <span>{submitError}</span>
                    </div>
                )}

                {/* Lưu ý khi có câu chưa trả lời */}
                {unansweredCount > 0 && !blockReason && (
                    <p className="mb-5 text-sm leading-relaxed text-gray-500">
                        Phiên thi còn{' '}
                        <span className="font-black text-red-600">{unansweredCount} câu</span> chưa trả lời.
                        Sau khi nộp bạn sẽ không thể chỉnh sửa đáp án.
                    </p>
                )}

                {/* Actions */}
                <div className="flex flex-col gap-2.5">
                    <button
                        type="button"
                        onClick={onConfirm}
                        disabled={confirmDisabled}
                        className="flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 py-3 font-black text-white shadow-xs transition hover:bg-red-700 active:scale-95 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                        {isSubmitting ? (
                            <>
                                <Loader2 size={18} className="animate-spin" />
                                <span>Đang nộp phiên...</span>
                            </>
                        ) : (
                            <>
                                <Send size={16} />
                                <span>Nộp phiên thi</span>
                            </>
                        )}
                    </button>
                    <button
                        type="button"
                        onClick={onCancel}
                        disabled={isSubmitting}
                        className="w-full rounded-xl bg-gray-100 py-2.5 font-bold text-gray-600 transition hover:bg-gray-200 disabled:opacity-60 sm:py-3"
                    >
                        Tiếp tục làm bài
                    </button>
                </div>
            </div>

            <style>{`
                @keyframes mockSubmitModalIn {
                    from { opacity: 0; transform: scale(0.93) translateY(16px); }
                    to   { opacity: 1; transform: scale(1) translateY(0); }
                }
            `}</style>
        </div>
    );
};

// ─── Main Component ────────────────────────────────────────────────────────────

const MockExamTakingView = () => {
    const { examId, attemptId, sessionId } = useParams();
    const navigate = useNavigate();
    const { user } = useUser();

    // ── Data state ─────────────────────────────────────────────────────────────
    const [sessions, setSessions] = useState([]);
    const [attemptStatus, setAttemptStatus] = useState('');
    const [session, setSession] = useState(null);
    const [sessionState, setSessionState] = useState(null);
    const [answers, setAnswers] = useState({});
    const [flaggedQuestions, setFlaggedQuestions] = useState({});
    const [activeIndex, setActiveIndex] = useState(0);

    // ── Loading / error state ──────────────────────────────────────────────────
    const [loading, setLoading] = useState(true);
    const [acting, setActing] = useState(false);
    const [error, setError] = useState('');
    const [reloadKey, setReloadKey] = useState(0);
    const [stateSyncing, setStateSyncing] = useState(false);
    const [stateSyncBlocked, setStateSyncBlocked] = useState(false);
    const [isOnline, setIsOnline] = useState(() => navigator.onLine);

    // ── UI state ───────────────────────────────────────────────────────────────
    const [paletteOpen, setPaletteOpen] = useState(false);
    const [submitModalOpen, setSubmitModalOpen] = useState(false);
    const [submitModalError, setSubmitModalError] = useState('');

    // ── Refs ───────────────────────────────────────────────────────────────────
    const refreshInFlightRef = useRef(false);
    const recoveryPendingRef = useRef(false);
    const loadingRef = useRef(true);
    const zeroSyncStartedRef = useRef(false);
    const zeroFollowupAttemptedRef = useRef(false);
    const zeroFollowupTimeoutRef = useRef(null);
    const onlineRef = useRef(navigator.onLine);
    const answersRef = useRef({});
    const answersAttemptIdRef = useRef(attemptId);
    const questionTypesRef = useRef({});

    // ── Derived session state ──────────────────────────────────────────────────
    const sessionStatus = sessionState?.status;
    const attemptOpen = attemptStatus === 'IN_PROGRESS' || attemptStatus === 'PAUSED';
    const timedSession = sessionStatus === 'IN_PROGRESS' || sessionStatus === 'PAUSED';
    const countdownRunning = timedSession && attemptOpen && Number.isFinite(sessionState?.remainingSeconds);

    const { remainingSeconds, synchronize: synchronizeCountdown } = useMockExamCountdown(countdownRunning);

    const {
        questionStatuses,
        storageWarning,
        crossTabWarning,
        crossTabStatus,
        syncFromServer,
        restoreDrafts,
        recoverPendingSessions,
        beginSessionRecovery,
        failSessionRecovery,
        enqueue: enqueueAutosave,
        retry: retryAutosave,
        waitForAutosaveSettled,
    } = useMockExamAutosave({
        examId,
        attemptId,
        userId: user?.id,
        onSessionState: (state) => applySessionState(state),
    });

    // ── Core data fetch helpers ────────────────────────────────────────────────

    const fetchSessionData = useCallback(
        async (id) => {
            const [detail, state] = await Promise.all([
                getMockExamAttemptSession(examId, attemptId, id),
                getMockExamAttemptSessionState(examId, attemptId, id),
            ]);
            return { detail, state };
        },
        [attemptId, examId],
    );

    const applySessionState = useCallback(
        (state, hydrateAnswers = false) => {
            const stateSessionId = state.sessionId || sessionId;
            syncFromServer({
                userId: user?.id,
                sessionId: stateSessionId,
                savedAnswers: state.savedAnswers || [],
                questionTypes: questionTypesRef.current,
                status: state.status,
                attemptStatus: state.attemptStatus,
                startedAt: state.startedAt,
            });
            if (stateSessionId !== sessionId) return;

            setSession((current) =>
                current ? { ...current, status: state.status, remainingSeconds: state.remainingSeconds } : current,
            );
            setSessionState(state);
            setAttemptStatus(state.attemptStatus);
            setStateSyncBlocked(false);
            if (hydrateAnswers) {
                const restoredAnswers = {
                    ...getSavedAnswerMap(state.savedAnswers),
                    ...answersRef.current,
                };
                answersRef.current = restoredAnswers;
                setAnswers(restoredAnswers);
            }

            const shouldRunCountdown =
                (state.status === 'IN_PROGRESS' || state.status === 'PAUSED') &&
                (state.attemptStatus === 'IN_PROGRESS' || state.attemptStatus === 'PAUSED');
            synchronizeCountdown(shouldRunCountdown ? state.remainingSeconds : null);
        },
        [sessionId, syncFromServer, synchronizeCountdown, user?.id],
    );

    const applySessionData = useCallback(
        async ({ detail, state }) => {
            const questionTypes = (detail.sections || []).reduce((types, section) => {
                (section.groups || []).forEach((group) => {
                    (group.questions || []).forEach((question) => {
                        types[question.id] = question.questionType;
                    });
                });
                (section.questions || []).forEach((question) => {
                    types[question.id] = question.questionType;
                });
                return types;
            }, {});
            questionTypesRef.current = questionTypes;
            setSession({ ...detail, status: state.status, remainingSeconds: state.remainingSeconds });
            applySessionState(state, true);
            await restoreDrafts({
                sessionId: state.sessionId || detail.id,
                questionTypes,
                state,
            });
        },
        [applySessionState, restoreDrafts],
    );

    const refreshSessionState = useCallback(async () => {
        if (!sessionId || !onlineRef.current || loadingRef.current || refreshInFlightRef.current) return null;

        refreshInFlightRef.current = true;
        setStateSyncing(true);
        beginSessionRecovery(sessionId);
        try {
            const state = await getMockExamAttemptSessionState(examId, attemptId, sessionId);
            applySessionState(state);
            setError('');
            return state;
        } catch (syncError) {
            failSessionRecovery(sessionId);
            setStateSyncBlocked(Boolean(syncError?.response));
            setError(getErrorMessage(syncError));
            return null;
        } finally {
            refreshInFlightRef.current = false;
            setStateSyncing(false);
        }
    }, [applySessionState, attemptId, beginSessionRecovery, examId, failSessionRecovery, sessionId]);

    // ── Initial load ───────────────────────────────────────────────────────────

    useEffect(() => {
        let cancelled = false;
        loadingRef.current = true;
        setLoading(true);
        setError('');
        setSession(null);
        setSessionState(null);
        if (answersAttemptIdRef.current !== attemptId) {
            answersAttemptIdRef.current = attemptId;
            answersRef.current = {};
            setAnswers({});
        }
        setStateSyncBlocked(false);
        questionTypesRef.current = {};
        setFlaggedQuestions({});
        setActiveIndex(0);
        setPaletteOpen(false);
        setSubmitModalOpen(false);
        setSubmitModalError('');
        synchronizeCountdown(null);

        const load = async () => {
            try {
                if (sessionId) {
                    const data = await fetchSessionData(sessionId);
                    if (!cancelled) await applySessionData(data);
                } else {
                    const data = await getMockExamAttemptSessions(examId, attemptId);
                    if (!cancelled) {
                        setSessions(data.sessions || []);
                        setAttemptStatus(data.attemptStatus || '');
                    }
                }
            } catch (loadError) {
                if (!cancelled) setError(getErrorMessage(loadError));
            } finally {
                if (!cancelled) {
                    loadingRef.current = false;
                    setLoading(false);
                    if (recoveryPendingRef.current && sessionId) {
                        recoveryPendingRef.current = false;
                        void refreshSessionState();
                        void recoverPendingSessions({ excludeSessionId: sessionId });
                    }
                }
            }
        };

        load();
        return () => {
            cancelled = true;
        };
    }, [
        applySessionData,
        attemptId,
        examId,
        fetchSessionData,
        recoverPendingSessions,
        refreshSessionState,
        reloadKey,
        sessionId,
        synchronizeCountdown,
    ]);

    // ── Online/offline listeners ───────────────────────────────────────────────

    useEffect(() => {
        const handleOffline = () => {
            onlineRef.current = false;
            setIsOnline(false);
        };
        const handleOnline = () => {
            onlineRef.current = true;
            setIsOnline(true);
            if (loadingRef.current) {
                recoveryPendingRef.current = true;
                return;
            }
            void refreshSessionState();
            void recoverPendingSessions({ excludeSessionId: sessionId });
        };

        window.addEventListener('offline', handleOffline);
        window.addEventListener('online', handleOnline);
        return () => {
            window.removeEventListener('offline', handleOffline);
            window.removeEventListener('online', handleOnline);
        };
    }, [recoverPendingSessions, refreshSessionState, sessionId]);

    // ── Visibility / periodic sync ─────────────────────────────────────────────

    useEffect(() => {
        if (!sessionId) return undefined;

        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible') {
                void refreshSessionState();
                void recoverPendingSessions({ excludeSessionId: sessionId });
            }
        };
        const intervalId = window.setInterval(() => {
            const active =
                (sessionStatus === 'IN_PROGRESS' || sessionStatus === 'PAUSED') &&
                (attemptStatus === 'IN_PROGRESS' || attemptStatus === 'PAUSED');
            if (active && document.visibilityState === 'visible' && onlineRef.current) {
                void refreshSessionState();
            }
        }, 60_000);

        document.addEventListener('visibilitychange', handleVisibilityChange);
        return () => {
            window.clearInterval(intervalId);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
    }, [attemptStatus, recoverPendingSessions, refreshSessionState, sessionId, sessionStatus]);

    // ── Zero-countdown follow-up sync ──────────────────────────────────────────

    useEffect(() => {
        if (
            remainingSeconds !== 0 ||
            !sessionId ||
            !countdownRunning ||
            zeroSyncStartedRef.current
        ) {
            if (remainingSeconds === null || remainingSeconds > 0 || !countdownRunning) {
                zeroSyncStartedRef.current = false;
                zeroFollowupAttemptedRef.current = false;
                if (zeroFollowupTimeoutRef.current) {
                    window.clearTimeout(zeroFollowupTimeoutRef.current);
                    zeroFollowupTimeoutRef.current = null;
                }
            }
            return undefined;
        }

        zeroSyncStartedRef.current = true;
        void refreshSessionState().then((state) => {
            if (
                state?.status === 'IN_PROGRESS' &&
                state.remainingSeconds === 0 &&
                !zeroFollowupAttemptedRef.current
            ) {
                zeroFollowupAttemptedRef.current = true;
                zeroFollowupTimeoutRef.current = window.setTimeout(() => {
                    zeroFollowupTimeoutRef.current = null;
                    void refreshSessionState();
                }, 10_000);
            }
        });
        return undefined;
    }, [countdownRunning, refreshSessionState, remainingSeconds, sessionId]);

    useEffect(
        () => () => {
            if (zeroFollowupTimeoutRef.current) {
                window.clearTimeout(zeroFollowupTimeoutRef.current);
            }
        },
        [],
    );

    // ── Question entries ───────────────────────────────────────────────────────

    const entries = useMemo(() => buildQuestionEntries(session), [session]);

    useEffect(() => {
        if (!sessionId) return;
        setAnswers((currentAnswers) => {
            let changed = false;
            const nextAnswers = { ...currentAnswers };
            Object.entries(questionStatuses).forEach(([questionId, status]) => {
                if (
                    status.sessionId !== sessionId ||
                    status.dirty ||
                    status.inFlight ||
                    status.uncertain
                ) {
                    return;
                }
                if (status.hasPersistedAnswer && status.answer) {
                    if (JSON.stringify(nextAnswers[questionId]) !== JSON.stringify(status.answer)) {
                        nextAnswers[questionId] = status.answer;
                        changed = true;
                    }
                } else if (status.status === null && questionId in nextAnswers) {
                    delete nextAnswers[questionId];
                    changed = true;
                }
            });
            if (changed) answersRef.current = nextAnswers;
            return changed ? nextAnswers : currentAnswers;
        });
    }, [questionStatuses, sessionId]);

    const questionEntries = useMemo(
        () =>
            entries.map((entry) => ({
                ...entry,
                answered: isAnswerComplete(entry.question, answers[entry.question.id]),
                saveStatus: questionStatuses[entry.question.id],
            })),
        [answers, entries, questionStatuses],
    );

    const currentEntry = entries[activeIndex];
    const answeredCount = questionEntries.filter((entry) => entry.answered).length;
    const savedCount = questionEntries.filter((entry) => entry.saveStatus?.status === 'SAVED').length;
    const savingCount = questionEntries.filter((entry) => entry.saveStatus?.status === 'SAVING').length;
    const uncertainCount = questionEntries.filter((entry) => entry.saveStatus?.status === 'UNCERTAIN').length;
    const unsavedCount = questionEntries.filter(
        (entry) =>
            entry.saveStatus?.dirty &&
            entry.saveStatus.status !== 'SAVING' &&
            entry.saveStatus.status !== 'UNCERTAIN',
    ).length;
    const saveErrorCount = questionEntries.filter(
        (entry) =>
            entry.saveStatus?.status === 'ERROR' || entry.saveStatus?.status === 'BLOCKED',
    ).length;

    const editable =
        attemptStatus === 'IN_PROGRESS' &&
        sessionState?.status === 'IN_PROGRESS' &&
        !crossTabStatus.attemptCompleted &&
        !crossTabStatus.attemptSubmitting &&
        !crossTabStatus.lockedSessions.includes(sessionId) &&
        !stateSyncBlocked &&
        remainingSeconds !== null &&
        remainingSeconds > 0;

    const attemptPaused = attemptStatus === 'PAUSED';

    // ── Answer update ──────────────────────────────────────────────────────────

    const updateAnswer = (questionId, answerChange) => {
        const entry = entries.find((candidate) => candidate.question.id === questionId);
        if (!entry || !editable) return;
        const answer = {
            selectedOptionId: null,
            selectedOptionIds: [],
            freeText: '',
            ...answersRef.current[questionId],
            ...answerChange,
        };
        answersRef.current = { ...answersRef.current, [questionId]: answer };
        setAnswers(answersRef.current);
        enqueueAutosave({
            sessionId,
            questionId,
            questionType: entry.question.questionType,
            answer,
            debounceMs: entry.question.questionType === 'SHORT_ANSWER' ? 350 : 0,
        });
    };

    // ── Navigation helpers ─────────────────────────────────────────────────────

    const openSession = (id) => {
        navigate(`/thi-thu-JLPT/mock-test/${examId}/attempts/${attemptId}/take/${id}`);
    };

    const returnToPrepare = () =>
        navigate(`/thi-thu-JLPT/mock-test/${examId}/attempts/${attemptId}/prepare`);

    const retryLoad = () => {
        if (sessionId && session) {
            void refreshSessionState();
            return;
        }
        setReloadKey((current) => current + 1);
    };

    // ── Session actions ────────────────────────────────────────────────────────

    const handleResumeAttempt = async () => {
        setActing(true);
        setError('');
        try {
            const attempt = await resumeMockExamAttempt(examId, attemptId);
            setAttemptStatus(attempt.status);
            if (sessionId) {
                await refreshSessionState();
            } else {
                const data = await getMockExamAttemptSessions(examId, attemptId);
                setSessions(data.sessions || []);
                setAttemptStatus(data.attemptStatus || attempt.status);
            }
        } catch (resumeError) {
            if (resumeError?.response?.status === 409) {
                if (sessionId) {
                    const state = await refreshSessionState();
                    setError(
                        state
                            ? 'Attempt hoặc Session đã thay đổi trạng thái; thông tin mới đã được tải từ máy chủ.'
                            : getErrorMessage(resumeError),
                    );
                } else {
                    try {
                        const data = await getMockExamAttemptSessions(examId, attemptId);
                        setSessions(data.sessions || []);
                        setAttemptStatus(data.attemptStatus || '');
                        setError('Attempt đã thay đổi trạng thái; danh sách phiên đã được đồng bộ lại.');
                    } catch (syncError) {
                        setError(getErrorMessage(syncError));
                    }
                }
            } else {
                setError(getErrorMessage(resumeError));
            }
        } finally {
            setActing(false);
        }
    };

    const handleStartSession = async () => {
        if (!sessionId || sessionState?.status !== 'PENDING' || attemptStatus !== 'IN_PROGRESS') return;
        setActing(true);
        setError('');
        try {
            const startedSession = await startMockExamAttemptSession(examId, attemptId, sessionId);
            setSession((current) => ({ ...current, ...startedSession }));
            applySessionState(
                {
                    ...sessionState,
                    ...startedSession,
                    status: startedSession.status,
                    attemptStatus,
                },
                false,
            );
            await refreshSessionState();
        } catch (startError) {
            if (startError?.response?.status === 409) {
                const state = await refreshSessionState();
                setError(
                    state
                        ? 'Trạng thái phiên đã thay đổi; giao diện đã được đồng bộ lại từ máy chủ.'
                        : getErrorMessage(startError),
                );
            } else {
                setError(getErrorMessage(startError));
            }
        } finally {
            setActing(false);
        }
    };

    // ── Submit flow ────────────────────────────────────────────────────────────
    //
    // Tách thành 2 bước:
    //   1. handleOpenSubmitModal() — validate guard, mở modal (không gọi API).
    //   2. handleConfirmSubmit()   — chạy khi user bấm Xác nhận trong modal.
    //
    // Toàn bộ reconciliation/autosave logic giữ nguyên từ phase trước.

    const handleOpenSubmitModal = () => {
        if (!sessionId || acting || stateSyncing) return;
        if (
            attemptStatus !== 'IN_PROGRESS' ||
            (sessionState?.status !== 'IN_PROGRESS' && sessionState?.status !== 'PAUSED')
        ) {
            setError('Phiên thi chỉ có thể nộp khi đang trong trạng thái làm bài.');
            return;
        }
        setSubmitModalError('');
        setSubmitModalOpen(true);
    };

    const handleConfirmSubmit = async () => {
        if (acting) return;

        // Guard: offline hoặc còn câu chưa xác minh — chặn, hiển thị lỗi trong modal
        if (!isOnline) {
            setSubmitModalError('Bạn đang offline. Hãy kết nối lại trước khi nộp phiên.');
            return;
        }
        if (saveErrorCount > 0) {
            setSubmitModalError(
                `${saveErrorCount} câu chưa được Backend xác nhận. Hãy đồng bộ lại trước khi nộp.`,
            );
            return;
        }
        if (uncertainCount > 0) {
            setSubmitModalError(
                `${uncertainCount} câu chưa xác minh được trạng thái lưu. Hãy đồng bộ lại trước khi nộp.`,
            );
            return;
        }

        setActing(true);
        setSubmitModalError('');
        setError('');

        try {
            // Chờ tất cả autosave settle trước khi gọi submit API
            const settled = await waitForAutosaveSettled({ sessionId, timeoutMs: 10000 });
            if (!settled) {
                setSubmitModalError(
                    'Còn đáp án chưa được xác nhận lưu. Hãy thử đồng bộ lại trước khi nộp phiên.',
                );
                return;
            }

            const submitted = await submitMockExamAttemptSession(examId, attemptId, sessionId);
            applySessionState(submitted, false);
            setSubmitModalOpen(false);
            setSubmitModalError('');
            await refreshSessionState();
        } catch (submitError) {
            if (!submitError?.response) {
                try {
                    const state = await refreshSessionState();
                    if (state?.status === 'COMPLETED') {
                        setSubmitModalOpen(false);
                        setError('Phiên thi đã được nộp; trạng thái đã được xác nhận từ máy chủ.');
                    } else {
                        setSubmitModalError('Không xác nhận được kết quả nộp phiên. Hãy đồng bộ lại trạng thái.');
                    }
                } catch {
                    setSubmitModalError(getErrorMessage(submitError));
                }
            } else if (submitError.response.status === 409) {
                await refreshSessionState();
                setSubmitModalError(getErrorMessage(submitError));
            } else {
                setSubmitModalError(getErrorMessage(submitError));
            }
        } finally {
            setActing(false);
        }
    };

    const handleCancelSubmit = () => {
        if (acting) return;
        setSubmitModalOpen(false);
        setSubmitModalError('');
    };

    // ── Render helpers ─────────────────────────────────────────────────────────

    const renderError = () =>
        error ? (
            <div
                className="mb-5 flex items-start gap-3 rounded-xl border border-red-100 bg-red-50 p-4 text-sm font-bold text-red-700"
                role="alert"
            >
                <AlertCircle size={18} className="mt-0.5 shrink-0" />
                <span className="flex-1">{error}</span>
                <button
                    type="button"
                    onClick={retryLoad}
                    className="shrink-0 rounded-lg bg-red-100 px-3 py-1.5 text-red-800 transition hover:bg-red-200"
                >
                    Thử lại
                </button>
            </div>
        ) : null;

    // ── JSX ────────────────────────────────────────────────────────────────────

    return (
        <div className="min-h-screen bg-gray-50/80 text-slate-900">
            <SEO page="jlptTest" />

            {/* ── Sticky Header ── */}
            <header className="sticky top-0 z-40 border-b border-gray-200/90 bg-white/95 shadow-xs backdrop-blur-md">
                <div className="mx-auto flex max-w-[1500px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
                    {/* Left: back + title */}
                    <div className="flex min-w-0 items-center gap-3">
                        <button
                            type="button"
                            onClick={
                                sessionId
                                    ? () => navigate(`/thi-thu-JLPT/mock-test/${examId}/attempts/${attemptId}/take`)
                                    : returnToPrepare
                            }
                            className="rounded-xl bg-gray-100 p-2.5 text-gray-600 transition hover:bg-gray-200"
                            aria-label={sessionId ? 'Quay lại danh sách phiên thi' : 'Quay lại chuẩn bị'}
                        >
                            <ArrowLeft size={18} />
                        </button>
                        <div className="min-w-0">
                            <p className="truncate text-sm font-black text-gray-900 sm:text-base">
                                {sessionId ? session?.title || 'Phiên thi Mock Exam' : 'Các phiên thi'}
                            </p>
                            <p className="text-xs font-medium text-slate-500">
                                {sessionId
                                    ? `${answeredCount}/${entries.length} câu · Đã lưu: ${savedCount} · Đang lưu: ${savingCount} · Cần xác minh: ${uncertainCount} · Chưa lưu: ${unsavedCount}`
                                    : 'Chọn một phiên để bắt đầu hoặc tiếp tục'}
                            </p>
                        </div>
                    </div>

                    {/* Right: timer + status + actions */}
                    {sessionId && session && (
                        <div className="flex flex-wrap items-center justify-end gap-2">
                            {/* Countdown timer */}
                            {countdownRunning && remainingSeconds !== null && (
                                <div
                                    role="timer"
                                    aria-label={`Thời gian còn lại ${formatCountdown(remainingSeconds)}`}
                                    className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 sm:px-3.5 sm:py-1.5 ${
                                        remainingSeconds <= 60
                                            ? 'bg-red-50 text-red-600 ring-1 ring-red-200'
                                            : 'bg-red-50 text-red-600 ring-1 ring-red-200'
                                    }`}
                                >
                                    <Clock3 size={15} className="shrink-0 sm:text-sm" />
                                    <span className="font-mono text-xs font-bold tabular-nums sm:text-[15px]">
                                        {formatCountdown(remainingSeconds)}
                                    </span>
                                    {remainingSeconds === 0 && stateSyncing && (
                                        <RefreshCw size={13} className="animate-spin" aria-label="Đang xác nhận" />
                                    )}
                                </div>
                            )}

                            <MockExamStatusBadge status={sessionState?.status || session.status} />

                            {/* Submit button — đỏ thương hiệu giống Practice Set */}
                            {editable && (
                                <button
                                    type="button"
                                    onClick={handleOpenSubmitModal}
                                    disabled={acting || stateSyncing}
                                    className="flex items-center gap-1.5 rounded-xl bg-red-600 px-3 py-1.5 text-sm font-black text-white shadow-xs transition hover:bg-red-700 active:scale-95 disabled:opacity-50 sm:px-5 sm:py-2"
                                >
                                    {acting ? (
                                        <Loader2 size={16} className="animate-spin" />
                                    ) : (
                                        <Send size={15} />
                                    )}
                                    <span>Nộp phiên</span>
                                </button>
                            )}

                            {stateSyncing && (
                                <span className="text-xs font-semibold text-slate-500" role="status">
                                    Đang đồng bộ
                                </span>
                            )}

                            {/* Palette button — outline style giống Practice Set */}
                            <button
                                type="button"
                                onClick={() => setPaletteOpen(true)}
                                disabled={!entries.length}
                                className="flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-2.5 py-1.5 text-sm font-bold text-gray-700 shadow-xs transition hover:bg-red-50 hover:text-red-600 active:scale-95 disabled:opacity-50 sm:px-3 sm:py-2"
                                aria-label="Mở bảng câu hỏi"
                            >
                                <Grid3X3 size={16} className="text-red-600" />
                                <span className="hidden sm:inline">Câu hỏi</span>
                                {answeredCount < entries.length && entries.length > 0 && (
                                    <span className="relative -top-0.5 ml-0.5 inline-flex h-2 w-2 rounded-full bg-red-600" />
                                )}
                            </button>
                        </div>
                    )}
                </div>

                {/* Progress bar — đồng nhất với Practice Set */}
                {sessionId && entries.length > 0 && (
                    <div className="w-full border-t border-red-100/50">
                        <div className="flex items-center justify-between px-4 pt-1 pb-1 sm:px-6">
                            <span className="text-[11px] font-medium text-slate-500">
                                Tiến độ:{' '}
                                <span className="font-black text-red-600">{answeredCount}/{entries.length}</span> câu
                            </span>
                            <span className="text-[11px] font-black text-red-600">
                                {entries.length > 0 ? Math.round((answeredCount / entries.length) * 100) : 0}%
                            </span>
                        </div>
                        <div
                            className="mx-4 mb-2 h-2 overflow-hidden rounded-full border border-red-100/50 bg-red-50/80 sm:mx-6"
                            title={`Tiến độ: ${answeredCount}/${entries.length} câu`}
                        >
                            <div
                                className="h-full bg-gradient-to-r from-red-500 to-red-600 transition-all duration-300 ease-out rounded-full"
                                style={{ width: `${entries.length > 0 ? (answeredCount / entries.length) * 100 : 0}%` }}
                            />
                        </div>
                    </div>
                )}
            </header>

            {/* ── Offline banner — Mock Exam only ── */}
            {sessionId && !isOnline && (
                <div
                    className="flex items-center justify-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-center text-sm font-bold text-amber-800"
                    role="status"
                >
                    <WifiOff size={17} />
                    <span>Mất kết nối. Countdown vẫn chạy; câu trả lời mới chưa được xác nhận trên máy chủ.</span>
                </div>
            )}

            {/* ── Main content ── */}
            <main className="mx-auto max-w-[1500px] px-4 py-5 sm:px-6 sm:py-7">
                {renderError()}

                {sessionId && storageWarning && (
                    <div
                        className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-semibold text-amber-800"
                        role="alert"
                    >
                        {storageWarning}
                    </div>
                )}
                {sessionId && crossTabWarning && (
                    <div
                        className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-semibold text-amber-800"
                        role="alert"
                    >
                        {crossTabWarning}
                    </div>
                )}
                {sessionId && countdownRunning && remainingSeconds !== null && remainingSeconds > 0 && remainingSeconds <= 60 && (
                    <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-bold text-amber-800">
                        Sắp hết giờ: còn {formatCountdown(remainingSeconds)}. Thời gian do Backend quyết định.
                    </div>
                )}
                {sessionId && (unsavedCount > 0 || uncertainCount > 0 || saveErrorCount > 0) && (
                    <div
                        className={`mb-5 rounded-xl border p-3 text-sm font-semibold ${
                            saveErrorCount > 0
                                ? 'border-red-200 bg-red-50 text-red-800'
                                : 'border-amber-200 bg-amber-50 text-amber-800'
                        }`}
                        role="status"
                    >
                        {saveErrorCount > 0
                            ? `${saveErrorCount} câu chưa được Backend xác nhận. Đáp án tạm được giữ để đối chiếu; câu bị khóa sẽ không tự gửi lại.`
                            : uncertainCount > 0
                              ? `${uncertainCount} câu chưa xác minh được trạng thái lưu. Hãy đồng bộ lại trước khi tiếp tục.`
                              : `${unsavedCount} câu đang chờ lưu. Đáp án mới sẽ được gửi khi có thể kết nối.`}
                    </div>
                )}

                {/* Loading */}
                {loading ? (
                    <div className="flex flex-col items-center gap-4 py-24">
                        <Loader2 className="animate-spin text-red-600" size={36} />
                        <p className="font-bold text-slate-500">Đang tải dữ liệu phiên thi...</p>
                    </div>

                ) : !sessionId ? (
                    /* ── Session list ── */
                    <section className="mx-auto max-w-4xl">
                        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
                            <div>
                                <p className="text-xs font-black uppercase tracking-widest text-slate-400">
                                    Attempt Mock Exam
                                </p>
                                <h1 className="mt-1 text-2xl font-black text-slate-900 sm:text-3xl">
                                    Chọn phiên thi
                                </h1>
                            </div>
                            {attemptStatus && <MockExamStatusBadge status={attemptStatus} />}
                        </div>

                        {attemptPaused && (
                            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
                                <p className="text-sm font-bold text-amber-800">
                                    Attempt đang tạm dừng. Tiếp tục Attempt trước khi vào phiên thi.
                                </p>
                                <button
                                    type="button"
                                    onClick={handleResumeAttempt}
                                    disabled={acting}
                                    className="flex items-center gap-2 rounded-xl bg-amber-600 px-4 py-2.5 font-black text-white disabled:opacity-50"
                                >
                                    {acting ? <Loader2 size={17} className="animate-spin" /> : <Play size={17} />}
                                    Tiếp tục Attempt
                                </button>
                            </div>
                        )}

                        {sessions.length ? (
                            <div className="space-y-3">
                                {sessions.map((item) => {
                                    const sessionLocked =
                                        attemptStatus === 'COMPLETED' ||
                                        attemptStatus === 'EXPIRED' ||
                                        item.status === 'COMPLETED' ||
                                        item.status === 'EXPIRED';
                                    return (
                                        <article
                                            key={item.id}
                                            className="flex flex-col gap-4 rounded-2xl border border-slate-100 bg-white p-5 shadow-xs sm:flex-row sm:items-center sm:justify-between"
                                        >
                                            <div>
                                                <h2 className="font-black text-slate-900">{item.title}</h2>
                                                <p className="mt-1 text-sm font-medium text-slate-500">
                                                    {item.questionCount} câu
                                                    {Number.isFinite(item.durationSeconds) &&
                                                        ` · ${formatDuration(item.durationSeconds)}`}
                                                </p>
                                                <div className="mt-3">
                                                    <MockExamStatusBadge status={item.status} />
                                                </div>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => openSession(item.id)}
                                                disabled={sessionLocked || attemptPaused}
                                                className="flex shrink-0 items-center justify-center gap-2 rounded-xl bg-red-600 px-5 py-3 font-black text-white shadow-xs transition hover:bg-red-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                                            >
                                                {item.status === 'PENDING' ? <Play size={17} /> : <RotateCcw size={17} />}
                                                {item.status === 'PENDING' ? 'Bắt đầu phiên' : 'Mở phiên'}
                                            </button>
                                        </article>
                                    );
                                })}
                            </div>
                        ) : (
                            <div className="rounded-2xl border border-slate-100 bg-white px-6 py-16 text-center">
                                <p className="font-bold text-slate-600">Attempt này chưa có phiên thi.</p>
                            </div>
                        )}
                    </section>

                ) : session ? (
                    /* ── Exam taking ── */
                    <>
                        {/* Lock/status notice */}
                        {!editable && (
                            <div
                                className={`mb-5 rounded-xl border p-4 text-sm font-bold ${
                                    attemptStatus === 'EXPIRED' ||
                                    attemptStatus === 'COMPLETED' ||
                                    sessionState?.status === 'EXPIRED' ||
                                    sessionState?.status === 'COMPLETED'
                                        ? 'border-slate-200 bg-slate-100 text-slate-600'
                                        : 'border-blue-100 bg-blue-50 text-blue-800'
                                }`}
                            >
                                {attemptStatus === 'COMPLETED' || attemptStatus === 'EXPIRED' ? (
                                    <span>
                                        Attempt đã {attemptStatus === 'EXPIRED' ? 'hết hạn' : 'hoàn thành'}; không thể
                                        chỉnh sửa phiên thi.
                                    </span>
                                ) : stateSyncBlocked ? (
                                    <span>
                                        Chưa xác nhận được trạng thái mới nhất từ Backend; câu trả lời đang tạm khóa.
                                        Hãy thử đồng bộ lại.
                                    </span>
                                ) : attemptPaused ? (
                                    <div className="flex flex-wrap items-center justify-between gap-3">
                                        <span>Attempt đang tạm dừng; tiếp tục Attempt để mở khóa phiên thi.</span>
                                        <button
                                            type="button"
                                            onClick={handleResumeAttempt}
                                            disabled={acting || stateSyncing}
                                            className="rounded-lg bg-blue-700 px-4 py-2 text-white disabled:opacity-50"
                                        >
                                            {acting ? 'Đang khôi phục...' : 'Tiếp tục Attempt'}
                                        </button>
                                    </div>
                                ) : sessionState?.status === 'PENDING' ? (
                                    <div className="flex flex-wrap items-center justify-between gap-3">
                                        <span>Phiên thi chưa bắt đầu. Thời gian chỉ được tính sau khi bạn bắt đầu.</span>
                                        <button
                                            type="button"
                                            onClick={handleStartSession}
                                            disabled={acting || stateSyncing || attemptStatus !== 'IN_PROGRESS'}
                                            className="flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-white disabled:opacity-50"
                                        >
                                            {acting ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
                                            Bắt đầu phiên
                                        </button>
                                    </div>
                                ) : sessionState?.status === 'PAUSED' ? (
                                    <div className="flex flex-wrap items-center justify-between gap-3">
                                        <span>Phiên thi đang tạm dừng; tiếp tục Attempt theo trạng thái Backend.</span>
                                        <button
                                            type="button"
                                            onClick={handleResumeAttempt}
                                            disabled={acting || stateSyncing}
                                            className="flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-white disabled:opacity-50"
                                        >
                                            {acting ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
                                            Tiếp tục Attempt
                                        </button>
                                    </div>
                                ) : sessionState?.status === 'COMPLETED' ? (
                                    <span>Phiên thi đã hoàn thành; đáp án chỉ được xem, không thể chỉnh sửa.</span>
                                ) : sessionState?.status === 'EXPIRED' ? (
                                    <span>Backend xác nhận phiên thi đã hết hạn; đáp án chỉ được xem.</span>
                                ) : remainingSeconds === 0 ? (
                                    <span>
                                        Countdown chạm 0. Đang xác nhận trạng thái với Backend; thao tác đáp án tạm khóa.
                                    </span>
                                ) : remainingSeconds === null && timedSession ? (
                                    <div className="flex flex-wrap items-center justify-between gap-3">
                                        <span>Chưa nhận được thời gian hợp lệ từ Backend; thao tác đáp án đang khóa.</span>
                                        <button
                                            type="button"
                                            onClick={() => void refreshSessionState()}
                                            disabled={stateSyncing || !isOnline}
                                            className="flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-white disabled:opacity-50"
                                        >
                                            <RefreshCw size={15} className={stateSyncing ? 'animate-spin' : ''} />
                                            Đồng bộ trạng thái
                                        </button>
                                    </div>
                                ) : (
                                    <span>Phiên thi chưa ở trạng thái có thể làm bài.</span>
                                )}
                            </div>
                        )}

                        {entries.length ? (
                            <div
                                className={`grid items-start gap-4 ${
                                    currentEntry?.group &&
                                    (currentEntry.group.passage ||
                                        currentEntry.group.instructions ||
                                        currentEntry.group.imageUrl ||
                                        currentEntry.group.audioUrl)
                                        ? 'lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]'
                                        : 'lg:grid-cols-[minmax(0,1fr)_280px]'
                                }`}
                            >
                                {/* Reading passage (left) or nav sidebar (right) */}
                                {currentEntry?.group &&
                                (currentEntry.group.passage ||
                                    currentEntry.group.instructions ||
                                    currentEntry.group.imageUrl ||
                                    currentEntry.group.audioUrl) ? (
                                    <div className="min-h-[260px] lg:sticky lg:top-[7.5rem] lg:h-[calc(100vh-8rem)]">
                                        <MockExamReadingPassage group={currentEntry.group} />
                                    </div>
                                ) : (
                                    <div className="lg:order-2">
                                        <section className="rounded-2xl border border-gray-200/80 bg-white p-4 shadow-xs">
                                            <p className="mb-3 text-sm font-black text-gray-800">Điều hướng</p>
                                            <div className="grid grid-cols-6 gap-2 sm:grid-cols-8 lg:grid-cols-5">
                                                {questionEntries.map((qEntry, index) => (
                                                    <button
                                                        key={qEntry.question.id}
                                                        type="button"
                                                        onClick={() => setActiveIndex(index)}
                                                        className={`relative h-10 rounded-xl border text-sm font-black transition-all active:scale-95 ${
                                                            activeIndex === index
                                                                ? 'border-red-600 bg-red-600 text-white shadow-md shadow-red-200'
                                                                : qEntry.answered
                                                                  ? 'border-blue-200 bg-blue-100 text-blue-700 hover:bg-blue-200'
                                                                  : flaggedQuestions[qEntry.question.id]
                                                                    ? 'border-amber-300 bg-amber-100 text-amber-700 hover:bg-amber-200'
                                                                    : 'border-gray-100 bg-gray-50 text-gray-600 hover:bg-gray-100'
                                                        }`}
                                                        aria-label={`Đi đến câu ${index + 1}`}
                                                        aria-current={activeIndex === index ? 'true' : undefined}
                                                    >
                                                        {index + 1}
                                                    </button>
                                                ))}
                                            </div>
                                        </section>
                                    </div>
                                )}

                                {/* Question card area */}
                                <div className="min-w-0">
                                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                                        <p className="text-sm font-bold text-slate-500">
                                            {currentEntry.section.title || currentEntry.section.type}
                                        </p>
                                        <p className="text-sm font-black text-slate-600">
                                            {activeIndex + 1} / {entries.length}
                                        </p>
                                    </div>

                                    <MockExamQuestionCard
                                        entry={currentEntry}
                                        questionNumber={activeIndex + 1}
                                        answer={answers[currentEntry.question.id]}
                                        flagged={Boolean(flaggedQuestions[currentEntry.question.id])}
                                        editable={editable}
                                        saveStatus={questionStatuses[currentEntry.question.id]}
                                        onAnswerChange={updateAnswer}
                                        onRetrySave={() =>
                                            retryAutosave({
                                                sessionId,
                                                questionId: currentEntry.question.id,
                                            })
                                        }
                                        onToggleFlag={(questionId) =>
                                            setFlaggedQuestions((current) => ({
                                                ...current,
                                                [questionId]: !current[questionId],
                                            }))
                                        }
                                        compact={Boolean(
                                            currentEntry?.group &&
                                            (currentEntry.group.passage ||
                                                currentEntry.group.instructions ||
                                                currentEntry.group.imageUrl ||
                                                currentEntry.group.audioUrl),
                                        )}
                                    />

                                    {/* Prev / Next navigation */}
                                    <div className="mt-4 flex gap-3">
                                        <button
                                            type="button"
                                            disabled={activeIndex === 0}
                                            onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
                                            className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white py-2.5 font-bold text-gray-700 shadow-xs transition hover:bg-gray-50 active:scale-98 disabled:cursor-not-allowed disabled:opacity-40 sm:py-3"
                                        >
                                            <ChevronLeft size={16} />
                                            Trước
                                        </button>
                                        <button
                                            type="button"
                                            disabled={activeIndex >= entries.length - 1}
                                            onClick={() => setActiveIndex((i) => Math.min(entries.length - 1, i + 1))}
                                            className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white py-2.5 font-bold text-gray-900 shadow-xs transition hover:bg-gray-50 active:scale-98 disabled:cursor-not-allowed disabled:opacity-40 sm:py-3"
                                        >
                                            Tiếp theo
                                            <ChevronRight size={16} />
                                        </button>
                                    </div>
                                </div>
                            </div>
                        ) : (
                            <div className="rounded-2xl border border-slate-100 bg-white px-6 py-16 text-center">
                                <p className="font-bold text-slate-600">Phiên thi này chưa có câu hỏi.</p>
                            </div>
                        )}
                    </>

                ) : (
                    /* ── Session not found ── */
                    <div className="rounded-2xl border border-slate-100 bg-white px-6 py-16 text-center">
                        <p className="font-bold text-slate-600">Không tìm thấy phiên thi.</p>
                        <button
                            type="button"
                            onClick={() =>
                                navigate(`/thi-thu-JLPT/mock-test/${examId}/attempts/${attemptId}/take`)
                            }
                            className="mt-4 rounded-xl bg-slate-900 px-5 py-3 font-black text-white"
                        >
                            Quay lại danh sách phiên
                        </button>
                    </div>
                )}
            </main>

            {/* ── Question Palette modal ── */}
            <MockExamQuestionPalette
                entries={questionEntries}
                activeIndex={activeIndex}
                flaggedQuestions={flaggedQuestions}
                open={paletteOpen}
                onClose={() => setPaletteOpen(false)}
                onSelect={(index) => {
                    setActiveIndex(index);
                    setPaletteOpen(false);
                }}
            />

            {/* ── Submit Confirmation Modal ── */}
            <MockExamSubmitModal
                open={submitModalOpen}
                answeredCount={answeredCount}
                totalCount={entries.length}
                unsavedCount={unsavedCount}
                uncertainCount={uncertainCount}
                saveErrorCount={saveErrorCount}
                isSubmitting={acting}
                submitError={submitModalError}
                isOnline={isOnline}
                onConfirm={handleConfirmSubmit}
                onCancel={handleCancelSubmit}
            />
        </div>
    );
};

export default MockExamTakingView;
