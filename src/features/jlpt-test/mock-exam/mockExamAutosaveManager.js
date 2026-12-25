const MAX_SEQUENCE = 2147483647;
let draftIdCounter = 0;

const createDraftId = () =>
    globalThis.crypto?.randomUUID?.() ||
    `${Date.now()}-${++draftIdCounter}-${Math.random().toString(36).slice(2)}`;

export const normalizeMockExamAnswer = (questionType, answer = {}) => {
    if (questionType === 'MULTIPLE_SELECT') {
        return {
            selectedOptionIds: [...new Set(answer.selectedOptionIds || [])].sort(),
        };
    }
    if (questionType === 'SHORT_ANSWER') {
        return { freeText: typeof answer.freeText === 'string' ? answer.freeText : '' };
    }
    return { selectedOptionId: answer.selectedOptionId || null };
};

const answerSignature = (questionType, answer) =>
    JSON.stringify(normalizeMockExamAnswer(questionType, answer || {}));

const createEntry = (questionType) => ({
    questionType,
    sequence: 0,
    persistedSequence: 0,
    persistedAnswer: null,
    hasPersistedAnswer: false,
    currentAnswer: null,
    currentRevision: 0,
    generation: 0,
    pending: null,
    inFlight: false,
    requestInFlight: false,
    debounceTimer: null,
    dirty: false,
    status: null,
    error: null,
    uncertain: false,
    retryCount: 0,
    blocked: false,
    storageFailed: false,
    draftId: null,
    persistencePromise: Promise.resolve(),
    userId: null,
    attemptId: null,
    questionId: null,
    sessionId: null,
    sessionStartedAt: null,
});

const answerFromSaved = (questionType, savedAnswer) =>
    normalizeMockExamAnswer(questionType, {
        selectedOptionId: savedAnswer.selectedOptionId,
        selectedOptionIds: savedAnswer.selectedOptionIds,
        freeText: savedAnswer.freeText,
    });

const toRequestAnswer = (questionType, answer) => {
    const normalized = normalizeMockExamAnswer(questionType, answer);
    if (questionType === 'MULTIPLE_SELECT') {
        return {
            selectedOptionId: null,
            selectedOptionIds: normalized.selectedOptionIds,
            freeText: null,
        };
    }
    if (questionType === 'SHORT_ANSWER') {
        return {
            selectedOptionId: null,
            freeText: normalized.freeText,
        };
    }
    return {
        selectedOptionId: normalized.selectedOptionId,
    };
};

const readErrorDetails = (error) => {
    const data = error?.response?.data;
    return data?.errors || data?.error || data?.response?.errors || {};
};

const isTerminalStateCode = (code) =>
    [
        'ATTEMPT_NOT_ACTIVE',
        'SESSION_COMPLETED',
        'SESSION_EXPIRED',
        'SESSION_NOT_STARTED',
        'SESSION_STATE_CHANGED',
    ].includes(code);

export class MockExamAutosaveManager {
    constructor({
        saveAnswer,
        reconcileState,
        persistDraft = async () => {},
        deleteDraft = async () => {},
        deleteSessionDrafts = async () => {},
        onSessionState,
        onChange,
        onPersistenceError = () => {},
        onLifecycleEvent = () => {},
        isOnline = () => true,
    }) {
        this.saveAnswer = saveAnswer;
        this.reconcileState = reconcileState;
        this.persistDraft = persistDraft;
        this.deleteDraft = deleteDraft;
        this.deleteSessionDrafts = deleteSessionDrafts;
        this.onSessionState = onSessionState;
        this.onChange = onChange;
        this.onPersistenceError = onPersistenceError;
        this.onLifecycleEvent = onLifecycleEvent;
        this.isOnline = isOnline;
        this.entries = new Map();
        this.sessionAvailability = new Map();
        this.sessionStates = new Map();
        this.recoveringSessions = new Map();
        this.sessionRecoveryBlocked = new Set();
        this.lockedAttempts = new Set();
        this.submittingAttempts = new Set();
        this.activeAttemptId = null;
    }

    entryKey(attemptId, questionId) {
        return `${attemptId}:${questionId}`;
    }

    getEntry(attemptId, questionId, questionType) {
        const key = this.entryKey(attemptId, questionId);
        let entry = this.entries.get(key);
        if (!entry) {
            entry = createEntry(questionType);
            this.entries.set(key, entry);
        } else if (questionType && entry.questionType !== questionType) {
            entry.questionType = questionType;
        }
        return entry;
    }

