import { useCallback, useEffect, useRef, useState } from 'react';
import {
    autosaveMockExamAnswer,
    getMockExamAttemptSessionState,
} from '../../../services/jlptMockExamService';
import { MockExamAutosaveManager } from './mockExamAutosaveManager';
import {
    deleteMockExamDraft,
    deleteMockExamSessionDrafts,
    getMockExamDrafts,
    saveMockExamDraft,
} from './mockExamDraftStore';
import { MockExamCrossTabCoordinator } from './mockExamCrossTabCoordinator';

const getDeduplicatedSessionState = (context, requests, sessionId) => {
    const key = JSON.stringify([context.attemptId, sessionId]);
    const pending = requests.get(key);
    if (pending) return pending;
    const request = getMockExamAttemptSessionState(
        context.examId,
        context.attemptId,
        sessionId,
    ).finally(() => {
        if (requests.get(key) === request) requests.delete(key);
    });
    requests.set(key, request);
    return request;
};

const useMockExamAutosave = ({ examId, attemptId, userId, onSessionState }) => {
    const callbacksRef = useRef({ onSessionState });
    const contextRef = useRef({ examId, attemptId, userId });
    const reconcileRequestsRef = useRef(new Map());
    const recoveryRunsRef = useRef(new Map());
    const restoredSessionsRef = useRef(new Set());
    const mountedRef = useRef(true);
    callbacksRef.current = { onSessionState };
    contextRef.current = { examId, attemptId, userId };

    const [questionStatuses, setQuestionStatuses] = useState({});
    const [storageWarning, setStorageWarning] = useState('');
    const [crossTabWarning, setCrossTabWarning] = useState('');
    const [crossTabStatus, setCrossTabStatus] = useState({
        available: false,
        attemptCompleted: false,
        attemptSubmitting: false,
        lockedSessions: [],
        memoryOnly: [],
        inProgress: [],
        persisted: [],
        inactive: [],
        inactiveSubmitters: [],
        remoteQuestions: [],
    });
    const managerRef = useRef(null);
    const managerIdentity = JSON.stringify([examId, attemptId, userId]);
    const managerIdentityRef = useRef(managerIdentity);
    const coordinatorRef = useRef(null);
    const remoteLockedSessionsRef = useRef(new Set());
    const remoteAttemptSubmissionRef = useRef(false);
    const remoteAttemptCompletedRef = useRef(false);
    if (!managerRef.current || managerIdentityRef.current !== managerIdentity) {
        managerIdentityRef.current = managerIdentity;
        const managerContext = { examId, attemptId, userId };
        managerRef.current = new MockExamAutosaveManager({
            saveAnswer: (answer) => {
                const { sessionId, questionId, sequence, ...answerData } = answer;
                return autosaveMockExamAnswer(managerContext.examId, managerContext.attemptId, {
                    sessionId,
                    questionId,
                    sequence,
                    ...answerData,
                });
            },
            persistDraft: saveMockExamDraft,
            deleteDraft: deleteMockExamDraft,
            deleteSessionDrafts: deleteMockExamSessionDrafts,
            reconcileState: (sessionId) =>
                getDeduplicatedSessionState(
                    managerContext,
                    reconcileRequestsRef.current,
                    sessionId,
                ),
            onSessionState: (state) => {
                if (
                    JSON.stringify([
                        contextRef.current.examId,
                        contextRef.current.attemptId,
                        contextRef.current.userId,
                    ]) === managerIdentity
                ) {
                    callbacksRef.current.onSessionState?.(state);
                }
            },
            onChange: (snapshot) => {
                if (
                    mountedRef.current &&
                    JSON.stringify([
                        contextRef.current.examId,
                        contextRef.current.attemptId,
                        contextRef.current.userId,
                    ]) === managerIdentity
                ) {
                    setQuestionStatuses(snapshot);
                }
            },
            onLifecycleEvent: (type, details) => {
                if (
                    JSON.stringify([
                        contextRef.current.examId,
                        contextRef.current.attemptId,
                        contextRef.current.userId,
                    ]) === managerIdentity
                ) {
                    coordinatorRef.current?.publish(type, details);
                }
            },
            onPersistenceError: () => {
                if (
                    mountedRef.current &&
                    JSON.stringify([
                        contextRef.current.examId,
                        contextRef.current.attemptId,
                        contextRef.current.userId,
                    ]) === managerIdentity
                ) {
                    setStorageWarning(
                        'Không thể lưu đáp án tạm trên thiết bị; đáp án chưa xác nhận chỉ còn trong tab hiện tại.',
                    );
                }
            },
            isOnline: () => navigator.onLine,
        });
    }

    useEffect(() => {
        setQuestionStatuses({});
        setStorageWarning('');
        setCrossTabWarning('');
        setCrossTabStatus({
            available: false,
            attemptCompleted: false,
            attemptSubmitting: false,
            lockedSessions: [],
            memoryOnly: [],
            inProgress: [],
            persisted: [],
            inactive: [],
            inactiveSubmitters: [],
            remoteQuestions: [],
        });
        remoteLockedSessionsRef.current = new Set();
        remoteAttemptSubmissionRef.current = false;
        remoteAttemptCompletedRef.current = false;
        if (!userId || !attemptId) {
            setCrossTabWarning(
                'Không thể xác minh trạng thái giữa các tab khi chưa xác định được tài khoản và Attempt.',
            );
            return undefined;
        }

        const coordinator = new MockExamCrossTabCoordinator({
            userId,
            attemptId,
            onChange: (status) => {
                setCrossTabStatus((current) =>
                    JSON.stringify(current) === JSON.stringify(status) ? current : status,
                );
                const currentLocks = new Set(status.lockedSessions);
                for (const sessionId of remoteLockedSessionsRef.current) {
                    if (!currentLocks.has(sessionId)) {
                        managerRef.current.unlockSession(sessionId);
                    }
                }
                for (const sessionId of currentLocks) {
                    if (!remoteLockedSessionsRef.current.has(sessionId)) {
                        managerRef.current.lockSession(sessionId);
                    }
                }
                remoteLockedSessionsRef.current = currentLocks;
                if (status.attemptCompleted && !remoteAttemptCompletedRef.current) {
                    remoteAttemptCompletedRef.current = true;
                    managerRef.current.lockAttempt(attemptId);
                }
                if (status.attemptSubmitting !== remoteAttemptSubmissionRef.current) {
                    remoteAttemptSubmissionRef.current = status.attemptSubmitting;
                    if (status.attemptSubmitting) {
                        managerRef.current.lockAttemptSubmission(attemptId);
                    } else {
                        managerRef.current.unlockAttemptSubmission(attemptId);
                    }
                }
                if (!status.available) {
                    setCrossTabWarning(
                        'Không thể xác minh trạng thái autosave giữa các tab vì browser storage không khả dụng. Để an toàn, không thể nộp Attempt trong trạng thái này.',
                    );
                } else if (status.memoryOnly.length) {
                    setCrossTabWarning(
                        status.inactive.length
                            ? 'Một tab khác đã ngừng liên lạc khi còn đáp án chưa được lưu bền vững; dữ liệu đó có thể đã mất. Không thể nộp an toàn cho đến khi xác minh lại.'
                            : 'Tab khác đang giữ đáp án chưa được lưu bền vững. Hãy quay lại tab đó và đồng bộ đáp án trước khi nộp.',
                    );
                } else if (status.inactive.length) {
                    setCrossTabWarning(
                        'Một tab đã ngừng liên lạc khi còn đáp án chưa xác nhận; dữ liệu có thể đã mất. Không thể nộp an toàn cho đến khi xác minh lại.',
                    );
                } else if (status.persisted.length) {
                    setCrossTabWarning(
                        'Tab khác còn đáp án tạm đã lưu trên thiết bị nhưng chưa được Backend xác nhận. Hệ thống sẽ đối soát trước khi nộp.',
                    );
                } else if (status.inProgress.length) {
                    setCrossTabWarning(
                        'Một tab khác đang thay đổi hoặc đồng bộ đáp án. Hãy chờ Backend xác nhận trước khi nộp.',
                    );
                } else if (status.attemptCompleted) {
                    setCrossTabWarning(
                        'Attempt đã được hoàn tất ở tab khác. Hãy tải lại trạng thái trước khi tiếp tục.',
                    );
                } else if (status.inactiveSubmitters.length) {
                    setCrossTabWarning(
                        'Tab nộp Attempt đã ngừng liên lạc. Trạng thái Backend có thể chưa xác định; hãy tải lại Attempt trước khi thử nộp.',
                    );
                } else if (status.attemptSubmitting) {
                    setCrossTabWarning(
                        'Một tab khác đang nộp Attempt. Không thể chỉnh sửa hoặc nộp đồng thời ở tab này.',
                    );
                } else {
                    setCrossTabWarning('');
                }
            },
        });
        coordinatorRef.current = coordinator;

        return () => {
            coordinator.close();
            if (coordinatorRef.current === coordinator) coordinatorRef.current = null;
            remoteLockedSessionsRef.current = new Set();
            remoteAttemptSubmissionRef.current = false;
            remoteAttemptCompletedRef.current = false;
        };
    }, [attemptId, userId]);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
        };
    }, []);

    const syncFromServer = useCallback(
        ({
            sessionId,
            savedAnswers,
            questionTypes,
            status,
            attemptStatus: currentAttemptStatus,
            startedAt,
        }) => {
            managerRef.current.syncFromServer({
                userId,
                attemptId,
                sessionId,
                savedAnswers,
                questionTypes,
                status,
                attemptStatus: currentAttemptStatus,
                startedAt,
            });
        },
        [attemptId, userId],
    );

    const restoreDrafts = useCallback(
        async ({ sessionId, questionTypes, state }) => {
            const restoreKey = JSON.stringify([userId, attemptId, sessionId]);
            if (restoredSessionsRef.current.has(restoreKey)) return;
            restoredSessionsRef.current.add(restoreKey);

            const isCurrentContext = () => {
                const context = contextRef.current;
                return context.userId === userId && context.attemptId === attemptId;
            };

            if (!userId) {
                setStorageWarning(
                    'Không thể xác định tài khoản hiện tại; đáp án chưa xác nhận sẽ không thể phục hồi sau reload.',
                );
                managerRef.current.restoreDrafts({
                    userId,
                    attemptId,
                    sessionId,
                    questionTypes,
                    savedAnswers: state.savedAnswers || [],
                    status: state.status,
                    attemptStatus: state.attemptStatus,
                    startedAt: state.startedAt,
                });
                return;
            }

            try {
                const { drafts, discardedCount } = await getMockExamDrafts(userId, attemptId);
                if (!isCurrentContext()) return;
                if (discardedCount > 0) {
                    setStorageWarning(
                        'Dữ liệu autosave tạm bị lỗi định dạng đã được loại bỏ; đáp án đã lưu trên máy chủ vẫn được giữ.',
                    );
                } else {
                    setStorageWarning('');
                }
                managerRef.current.restoreDrafts({
                    userId,
                    attemptId,
                    sessionId,
                    drafts,
                    questionTypes,
                    savedAnswers: state.savedAnswers || [],
                    status: state.status,
                    attemptStatus: state.attemptStatus,
                    startedAt: state.startedAt,
                });
            } catch {
                if (!isCurrentContext()) return;
                restoredSessionsRef.current.delete(restoreKey);
                setStorageWarning(
                    'IndexedDB không khả dụng. Đáp án chưa xác nhận chỉ được giữ trong tab hiện tại.',
                );
                managerRef.current.restoreDrafts({
                    userId,
                    attemptId,
                    sessionId,
                    drafts: [],
                    questionTypes,
                    savedAnswers: state.savedAnswers || [],
                    status: state.status,
                    attemptStatus: state.attemptStatus,
                    startedAt: state.startedAt,
                });
            }
        },
        [attemptId, userId],
    );

    const recoverPendingSessions = useCallback(
        async ({ excludeSessionId } = {}) => {
            if (!userId || !navigator.onLine) return;

            let drafts = [];
            try {
                const result = await getMockExamDrafts(userId, attemptId);
                drafts = result.drafts;
                if (result.discardedCount > 0) {
                    setStorageWarning(
                        'Dữ liệu autosave tạm bị lỗi định dạng đã được loại bỏ; đáp án đã lưu trên máy chủ vẫn được giữ.',
                    );
                }
            } catch {
                setStorageWarning(
                    'IndexedDB không khả dụng; các đáp án tạm của Session khác chỉ còn trong tab hiện tại.',
                );
            }

            if (
                contextRef.current.userId !== userId ||
                contextRef.current.attemptId !== attemptId
            ) {
                return;
            }

            const sessionIds = new Set([
                ...managerRef.current.getPendingSessionIds(attemptId),
                ...drafts.map((draft) => draft.sessionId),
            ]);
            sessionIds.delete(excludeSessionId);

            await Promise.all(
                [...sessionIds].map((sessionId) => {
                    const key = JSON.stringify([userId, attemptId, sessionId]);
                    const pendingRecovery = recoveryRunsRef.current.get(key);
                    if (pendingRecovery) return pendingRecovery;

                    managerRef.current.beginSessionRecovery(sessionId);
                    const recovery = getDeduplicatedSessionState(
                        contextRef.current,
                        reconcileRequestsRef.current,
                        sessionId,
                    )
                        .then((state) => {
                            if (
                                contextRef.current.userId !== userId ||
                                contextRef.current.attemptId !== attemptId
                            ) {
                                return;
                            }
                            callbacksRef.current.onSessionState?.(state);
                            managerRef.current.restoreDrafts({
                                userId,
                                attemptId,
                                sessionId,
                                drafts: drafts.filter((draft) => draft.sessionId === sessionId),
                                savedAnswers: state.savedAnswers || [],
                                questionTypes: {},
                                status: state.status,
                                attemptStatus: state.attemptStatus,
                                startedAt: state.startedAt,
                            });
                        })
                        .catch(() => {
                            managerRef.current.failSessionRecovery(sessionId);
                        })
                        .finally(() => {
                            if (recoveryRunsRef.current.get(key) === recovery) {
                                recoveryRunsRef.current.delete(key);
                            }
                        });
                    recoveryRunsRef.current.set(key, recovery);
                    return recovery;
                }),
            );
        },
        [attemptId, userId],
    );

    const enqueue = useCallback(
        ({ sessionId, questionId, questionType, answer, debounceMs }) => {
            managerRef.current.enqueue({
                userId,
                attemptId,
                sessionId,
                questionId,
                questionType,
                answer,
                debounceMs,
            });
        },
        [attemptId, userId],
    );

    const retry = useCallback(
        ({ sessionId, questionId }) => {
            managerRef.current.retry({ attemptId, sessionId, questionId });
        },
        [attemptId],
    );

    const waitForAutosaveSettled = useCallback(
        async ({ sessionId, timeoutMs = 10000 } = {}) => {
            if (!navigator.onLine) return false;
            const deadline = Date.now() + timeoutMs;
            const timeRemaining = () => Math.max(0, deadline - Date.now());
            if (
                sessionId &&
                !(await coordinatorRef.current?.waitForSessionSubmitClear(
                    sessionId,
                    timeRemaining(),
                ))
            ) {
                return false;
            }

            if (sessionId) {
                try {
                    const state = await getDeduplicatedSessionState(
                        contextRef.current,
                        reconcileRequestsRef.current,
                        sessionId,
                    );
                    managerRef.current.syncFromServer({
                        userId,
                        attemptId,
                        sessionId,
                        savedAnswers: state.savedAnswers || [],
                        questionTypes: {},
                        status: state.status,
                        attemptStatus: state.attemptStatus,
                        startedAt: state.startedAt,
                    });
                } catch {
                    return false;
                }
            }

            while (Date.now() < deadline) {
                const unresolved =
                    managerRef.current.getAttemptAutosaveStatus(attemptId, sessionId);
                if (!unresolved.length) return true;
                await new Promise((resolve) => window.setTimeout(resolve, 100));
            }
            return managerRef.current.getAttemptAutosaveStatus(attemptId, sessionId).length === 0;
        },
        [attemptId, userId],
    );

    const waitForAttemptAutosaveSettled = useCallback(
        async ({ sessions = [], timeoutMs = 15000 } = {}) => {
            if (!navigator.onLine || !userId) return false;
            const deadline = Date.now() + timeoutMs;
            const timeRemaining = () => Math.max(0, deadline - Date.now());
            if (!(await coordinatorRef.current?.waitForSubmitClear(timeRemaining()))) return false;

            const sessionIds = new Set(sessions.map((session) => session?.id).filter(Boolean));
            if (sessionIds.size !== sessions.length) return false;

            let draftResult;
            try {
                draftResult = await getMockExamDrafts(userId, attemptId);
            } catch {
                return false;
            }
            if (draftResult.discardedCount > 0) return false;
            if (draftResult.drafts.some((draft) => !sessionIds.has(draft.sessionId))) return false;

            const states = [];
            for (const session of sessions) {
                const sessionId = session?.id;
                try {
                    const state = await getDeduplicatedSessionState(
                        contextRef.current,
                        reconcileRequestsRef.current,
                        sessionId,
                    );
                    states.push({ ...state, sessionId });
                    if (
                        state.status === 'COMPLETED' ||
                        state.status === 'EXPIRED'
                    ) {
                        continue;
                    }
                    managerRef.current.beginSessionRecovery(sessionId);
                    managerRef.current.restoreDrafts({
                        userId,
                        attemptId,
                        sessionId,
                        drafts: draftResult.drafts.filter((draft) => draft.sessionId === sessionId),
                        savedAnswers: state.savedAnswers || [],
                        questionTypes: {},
                        status: state.status,
                        attemptStatus: state.attemptStatus,
                        startedAt: state.startedAt,
                    });
                } catch {
                    return false;
                }
            }
            if (Date.now() >= deadline) return false;

            if (
                states.some((state) =>
                    state.status === 'PENDING' ||
                    state.attemptStatus === 'COMPLETED' ||
                    state.attemptStatus === 'EXPIRED'
                )
            ) {
                return false;
            }

            if (
                states.some((state) =>
                    (state.status === 'COMPLETED' || state.status === 'EXPIRED') &&
                    draftResult.drafts.some(
                        (draft) => draft.sessionId === state.sessionId,
                    )
                )
            ) {
                return false;
            }

            const seenDrafts = new Set(
                draftResult.drafts.map((draft) =>
                    JSON.stringify([
                        draft.sessionId,
                        draft.questionId,
                        draft.draftId,
                        draft.revision,
                        draft.sequence,
                    ]),
                ),
            );
            while (Date.now() < deadline) {
                let currentDrafts;
                try {
                    currentDrafts = await getMockExamDrafts(userId, attemptId);
                } catch {
                    return false;
                }
                if (currentDrafts.discardedCount > 0) return false;
                if (currentDrafts.drafts.some((draft) => !sessionIds.has(draft.sessionId))) {
                    return false;
                }

                for (const draft of currentDrafts.drafts) {
                    const draftKey = JSON.stringify([
                        draft.sessionId,
                        draft.questionId,
                        draft.draftId,
                        draft.revision,
                        draft.sequence,
                    ]);
                    if (seenDrafts.has(draftKey)) continue;
                    let state;
                    try {
                        state = await getDeduplicatedSessionState(
                            contextRef.current,
                            reconcileRequestsRef.current,
                            draft.sessionId,
                        );
                    } catch {
                        return false;
                    }
                    if (
                        state.status === 'PENDING' ||
                        state.status === 'COMPLETED' ||
                        state.status === 'EXPIRED' ||
                        state.attemptStatus === 'COMPLETED' ||
                        state.attemptStatus === 'EXPIRED'
                    ) {
                        return false;
                    }
                    managerRef.current.beginSessionRecovery(draft.sessionId);
                    managerRef.current.restoreDrafts({
                        userId,
                        attemptId,
                        sessionId: draft.sessionId,
                        drafts: [draft],
                        savedAnswers: state.savedAnswers || [],
                        questionTypes: {},
                        status: state.status,
                        attemptStatus: state.attemptStatus,
                        startedAt: state.startedAt,
                    });
                    seenDrafts.add(draftKey);
                }

                const unresolved =
                    managerRef.current.getAttemptAutosaveStatus(attemptId);
                if (unresolved.length) {
                    await Promise.all(
                        unresolved.map((item) =>
                            Promise.resolve(
                                managerRef.current.replayDraft(
                                    attemptId,
                                    item.sessionId,
                                    item.questionId,
                                ),
                            ),
                        ),
                    );
                }
                if (!unresolved.length) {
                    const remaining = await getMockExamDrafts(userId, attemptId).catch(() => null);
                    if (!remaining) return false;
                    if (remaining.discardedCount > 0) return false;
                    if (remaining.drafts.length === 0) {
                        if (!(await coordinatorRef.current?.waitForSubmitClear(
                            timeRemaining(),
                        ))) {
                            return false;
                        }
                        for (const state of states) {
                            let latest;
                            try {
                                latest = await getDeduplicatedSessionState(
                                    contextRef.current,
                                    reconcileRequestsRef.current,
                                    state.sessionId,
                                );
                            } catch {
                                return false;
                            }
                            if (
                                latest.status === 'PENDING' ||
                                latest.attemptStatus === 'COMPLETED' ||
                                latest.attemptStatus === 'EXPIRED'
                            ) {
                                return false;
                            }
                        }
                        const finalDrafts = await getMockExamDrafts(userId, attemptId).catch(
                            () => null,
                        );
                        if (!finalDrafts || finalDrafts.discardedCount > 0) return false;
                        if (finalDrafts.drafts.length) continue;
                        if (managerRef.current.getAttemptAutosaveStatus(attemptId).length) continue;
                        return Boolean(
                            await coordinatorRef.current?.waitForSubmitClear(
                                timeRemaining(),
                            ),
                        );
                    }

                    for (const state of states) {
                        try {
                            const latest = await getDeduplicatedSessionState(
                                contextRef.current,
                                reconcileRequestsRef.current,
                                state.sessionId,
                            );
                            if (
                                latest.status === 'PENDING' ||
                                latest.status === 'COMPLETED' ||
                                latest.status === 'EXPIRED' ||
                                latest.attemptStatus === 'COMPLETED' ||
                                latest.attemptStatus === 'EXPIRED'
                            ) {
                                return false;
                            }
                            managerRef.current.restoreDrafts({
                                userId,
                                attemptId,
                                sessionId: state.sessionId,
                                drafts: remaining.drafts.filter(
                                    (draft) => draft.sessionId === state.sessionId,
                                ),
                                savedAnswers: latest.savedAnswers || [],
                                questionTypes: {},
                                status: latest.status,
                                attemptStatus: latest.attemptStatus,
                                startedAt: latest.startedAt,
                            });
                        } catch {
                            return false;
                        }
                    }
                }
                await new Promise((resolve) => window.setTimeout(resolve, 100));
            }
            return false;
        },
        [attemptId, userId],
    );

    const beginSessionRecovery = useCallback((sessionId) => {
        managerRef.current.beginSessionRecovery(sessionId);
    }, []);

    const failSessionRecovery = useCallback((sessionId) => {
        managerRef.current.failSessionRecovery(sessionId);
    }, []);

    return {
        questionStatuses,
        storageWarning,
        crossTabWarning,
        crossTabStatus,
        syncFromServer,
        restoreDrafts,
        recoverPendingSessions,
        beginSessionRecovery,
        failSessionRecovery,
        enqueue,
        retry,
        waitForAutosaveSettled,
        waitForAttemptAutosaveSettled,
        beginAttemptSubmission: () =>
            coordinatorRef.current?.beginAttemptSubmission() || null,
        notifyAttemptCompleted: () =>
            coordinatorRef.current?.publish('ATTEMPT_COMPLETED'),
    };
};

export default useMockExamAutosave;