    emit() {
        const snapshot = {};
        for (const [key, entry] of this.entries) {
            const attemptId = key.slice(0, key.indexOf(':'));
            if (attemptId !== this.activeAttemptId) continue;
            const questionId = key.slice(key.indexOf(':') + 1);
            snapshot[questionId] = {
                sessionId: entry.sessionId,
                status: entry.status,
                error: entry.error,
                sequence: entry.sequence,
                dirty: entry.dirty,
                inFlight: entry.requestInFlight,
                uncertain: entry.uncertain,
                hasPersistedAnswer: entry.hasPersistedAnswer,
                answer: entry.currentAnswer ? { ...entry.currentAnswer } : null,
            };
        }
        this.onChange(snapshot);
    }

    getAttemptAutosaveStatus(attemptId, sessionId) {
        const unresolved = [];
        for (const [key, entry] of this.entries) {
            const entryAttemptId = key.slice(0, key.indexOf(':'));
            if (
                entryAttemptId === attemptId &&
                (!sessionId || entry.sessionId === sessionId) &&
                (
                    entry.dirty ||
                    entry.inFlight ||
                    entry.uncertain ||
                    entry.requestInFlight ||
                    entry.status === 'SAVING' ||
                    entry.status === 'UNSAVED' ||
                    entry.status === 'ERROR'
                )
            ) {
                unresolved.push({
                    questionId: entry.questionId,
                    sessionId: entry.sessionId,
                    status: entry.status,
                    dirty: entry.dirty,
                    inFlight: entry.inFlight || entry.requestInFlight,
                    uncertain: entry.uncertain,
                });
            }
        }
        return unresolved;
    }

    syncFromServer({
        userId,
        attemptId,
        sessionId,
        savedAnswers = [],
        questionTypes = {},
        status,
        attemptStatus,
        startedAt = null,
    }) {
        this.activeAttemptId = attemptId;
        this.sessionRecoveryBlocked.delete(sessionId);
        const serverAllowsSave =
            attemptStatus === 'IN_PROGRESS' &&
            (status === 'IN_PROGRESS' || status === 'PAUSED') &&
            !this.lockedAttempts.has(attemptId);
        const canSave = serverAllowsSave && !this.submittingAttempts.has(attemptId);
        this.onLifecycleEvent(serverAllowsSave ? 'SESSION_UNLOCKED' : 'SESSION_LOCKED', {
            sessionId,
        });
        if (!canSave) {
            this.sessionAvailability.set(sessionId, false);
        }
        if (attemptStatus === 'COMPLETED') {
            this.onLifecycleEvent('ATTEMPT_COMPLETED');
            this.lockedAttempts.add(attemptId);
        }
        this.sessionAvailability.set(sessionId, serverAllowsSave);
        const previousSessionState = this.sessionStates.get(sessionId);
        const generationChanged =
            previousSessionState?.startedAt &&
            startedAt &&
            previousSessionState.startedAt !== startedAt;
        this.sessionStates.set(sessionId, { status, attemptStatus, startedAt });
        const savedByQuestion = new Map(savedAnswers.map((answer) => [answer.questionId, answer]));

        if (generationChanged || status === 'PENDING') {
            for (const entry of this.entries.values()) {
                if (entry.attemptId === attemptId && entry.sessionId === sessionId) {
                    this.clearEntryForRestart(entry);
                }
            }
        }

        for (const savedAnswer of savedAnswers) {
            const existing = this.entries.get(this.entryKey(attemptId, savedAnswer.questionId));
            const questionType = questionTypes[savedAnswer.questionId] || existing?.questionType;
            if (!questionType) continue;
            const entry = this.getEntry(attemptId, savedAnswer.questionId, questionType);
            entry.userId = userId || entry.userId;
            entry.attemptId = attemptId;
            entry.questionId = savedAnswer.questionId;
            const serverSequence = Number.isFinite(savedAnswer.sequence) ? savedAnswer.sequence : 0;
            const serverAnswer = answerFromSaved(questionType, savedAnswer);

            if (serverSequence >= entry.persistedSequence) {
                entry.persistedSequence = serverSequence;
                entry.persistedAnswer = serverAnswer;
                entry.hasPersistedAnswer = true;
            }
            entry.sequence = Math.max(entry.sequence, serverSequence);
            entry.sessionId = sessionId;
            entry.sessionStartedAt = startedAt || entry.sessionStartedAt;

            if (!entry.dirty && !entry.inFlight) {
                entry.currentAnswer = serverAnswer;
                entry.dirty = false;
                entry.status = 'SAVED';
                entry.error = null;
                entry.uncertain = false;
                entry.blocked = !canSave;
            }
        }

        for (const entry of this.entries.values()) {
            if (entry.attemptId !== attemptId || entry.sessionId !== sessionId) continue;
            entry.userId = userId || entry.userId;
            entry.sessionStartedAt = startedAt || null;

            const savedAnswer = savedByQuestion.get(entry.questionId);
            if (entry.dirty && savedAnswer) {
                const serverAnswer = answerFromSaved(entry.questionType, savedAnswer);
                if (
                    answerSignature(entry.questionType, serverAnswer) ===
                    answerSignature(entry.questionType, entry.currentAnswer)
                ) {
                    entry.persistedSequence = Math.max(entry.persistedSequence, savedAnswer.sequence || 0);
                    entry.persistedAnswer = serverAnswer;
                    entry.hasPersistedAnswer = true;
                    entry.dirty = false;
                    entry.pending = null;
                    entry.uncertain = false;
                    entry.status = 'SAVED';
                    entry.error = null;
                    this.onLifecycleEvent('AUTOSAVE_CONFIRMED', {
                        sessionId,
                        questionId: entry.questionId,
                        sequence: savedAnswer.sequence,
                        revision: entry.currentRevision,
                    });
                    this.queueDraftDeletion(entry, entry.currentRevision);
                    continue;
                }
            }
            if (!savedAnswer && !entry.dirty && !entry.inFlight) {
                entry.persistedSequence = 0;
                entry.persistedAnswer = null;
                entry.hasPersistedAnswer = false;
                entry.currentAnswer = null;
                entry.status = null;
            }

            if (!canSave) {
                const attemptSubmissionActive = this.submittingAttempts.has(attemptId);
                if (entry.debounceTimer) {
                    clearTimeout(entry.debounceTimer);
                    entry.debounceTimer = null;
                }
                if (!attemptSubmissionActive) entry.pending = null;
                entry.blocked = true;
                entry.status = entry.dirty ? 'BLOCKED' : entry.status;
                entry.error = entry.dirty
                    ? attemptSubmissionActive
                        ? 'Một tab khác đang nộp Attempt; đáp án tạm vẫn được giữ.'
                        : 'Session hoặc Attempt đã đóng; đáp án mới chưa được lưu.'
                    : entry.error;
                continue;
            }

            entry.blocked = false;
            if (!entry.dirty || !entry.currentAnswer) continue;

            const serverAnswer = savedAnswer ? answerFromSaved(entry.questionType, savedAnswer) : null;
            const serverSequence = savedAnswer?.sequence || 0;
            if (
                serverAnswer &&
                answerSignature(entry.questionType, serverAnswer) ===
                    answerSignature(entry.questionType, entry.currentAnswer)
            ) {
                entry.persistedSequence = Math.max(entry.persistedSequence, serverSequence);
                entry.persistedAnswer = serverAnswer;
                entry.hasPersistedAnswer = true;
                entry.dirty = false;
                entry.pending = null;
                entry.uncertain = false;
                entry.status = 'SAVED';
                entry.error = null;
                this.onLifecycleEvent('AUTOSAVE_CONFIRMED', {
                    sessionId,
                    questionId: entry.questionId,
                    sequence: savedAnswer.sequence,
                    revision: entry.currentRevision,
                });
                this.queueDraftDeletion(entry, entry.currentRevision);
                continue;
            }

            if (entry.uncertain || (!entry.pending && !entry.inFlight) ||
                (entry.pending && entry.pending.sequence <= serverSequence)) {
                this.queueLatestAnswer(entry, serverSequence);
            }
            if (
                !entry.inFlight &&
                entry.pending &&
                !entry.uncertain &&
                !entry.blocked &&
                this.isOnline()
            ) {
                void this.drain(attemptId, entry.questionId, entry);
            }
        }
        this.emit();
    }

    beginSessionRecovery(sessionId) {
        this.sessionRecoveryBlocked.add(sessionId);
        for (const entry of this.entries.values()) {
            if (entry.sessionId === sessionId && entry.dirty) {
                entry.status = 'UNCERTAIN';
                entry.error = 'Đang đối chiếu đáp án tạm với máy chủ.';
            }
        }
        this.emit();
    }

    failSessionRecovery(sessionId) {
        this.sessionRecoveryBlocked.add(sessionId);
        for (const entry of this.entries.values()) {
            if (entry.sessionId === sessionId && entry.dirty) {
                entry.uncertain = true;
                entry.status = 'UNCERTAIN';
                entry.error = 'Chưa thể xác minh dữ liệu trên máy chủ. Đáp án tạm vẫn được giữ.';
            }
        }
        this.emit();
    }

    lockSession(sessionId) {
        this.sessionAvailability.set(sessionId, false);
        for (const entry of this.entries.values()) {
            if (entry.sessionId !== sessionId) continue;
            if (entry.debounceTimer) {
                clearTimeout(entry.debounceTimer);
                entry.debounceTimer = null;
            }
            entry.blocked = true;
            if (entry.dirty) {
                entry.status = 'BLOCKED';
                entry.error = 'Session đã bị khóa ở tab khác; đáp án tạm vẫn được giữ.';
            }
        }
        this.emit();
    }

    lockAttempt(attemptId) {
        this.lockedAttempts.add(attemptId);
        this.submittingAttempts.delete(attemptId);
        for (const entry of this.entries.values()) {
            if (entry.attemptId !== attemptId) continue;
            if (entry.debounceTimer) {
                clearTimeout(entry.debounceTimer);
                entry.debounceTimer = null;
            }
            entry.blocked = true;
            if (entry.dirty) {
                entry.status = 'BLOCKED';
                entry.error = 'Attempt đã hoàn tất ở tab khác; đáp án tạm vẫn được giữ.';
            }
        }
        this.emit();
    }

    lockAttemptSubmission(attemptId) {
        if (this.lockedAttempts.has(attemptId)) return;
        this.submittingAttempts.add(attemptId);
        for (const entry of this.entries.values()) {
            if (entry.attemptId !== attemptId) continue;
            if (entry.debounceTimer) {
                clearTimeout(entry.debounceTimer);
                entry.debounceTimer = null;
            }
            entry.blocked = true;
            if (entry.dirty) {
                entry.status = 'BLOCKED';
                entry.error = 'Một tab khác đang nộp Attempt; đáp án tạm vẫn được giữ.';
            }
        }
        this.emit();
    }

    unlockAttemptSubmission(attemptId) {
        if (this.lockedAttempts.has(attemptId)) return;
        this.submittingAttempts.delete(attemptId);
        for (const [sessionId, state] of this.sessionStates) {
            if (
                state.attemptStatus === 'IN_PROGRESS' &&
                (state.status === 'IN_PROGRESS' || state.status === 'PAUSED')
            ) {
                this.sessionAvailability.set(sessionId, true);
                this.onLifecycleEvent('SESSION_UNLOCKED', { sessionId });
            }
        }
        for (const entry of this.entries.values()) {
            if (
                entry.attemptId !== attemptId ||
                !entry.blocked ||
                this.sessionAvailability.get(entry.sessionId) !== true
            ) {
                continue;
            }
            entry.blocked = false;
            entry.error = null;
            if (entry.dirty && entry.pending && this.isOnline()) {
                void this.drain(attemptId, entry.questionId, entry);
            }
        }
        this.emit();
    }

    unlockSession(sessionId) {
        if (
            [...this.entries.values()].some(
                (entry) =>
                    entry.sessionId === sessionId &&
                    (this.lockedAttempts.has(entry.attemptId) ||
                        this.submittingAttempts.has(entry.attemptId)),
            )
        ) {
            return;
        }
        this.sessionAvailability.set(sessionId, true);
        for (const entry of this.entries.values()) {
            if (entry.sessionId !== sessionId || !entry.blocked) continue;
            entry.blocked = false;
            entry.error = null;
            if (entry.dirty && entry.pending && this.isOnline()) {
                void this.drain(entry.attemptId, entry.questionId, entry);
            }
        }
        this.emit();
    }

    getPendingSessionIds(attemptId) {
        return [
            ...new Set(
                [...this.entries.values()]
                    .filter(
                        (entry) =>
                            entry.attemptId === attemptId &&
                            entry.dirty &&
                            !entry.blocked &&
                            entry.sessionId,
                    )
                    .map((entry) => entry.sessionId),
            ),
        ];
    }

    queueDraftPersistence(entry) {
        if (entry.storageFailed) return entry.persistencePromise;
        if (!entry.userId) {
            entry.storageFailed = true;
            this.onPersistenceError(new Error('The authenticated user ID is unavailable.'));
            return entry.persistencePromise;
        }

        const draft = {
            userId: entry.userId,
            attemptId: entry.attemptId,
            sessionId: entry.sessionId,
            questionId: entry.questionId,
            questionType: entry.questionType,
            sessionStartedAt: entry.sessionStartedAt,
            draftId: entry.draftId || createDraftId(),
            sequence: entry.sequence,
            revision: entry.currentRevision,
            updatedAt: Date.now(),
            answer: { ...entry.currentAnswer },
        };
        entry.persistencePromise = entry.persistencePromise
            .catch(() => {})
            .then(async () => {
                await this.persistDraft(draft);
                this.onLifecycleEvent('ANSWER_PERSISTED', {
                    sessionId: entry.sessionId,
                    questionId: entry.questionId,
                    sequence: draft.sequence,
                    revision: draft.revision,
                });
            })
            .catch((error) => {
                entry.storageFailed = true;
                this.onLifecycleEvent('MEMORY_ONLY', {
                    sessionId: entry.sessionId,
                    questionId: entry.questionId,
                    sequence: draft.sequence,
                    revision: draft.revision,
                });
                this.onPersistenceError(error);
            });
        return entry.persistencePromise;
    }

    queueDraftDeletion(entry, revision, draftId = entry.draftId) {
        if (!entry.userId || !entry.attemptId || !entry.questionId) return;
        entry.persistencePromise = entry.persistencePromise
            .catch(() => {})
            .then(() =>
                this.deleteDraft({
                    userId: entry.userId,
                    attemptId: entry.attemptId,
                    questionId: entry.questionId,
                    revision,
                    draftId,
                }),
            )
            .catch((error) => this.onPersistenceError(error));
    }

    queueLatestAnswer(entry, serverSequence = 0) {
        const nextSequence = Math.max(entry.sequence, serverSequence) + 1;
        if (nextSequence > MAX_SEQUENCE) {
            entry.status = 'ERROR';
            entry.error = 'Đã đạt giới hạn sequence cho câu trả lời này.';
            entry.pending = null;
            return false;
        }
        entry.sequence = nextSequence;
        entry.draftId = createDraftId();
        entry.pending = {
            sequence: nextSequence,
            revision: entry.currentRevision,
            generation: entry.generation,
            answer: { ...entry.currentAnswer },
        };
        entry.uncertain = false;
        entry.status = entry.requestInFlight ? 'SAVING' : 'UNSAVED';
        entry.error = null;
        void this.queueDraftPersistence(entry);
        return true;
    }

    clearEntryForRestart(entry) {
        if (entry.debounceTimer) {
            clearTimeout(entry.debounceTimer);
            entry.debounceTimer = null;
        }
        this.queueDraftDeletion(entry, Number.MAX_SAFE_INTEGER);
        entry.sequence = 0;
        entry.persistedSequence = 0;
        entry.persistedAnswer = null;
        entry.hasPersistedAnswer = false;
        entry.currentAnswer = null;
        entry.draftId = null;
        entry.currentRevision = 0;
        entry.generation += 1;
        entry.pending = null;
        entry.dirty = false;
        entry.uncertain = false;
        entry.blocked = false;
        entry.status = null;
        entry.error = null;
    }

    restoreDrafts({
        userId,
        attemptId,
        sessionId,
        drafts = [],
        questionTypes = {},
        savedAnswers = [],
        status,
        attemptStatus,
        startedAt = null,
    }) {
        if (status === 'PENDING') {
            for (const entry of this.entries.values()) {
                if (entry.attemptId === attemptId && entry.sessionId === sessionId) {
                    this.clearEntryForRestart(entry);
                }
            }
            void this.deleteSessionDrafts(userId, attemptId, sessionId).catch((error) =>
                this.onPersistenceError(error),
            );
            this.emit();
            return;
        }

        for (const draft of drafts) {
            if (
                draft.userId !== userId ||
                draft.attemptId !== attemptId ||
                draft.sessionId !== sessionId ||
                (questionTypes[draft.questionId] &&
                    questionTypes[draft.questionId] !== draft.questionType)
            ) {
                continue;
            }
            if (draft.sessionStartedAt && startedAt && draft.sessionStartedAt !== startedAt) {
                void this.deleteDraft({
                    userId,
                    attemptId,
                    questionId: draft.questionId,
                    revision: draft.revision,
                }).catch((error) => this.onPersistenceError(error));
                continue;
            }

            const entry = this.getEntry(attemptId, draft.questionId, draft.questionType);
            if (entry.dirty && entry.currentRevision > draft.revision) continue;
            entry.userId = userId;
            entry.attemptId = attemptId;
            entry.sessionId = sessionId;
            entry.sessionStartedAt = startedAt || draft.sessionStartedAt || null;
            entry.questionId = draft.questionId;
            entry.draftId = draft.draftId || `legacy-${draft.updatedAt}-${draft.revision}`;
            entry.sequence = Math.max(entry.sequence, draft.sequence);
            entry.currentRevision = Math.max(entry.currentRevision, draft.revision);
            entry.currentAnswer = normalizeMockExamAnswer(draft.questionType, draft.answer);
            if (
                entry.hasPersistedAnswer &&
                answerSignature(draft.questionType, entry.currentAnswer) ===
                    answerSignature(draft.questionType, entry.persistedAnswer)
            ) {
                entry.dirty = false;
                entry.pending = null;
                entry.uncertain = false;
                entry.status = 'SAVED';
                entry.error = null;
                this.queueDraftDeletion(entry, draft.revision);
                continue;
            }
            entry.dirty =
                !entry.hasPersistedAnswer ||
                answerSignature(draft.questionType, entry.currentAnswer) !==
                    answerSignature(draft.questionType, entry.persistedAnswer);
            entry.pending = {
                sequence: draft.sequence,
                revision: entry.currentRevision,
                generation: entry.generation,
                answer: entry.currentAnswer,
            };
            entry.uncertain = true;
            entry.blocked = false;
            entry.status = 'UNCERTAIN';
            entry.error = 'Đang đối chiếu đáp án tạm với dữ liệu trên máy chủ.';
        }

        this.syncFromServer({
            userId,
            attemptId,
            sessionId,
            savedAnswers,
            questionTypes,
            status,
            attemptStatus,
            startedAt,
        });
    }

    enqueue({ userId, attemptId, sessionId, questionId, questionType, answer, debounceMs = 0 }) {
        const entry = this.getEntry(attemptId, questionId, questionType);
        if (
            this.lockedAttempts.has(attemptId) ||
            this.sessionAvailability.get(sessionId) === false
        ) {
            entry.blocked = true;
            entry.status = 'BLOCKED';
            entry.error = 'Attempt hoặc Session đã bị khóa; đáp án mới chưa được lưu.';
            this.emit();
            return;
        }
        const submissionLocked = this.submittingAttempts.has(attemptId);
        if (entry.sequence >= MAX_SEQUENCE) {
            entry.status = 'ERROR';
            entry.error = 'Đã đạt giới hạn sequence cho câu trả lời này.';
            this.emit();
            return;
        }

        entry.userId = userId || entry.userId;
        entry.attemptId = attemptId;
        entry.questionId = questionId;
        entry.sessionId = sessionId;
        entry.sessionStartedAt =
            this.sessionStates.get(sessionId)?.startedAt || entry.sessionStartedAt || null;
        entry.sequence += 1;
        entry.currentRevision += 1;
        entry.currentAnswer = normalizeMockExamAnswer(questionType, answer);
        entry.draftId = createDraftId();
        entry.blocked = submissionLocked;
        entry.uncertain = false;
        entry.retryCount = 0;
        entry.pending = {
            sequence: entry.sequence,
            revision: entry.currentRevision,
            generation: entry.generation,
            answer: entry.currentAnswer,
        };
        entry.dirty =
            !entry.persistedAnswer ||
            answerSignature(questionType, entry.currentAnswer) !==
                answerSignature(questionType, entry.persistedAnswer);
        entry.status = submissionLocked
            ? 'BLOCKED'
            : entry.requestInFlight
              ? 'SAVING'
              : 'UNSAVED';
        entry.error = submissionLocked
            ? 'Một tab khác đang nộp Attempt; thay đổi này được giữ tạm và chưa được gửi.'
            : null;
        this.onLifecycleEvent('ANSWER_CHANGED', {
            sessionId,
            questionId,
            sequence: entry.sequence,
            revision: entry.currentRevision,
        });
        void this.queueDraftPersistence(entry);
        if (entry.debounceTimer) {
            clearTimeout(entry.debounceTimer);
            entry.debounceTimer = null;
        }
        this.emit();
        if (submissionLocked) return;
        if (debounceMs > 0) {
            entry.debounceTimer = setTimeout(() => {
                entry.debounceTimer = null;
                void this.drain(attemptId, questionId, entry);
            }, debounceMs);
            return;
        }
        void this.drain(attemptId, questionId, entry);
    }

    async retry({ attemptId, sessionId, questionId }) {
        const entry = this.entries.get(this.entryKey(attemptId, questionId));
        if (!entry || !entry.dirty || entry.blocked || !this.isOnline()) return;
        entry.retryCount = 0;
        this.beginSessionRecovery(sessionId);
        try {
            const state = await this.getSessionState(sessionId);
            this.onSessionState(state);
            this.syncFromServer({
                userId: entry.userId,
                attemptId,
                sessionId,
                savedAnswers: state.savedAnswers || [],
                status: state.status,
                attemptStatus: state.attemptStatus,
                startedAt: state.startedAt,
            });
        } catch {
            this.failSessionRecovery(sessionId);
        }
    }

    replayDraft(attemptId, sessionId, questionId) {
        const entry = this.entries.get(this.entryKey(attemptId, questionId));
        if (
            !entry ||
            this.lockedAttempts.has(attemptId) ||
            this.submittingAttempts.has(attemptId) ||
            !entry.dirty ||
            entry.blocked ||
            !this.isOnline() ||
            this.sessionAvailability.get(sessionId) !== true
        ) {
            return false;
        }
        entry.uncertain = false;
        entry.retryCount = 0;
        const queued = this.queueLatestAnswer(entry, entry.persistedSequence);
        if (queued) void this.drain(attemptId, questionId, entry);
        return queued;
    }

    async drain(attemptId, questionId, entry) {
        if (
            entry.inFlight ||
            this.lockedAttempts.has(attemptId) ||
            this.submittingAttempts.has(attemptId) ||
            entry.debounceTimer ||
            !entry.pending ||
            entry.uncertain ||
            entry.blocked ||
            this.sessionRecoveryBlocked.has(entry.sessionId) ||
            !this.isOnline() ||
            this.sessionAvailability.get(entry.sessionId) !== true
        ) {
            return;
        }

        entry.inFlight = true;
        this.emit();
        try {
            while (entry.pending && !entry.debounceTimer && !entry.blocked) {
                await entry.persistencePromise;
                if (
                    !entry.pending ||
                    this.lockedAttempts.has(attemptId) ||
                    this.submittingAttempts.has(attemptId) ||
                    entry.debounceTimer ||
                    this.sessionRecoveryBlocked.has(entry.sessionId) ||
                    !this.isOnline() ||
                    this.sessionAvailability.get(entry.sessionId) !== true
                ) {
                    break;
                }
                const request = entry.pending;
                entry.pending = null;
                entry.status = 'SAVING';
                entry.error = null;
                this.emit();

                try {
                    entry.requestInFlight = true;
                    this.onLifecycleEvent('AUTOSAVE_STARTED', {
                        sessionId: entry.sessionId,
                        questionId,
                        sequence: request.sequence,
                        revision: request.revision,
                    });
                    const saved = await this.saveAnswer({
                        sessionId: entry.sessionId,
                        questionId,
                        sequence: request.sequence,
                        ...toRequestAnswer(entry.questionType, request.answer),
                    });
                    this.acceptSaved(entry, saved, request);
                } catch (error) {
                    const shouldRetry = await this.handleFailure(
                        attemptId,
                        questionId,
                        entry,
                        request,
                        error,
                    );
                    this.onLifecycleEvent(
                        entry.dirty ? 'AUTOSAVE_FAILED' : 'AUTOSAVE_CONFIRMED',
                        {
                            sessionId: entry.sessionId,
                            questionId,
                            sequence: request.sequence,
                            revision: request.revision,
                        },
                    );
                    if (!shouldRetry) break;
                } finally {
                    entry.requestInFlight = false;
                }
            }
        } finally {
            entry.inFlight = false;
            if (entry.dirty && !entry.pending && entry.status === 'SAVING') {
                entry.status = 'UNSAVED';
            }
            this.emit();
            if (
                entry.pending &&
                !entry.debounceTimer &&
                !entry.uncertain &&
                !entry.blocked &&
                !this.sessionRecoveryBlocked.has(entry.sessionId) &&
                this.isOnline() &&
                this.sessionAvailability.get(entry.sessionId) === true
            ) {
                void this.drain(attemptId, questionId, entry);
            }
        }
    }

    getSessionState(sessionId) {
        const pending = this.recoveringSessions.get(sessionId);
        if (pending) return pending;
        const request = this.reconcileState(sessionId).finally(() => {
            if (this.recoveringSessions.get(sessionId) === request) {
                this.recoveringSessions.delete(sessionId);
            }
        });
        this.recoveringSessions.set(sessionId, request);
        return request;
    }

    acceptSaved(entry, saved, request) {
        if (request.generation !== entry.generation) return;
        if (!Number.isFinite(saved?.sequence) || saved.sequence < request.sequence) {
            entry.uncertain = true;
            entry.status = 'UNCERTAIN';
            entry.error = 'Backend trả về sequence không hợp lệ; hãy đồng bộ lại.';
            entry.dirty = true;
            if (!entry.pending) entry.pending = request;
            return;
        }

        const persistedAnswer = answerFromSaved(entry.questionType, saved);
        if (saved.sequence >= entry.persistedSequence) {
            entry.persistedSequence = saved.sequence;
            entry.persistedAnswer = persistedAnswer;
            entry.hasPersistedAnswer = true;
        }
        entry.dirty =
            !entry.currentAnswer ||
            answerSignature(entry.questionType, entry.currentAnswer) !==
                answerSignature(entry.questionType, entry.persistedAnswer);
        entry.uncertain = false;
        if (!entry.dirty) {
            this.onLifecycleEvent('AUTOSAVE_CONFIRMED', {
                sessionId: entry.sessionId,
                questionId: entry.questionId,
                sequence: saved.sequence,
                revision: request.revision,
            });
            entry.retryCount = 0;
            entry.pending = null;
            entry.status = 'SAVED';
            entry.error = null;
            this.queueDraftDeletion(entry, entry.currentRevision);
        } else if (entry.pending) {
            entry.status = entry.requestInFlight ? 'SAVING' : 'UNSAVED';
        } else if (entry.dirty) {
            entry.status = 'UNSAVED';
        }
    }

    async handleFailure(attemptId, questionId, entry, request, error) {
        const status = error?.response?.status;
        const details = readErrorDetails(error);
        const code = details?.code;

        if (status === 409 && code === 'STALE_ANSWER_SEQUENCE') {
            this.updatePersistedFromConflict(entry, details);
            const serverAnswer = entry.persistedAnswer;
            if (
                serverAnswer &&
                answerSignature(entry.questionType, serverAnswer) ===
                    answerSignature(entry.questionType, entry.currentAnswer)
            ) {
                entry.dirty = false;
                entry.pending = null;
                entry.uncertain = false;
                entry.retryCount = 0;
                entry.status = 'SAVED';
                entry.error = null;
                this.queueDraftDeletion(entry, entry.currentRevision);
                return false;
            }
            entry.retryCount += 1;
            if (entry.retryCount > 1) {
                this.queueLatestAnswer(entry, entry.persistedSequence);
                entry.uncertain = true;
                entry.status = 'ERROR';
                entry.error = 'Sequence tiếp tục xung đột; hãy đồng bộ lại trước khi thử tiếp.';
                return false;
            }
            if (!this.queueLatestAnswer(entry, entry.persistedSequence)) {
                entry.status = 'ERROR';
                entry.error = 'Không thể cấp sequence an toàn; đáp án mới vẫn được giữ tạm.';
                return false;
            }
            return true;
        }

        if (status === 409 && isTerminalStateCode(code)) {
            this.sessionAvailability.set(entry.sessionId, false);
            entry.blocked = true;
            entry.uncertain = false;
            entry.pending = null;
            entry.status = entry.dirty ? 'BLOCKED' : 'SAVED';
            entry.error = entry.dirty ? 'Session hoặc Attempt đã đóng; đáp án mới chưa được lưu.' : null;
            try {
                const state = await this.getSessionState(entry.sessionId);
                this.onSessionState(state);
                this.syncFromServer({
                    userId: entry.userId,
                    attemptId,
                    sessionId: entry.sessionId,
                    savedAnswers: state.savedAnswers || [],
                    status: state.status,
                    attemptStatus: state.attemptStatus,
                    startedAt: state.startedAt,
                });
            } catch {
                entry.error = `${entry.error} Chưa tải được trạng thái mới nhất.`;
            }
            return false;
        }

        if (!error?.response || status >= 500) {
            entry.retryCount += 1;
            entry.uncertain = true;
            entry.status = 'UNCERTAIN';
            entry.error = 'Đang xác minh với máy chủ nếu đáp án đã được lưu.';
            this.beginSessionRecovery(entry.sessionId);
            if (!entry.pending) entry.pending = request;
            try {
                const state = await this.getSessionState(entry.sessionId);
                this.onSessionState(state);
                this.syncFromServer({
                    userId: entry.userId,
                    attemptId,
                    sessionId: entry.sessionId,
                    savedAnswers: state.savedAnswers || [],
                    status: state.status,
                    attemptStatus: state.attemptStatus,
                    startedAt: state.startedAt,
                });
                if (entry.retryCount > 1 && entry.dirty) {
                    entry.uncertain = true;
                    entry.status = 'ERROR';
                    entry.error = 'Máy chủ chưa xác nhận đáp án sau lần thử lại; hãy đồng bộ thủ công.';
                    return false;
                }
                return Boolean(entry.pending && !entry.uncertain && !entry.blocked);
            } catch {
                this.failSessionRecovery(entry.sessionId);
                return false;
            }
        }

        if (!entry.pending) entry.pending = request;
        entry.uncertain = true;
        entry.status = 'ERROR';
        entry.error =
            status === 401
                ? 'Phiên đăng nhập hết hạn; hãy đăng nhập lại để lưu đáp án.'
                : status === 403
                  ? 'Bạn không có quyền lưu đáp án này.'
                  : status === 404
                    ? 'Attempt, Session hoặc câu hỏi không còn tồn tại.'
                    : error?.response?.data?.message || 'Backend từ chối lưu đáp án.';
        return false;
    }

    updatePersistedFromConflict(entry, details) {
        const currentSequence = Number.isFinite(details.currentSequence) ? details.currentSequence : 0;
        entry.persistedSequence = currentSequence;
        entry.persistedAnswer = details.currentAnswer
            ? answerFromSaved(entry.questionType, details.currentAnswer)
            : null;
        entry.hasPersistedAnswer = Boolean(details.currentAnswer);
        entry.dirty =
            !entry.persistedAnswer ||
            answerSignature(entry.questionType, entry.currentAnswer) !==
                answerSignature(entry.questionType, entry.persistedAnswer);
    }
}
