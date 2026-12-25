import assert from 'node:assert/strict';
import test from 'node:test';
import {
    MockExamAutosaveManager,
    normalizeMockExamAnswer,
} from './mockExamAutosaveManager.js';

const deferred = () => {
    let resolve;
    let reject;
    const promise = new Promise((resolvePromise, rejectPromise) => {
        resolve = resolvePromise;
        reject = rejectPromise;
    });
    return { promise, resolve, reject };
};

const waitFor = async (predicate) => {
    for (let attempt = 0; attempt < 100; attempt += 1) {
        if (predicate()) return;
        await new Promise((resolve) => setTimeout(resolve, 0));
    }
    throw new Error('Condition was not reached before timeout.');
};

const createManager = ({ saveAnswer, reconcileState = async () => ({ status: 'IN_PROGRESS', attemptStatus: 'IN_PROGRESS', savedAnswers: [] }), isOnline = () => true }) => {
    const snapshots = [];
    const manager = new MockExamAutosaveManager({
        saveAnswer,
        reconcileState,
        onSessionState: () => {},
        onChange: (snapshot) => snapshots.push(snapshot),
        isOnline,
    });
    manager.syncFromServer({
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        status: 'IN_PROGRESS',
        attemptStatus: 'IN_PROGRESS',
        questionTypes: { q1: 'SINGLE_CHOICE', q2: 'MULTIPLE_SELECT', q3: 'SHORT_ANSWER' },
        savedAnswers: [],
    });
    return { manager, snapshots };
};

test('answer normalization sorts and deduplicates MULTIPLE_SELECT option IDs', () => {
    assert.deepEqual(normalizeMockExamAnswer('MULTIPLE_SELECT', { selectedOptionIds: ['b', 'a', 'b'] }), {
        selectedOptionIds: ['a', 'b'],
    });
});

test('reports unresolved autosaves across every Session in the Attempt', () => {
    const { manager } = createManager({
        saveAnswer: async (request) => request,
    });
    manager.syncFromServer({
        attemptId: 'attempt-1',
        sessionId: 'session-2',
        status: 'IN_PROGRESS',
        attemptStatus: 'IN_PROGRESS',
        questionTypes: { q2: 'SINGLE_CHOICE' },
        savedAnswers: [],
    });
    manager.enqueue({
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        questionId: 'q1',
        questionType: 'SINGLE_CHOICE',
        answer: { selectedOptionId: 'a' },
    });
    manager.enqueue({
        attemptId: 'attempt-1',
        sessionId: 'session-2',
        questionId: 'q2',
        questionType: 'SINGLE_CHOICE',
        answer: { selectedOptionId: 'b' },
    });

    assert.deepEqual(
        manager.getAttemptAutosaveStatus('attempt-1').map((item) => item.questionId).sort(),
        ['q1', 'q2'],
    );
    assert.deepEqual(
        manager.getAttemptAutosaveStatus('attempt-1').map((item) => item.sessionId).sort(),
        ['session-1', 'session-2'],
    );
});

test('broadcasts memory-only state when draft persistence fails without claiming SAVED', async () => {
    const events = [];
    const manager = new MockExamAutosaveManager({
        saveAnswer: async () => {
            throw new Error('offline');
        },
        persistDraft: async () => {
            throw new Error('IndexedDB unavailable');
        },
        reconcileState: async () => ({}),
        onChange: () => {},
        onLifecycleEvent: (type, details) => events.push({ type, ...details }),
        isOnline: () => false,
    });

    manager.syncFromServer({
        userId: 'user-1',
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        status: 'IN_PROGRESS',
        attemptStatus: 'IN_PROGRESS',
        questionTypes: { q1: 'SINGLE_CHOICE' },
        savedAnswers: [],
    });
    manager.enqueue({
        userId: 'user-1',
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        questionId: 'q1',
        questionType: 'SINGLE_CHOICE',
        answer: { selectedOptionId: 'option-1' },
    });
    await waitFor(() => events.some((event) => event.type === 'MEMORY_ONLY'));

    assert.deepEqual(events.slice(-2).map((event) => event.type), [
        'ANSWER_CHANGED',
        'MEMORY_ONLY',
    ]);
    assert.notEqual(manager.getAttemptAutosaveStatus('attempt-1')[0].status, 'SAVED');
});

test('attempt submission lock holds queued autosaves until released', async () => {
    const firstRequest = deferred();
    const requests = [];
    const persistedDrafts = [];
    const manager = new MockExamAutosaveManager({
        saveAnswer: (request) => {
            requests.push(request);
            return request.questionId === 'q1'
                ? firstRequest.promise
                : Promise.resolve({ ...request, sequence: request.sequence });
        },
        persistDraft: async (draft) => persistedDrafts.push(draft),
        reconcileState: async () => ({}),
        onChange: () => {},
        isOnline: () => true,
    });
    manager.syncFromServer({
        userId: 'user-1',
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        status: 'IN_PROGRESS',
        attemptStatus: 'IN_PROGRESS',
        questionTypes: { q1: 'SINGLE_CHOICE', q2: 'SINGLE_CHOICE' },
        savedAnswers: [],
    });
    manager.enqueue({
        userId: 'user-1',
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        questionId: 'q1',
        questionType: 'SINGLE_CHOICE',
        answer: { selectedOptionId: 'option-1' },
    });
    await waitFor(() => requests.length === 1);
    manager.lockAttemptSubmission('attempt-1');
    manager.enqueue({
        userId: 'user-1',
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        questionId: 'q2',
        questionType: 'SINGLE_CHOICE',
        answer: { selectedOptionId: 'option-2' },
    });
    await waitFor(() => persistedDrafts.some((draft) => draft.questionId === 'q2'));
    assert.equal(requests.length, 1);
    assert.equal(
        manager.getAttemptAutosaveStatus('attempt-1').find((item) => item.questionId === 'q2').status,
        'BLOCKED',
    );

    firstRequest.resolve({ questionId: 'q1', sequence: 1, selectedOptionId: 'option-1' });
    manager.unlockAttemptSubmission('attempt-1');
    await waitFor(() => requests.length === 2);
    assert.equal(requests[1].questionId, 'q2');
});

test('increments sequence on every change and restores sequence from Backend', async () => {
    const savedRequests = [];
    const { manager } = createManager({
        saveAnswer: async (request) => {
            savedRequests.push(request);
            return { ...request, sequence: request.sequence };
        },
    });
    manager.syncFromServer({
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        status: 'IN_PROGRESS',
        attemptStatus: 'IN_PROGRESS',
        questionTypes: { q1: 'SINGLE_CHOICE' },
        savedAnswers: [{ questionId: 'q1', sequence: 7, selectedOptionId: 'old' }],
    });

    manager.enqueue({
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        questionId: 'q1',
        questionType: 'SINGLE_CHOICE',
        answer: { selectedOptionId: 'new' },
    });
    await waitFor(() => savedRequests.length === 1);
    assert.equal(savedRequests[0].sequence, 8);

    manager.enqueue({
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        questionId: 'q1',
        questionType: 'SINGLE_CHOICE',
        answer: { selectedOptionId: null },
    });
    await waitFor(() => savedRequests.length === 2);
    assert.equal(savedRequests[1].sequence, 9);
    assert.equal(savedRequests[1].selectedOptionId, null);
});

test('coalesces same-question changes but saves different questions concurrently', async () => {
    const firstRequest = deferred();
    const secondQuestionRequest = deferred();
    const requests = [];
    const { manager } = createManager({
        saveAnswer: (request) => {
            requests.push(request);
            if (request.questionId === 'q1' && request.sequence === 1) return firstRequest.promise;
            if (request.questionId === 'q2') return secondQuestionRequest.promise;
            return Promise.resolve({ ...request, sequence: request.sequence });
        },
    });

    manager.enqueue({
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        questionId: 'q1',
        questionType: 'SINGLE_CHOICE',
        answer: { selectedOptionId: 'a' },
    });
    await waitFor(() => requests.length === 1);
    manager.enqueue({
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        questionId: 'q1',
        questionType: 'SINGLE_CHOICE',
        answer: { selectedOptionId: 'b' },
    });
    manager.enqueue({
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        questionId: 'q1',
        questionType: 'SINGLE_CHOICE',
        answer: { selectedOptionId: 'c' },
    });
    manager.enqueue({
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        questionId: 'q2',
        questionType: 'MULTIPLE_SELECT',
        answer: { selectedOptionIds: ['z', 'a'] },
    });
    await waitFor(() => requests.length === 2);
    assert.deepEqual(requests.map((request) => request.questionId).sort(), ['q1', 'q2']);
    assert.deepEqual(requests.find((request) => request.questionId === 'q2').selectedOptionIds, ['a', 'z']);

    secondQuestionRequest.resolve({
        questionId: 'q2',
        sequence: 1,
        selectedOptionId: null,
        selectedOptionIds: ['a', 'z'],
        freeText: null,
    });
    firstRequest.resolve({ questionId: 'q1', sequence: 1, selectedOptionId: 'a' });
    await waitFor(() => requests.length === 3);
    assert.equal(requests[2].questionId, 'q1');
    assert.equal(requests[2].sequence, 3);
    assert.equal(requests[2].selectedOptionId, 'c');
});

test('reconciles stale sequence and resends latest local answer with a higher sequence', async () => {
    const requests = [];
    const { manager } = createManager({
        saveAnswer: async (request) => {
            requests.push(request);
            if (requests.length === 1) {
                const error = new Error('stale');
                error.response = {
                    status: 409,
                    data: {
                        errors: {
                            code: 'STALE_ANSWER_SEQUENCE',
                            currentSequence: 4,
                            currentAnswer: { selectedOptionId: 'other' },
                        },
                    },
                };
                throw error;
            }
            return { ...request, sequence: request.sequence };
        },
    });
    manager.enqueue({
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        questionId: 'q1',
        questionType: 'SINGLE_CHOICE',
        answer: { selectedOptionId: 'latest' },
    });

    await waitFor(() => requests.length === 2);
    assert.equal(requests[0].sequence, 1);
    assert.equal(requests[1].sequence, 5);
    assert.equal(requests[1].selectedOptionId, 'latest');
});

test('timeout reconciles possible commit before retrying and does not lose latest answer', async () => {
    const requests = [];
    const { manager } = createManager({
        saveAnswer: async (request) => {
            requests.push(request);
            if (requests.length === 1) throw new Error('timeout');
            return { ...request, sequence: request.sequence };
        },
        reconcileState: async () => ({
            status: 'IN_PROGRESS',
            attemptStatus: 'IN_PROGRESS',
            savedAnswers: [{ questionId: 'q1', sequence: 1, selectedOptionId: 'older' }],
        }),
    });

    manager.enqueue({
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        questionId: 'q1',
        questionType: 'SINGLE_CHOICE',
        answer: { selectedOptionId: 'newest' },
    });

    await waitFor(() => requests.length === 2);
    assert.equal(requests[0].sequence, 1);
    assert.equal(requests[1].sequence, 2);
    assert.equal(requests[1].selectedOptionId, 'newest');
});

test('keeps unsent answer when offline and retries only after explicit user retry', async () => {
    let online = false;
    const requests = [];
    const { manager } = createManager({
        isOnline: () => online,
        saveAnswer: async (request) => {
            requests.push(request);
            return { ...request, sequence: request.sequence };
        },
    });

    manager.enqueue({
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        questionId: 'q1',
        questionType: 'SINGLE_CHOICE',
        answer: { selectedOptionId: 'offline' },
    });
    assert.equal(requests.length, 0);

    online = true;
    manager.retry({ attemptId: 'attempt-1', sessionId: 'session-1', questionId: 'q1' });
    await waitFor(() => requests.length === 1);
    assert.equal(requests[0].sequence, 1);
    assert.equal(requests[0].selectedOptionId, 'offline');
});

test('resends a queued offline answer only after authoritative online state sync', async () => {
    let online = false;
    const requests = [];
    const manager = new MockExamAutosaveManager({
        saveAnswer: async (request) => {
            requests.push(request);
            return { ...request, sequence: request.sequence };
        },
        onSessionState: () => {},
        onChange: () => {},
        isOnline: () => online,
    });
    manager.syncFromServer({
        userId: 'user-1',
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        status: 'IN_PROGRESS',
        attemptStatus: 'IN_PROGRESS',
        questionTypes: { q1: 'SINGLE_CHOICE' },
        savedAnswers: [],
    });
    manager.enqueue({
        userId: 'user-1',
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        questionId: 'q1',
        questionType: 'SINGLE_CHOICE',
        answer: { selectedOptionId: 'offline' },
    });
    assert.equal(requests.length, 0);

    online = true;
    manager.syncFromServer({
        userId: 'user-1',
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        status: 'IN_PROGRESS',
        attemptStatus: 'IN_PROGRESS',
        questionTypes: { q1: 'SINGLE_CHOICE' },
        savedAnswers: [],
    });
    await waitFor(() => requests.length === 1);
    assert.equal(requests[0].sequence, 1);
    assert.equal(requests[0].selectedOptionId, 'offline');
});

test('keeps offline drafts isolated by Session and recovers a different Session independently', async () => {
    let online = false;
    const requests = [];
    const manager = new MockExamAutosaveManager({
        saveAnswer: async (request) => {
            requests.push(request);
            return { ...request, sequence: request.sequence };
        },
        onSessionState: () => {},
        onChange: () => {},
        isOnline: () => online,
    });
    manager.syncFromServer({
        userId: 'user-1',
        attemptId: 'attempt-1',
        sessionId: 'session-a',
        status: 'IN_PROGRESS',
        attemptStatus: 'IN_PROGRESS',
        questionTypes: { q1: 'SINGLE_CHOICE' },
        savedAnswers: [],
    });
    manager.enqueue({
        userId: 'user-1',
        attemptId: 'attempt-1',
        sessionId: 'session-a',
        questionId: 'q1',
        questionType: 'SINGLE_CHOICE',
        answer: { selectedOptionId: 'draft-a' },
    });
    manager.syncFromServer({
        userId: 'user-1',
        attemptId: 'attempt-1',
        sessionId: 'session-b',
        status: 'IN_PROGRESS',
        attemptStatus: 'IN_PROGRESS',
        questionTypes: { q2: 'SINGLE_CHOICE' },
        savedAnswers: [],
    });

    assert.deepEqual(manager.getPendingSessionIds('attempt-1'), ['session-a']);
    online = true;
    manager.syncFromServer({
        userId: 'user-1',
        attemptId: 'attempt-1',
        sessionId: 'session-a',
        status: 'IN_PROGRESS',
        attemptStatus: 'IN_PROGRESS',
        questionTypes: { q1: 'SINGLE_CHOICE' },
        savedAnswers: [],
    });

    await waitFor(() => requests.length === 1);
    assert.equal(requests[0].sessionId, 'session-a');
    assert.equal(requests[0].questionId, 'q1');
    assert.equal(requests[0].selectedOptionId, 'draft-a');
});

test('restores a pending draft above the Backend sequence without replacing its answer', async () => {
    const requests = [];
    const persistedDrafts = [];
    const deletedDrafts = [];
    const manager = new MockExamAutosaveManager({
        saveAnswer: async (request) => {
            requests.push(request);
            return { ...request, sequence: request.sequence };
        },
        persistDraft: async (draft) => persistedDrafts.push(draft),
        deleteDraft: async (draft) => deletedDrafts.push(draft),
        onSessionState: () => {},
        onChange: () => {},
    });
    const savedAnswers = [{ questionId: 'q1', sequence: 10, selectedOptionId: 'backend' }];
    manager.syncFromServer({
        userId: 'user-1',
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        status: 'IN_PROGRESS',
        attemptStatus: 'IN_PROGRESS',
        startedAt: '2026-12-11T12:00:00.000Z',
        questionTypes: { q1: 'SINGLE_CHOICE' },
        savedAnswers,
    });

    manager.restoreDrafts({
        userId: 'user-1',
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        status: 'IN_PROGRESS',
        attemptStatus: 'IN_PROGRESS',
        startedAt: '2026-12-11T12:00:00.000Z',
        questionTypes: { q1: 'SINGLE_CHOICE' },
        savedAnswers,
        drafts: [
            {
                userId: 'user-1',
                attemptId: 'attempt-1',
                sessionId: 'session-1',
                questionId: 'q1',
                questionType: 'SINGLE_CHOICE',
                sessionStartedAt: '2026-12-11T12:00:00.000Z',
                sequence: 4,
                revision: 1,
                answer: { selectedOptionId: 'local-latest' },
            },
        ],
    });

    await waitFor(() => requests.length === 1);
    assert.equal(requests[0].sequence, 11);
    assert.equal(requests[0].selectedOptionId, 'local-latest');
    await waitFor(() => deletedDrafts.length === 1);
    assert.equal(persistedDrafts.at(-1).sequence, 11);
});

test('confirms a matching Backend answer without resending the recovered draft', async () => {
    const requests = [];
    const deletedDrafts = [];
    const manager = new MockExamAutosaveManager({
        saveAnswer: async (request) => {
            requests.push(request);
            return { ...request, sequence: request.sequence };
        },
        deleteDraft: async (draft) => deletedDrafts.push(draft),
        onSessionState: () => {},
        onChange: () => {},
    });
    const savedAnswers = [{ questionId: 'q1', sequence: 8, selectedOptionId: 'same-answer' }];
    manager.syncFromServer({
        userId: 'user-1',
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        status: 'IN_PROGRESS',
        attemptStatus: 'IN_PROGRESS',
        startedAt: '2026-12-11T12:00:00.000Z',
        questionTypes: { q1: 'SINGLE_CHOICE' },
        savedAnswers,
    });

    manager.restoreDrafts({
        userId: 'user-1',
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        status: 'IN_PROGRESS',
        attemptStatus: 'IN_PROGRESS',
        startedAt: '2026-12-11T12:00:00.000Z',
        questionTypes: { q1: 'SINGLE_CHOICE' },
        savedAnswers,
        drafts: [
            {
                userId: 'user-1',
                attemptId: 'attempt-1',
                sessionId: 'session-1',
                questionId: 'q1',
                questionType: 'SINGLE_CHOICE',
                sessionStartedAt: '2026-12-11T12:00:00.000Z',
                sequence: 7,
                revision: 1,
                answer: { selectedOptionId: 'same-answer' },
            },
        ],
    });

    await waitFor(() => deletedDrafts.length === 1);
    assert.equal(requests.length, 0);
    assert.equal(
        manager.entries.get(manager.entryKey('attempt-1', 'q1')).status,
        'SAVED',
    );
});

test('keeps an unconfirmed draft blocked when Backend says Session expired', () => {
    const requests = [];
    const deletedDrafts = [];
    const manager = new MockExamAutosaveManager({
        saveAnswer: async (request) => {
            requests.push(request);
            return { ...request, sequence: request.sequence };
        },
        deleteDraft: async (draft) => deletedDrafts.push(draft),
        onSessionState: () => {},
        onChange: () => {},
    });

    manager.restoreDrafts({
        userId: 'user-1',
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        status: 'EXPIRED',
        attemptStatus: 'IN_PROGRESS',
        questionTypes: { q1: 'SINGLE_CHOICE' },
        savedAnswers: [],
        drafts: [
            {
                userId: 'user-1',
                attemptId: 'attempt-1',
                sessionId: 'session-1',
                questionId: 'q1',
                questionType: 'SINGLE_CHOICE',
                sequence: 2,
                revision: 1,
                answer: { selectedOptionId: 'unconfirmed' },
            },
        ],
    });

    const entry = manager.entries.get(manager.entryKey('attempt-1', 'q1'));
    assert.equal(entry.status, 'BLOCKED');
    assert.equal(entry.dirty, true);
    assert.equal(requests.length, 0);
    assert.equal(deletedDrafts.length, 0);
});

test('does not restore a draft belonging to another user or attempt', () => {
    const requests = [];
    const manager = new MockExamAutosaveManager({
        saveAnswer: async (request) => {
            requests.push(request);
            return { ...request, sequence: request.sequence };
        },
        onSessionState: () => {},
        onChange: () => {},
    });

    manager.restoreDrafts({
        userId: 'user-b',
        attemptId: 'attempt-b',
        sessionId: 'session-b',
        status: 'IN_PROGRESS',
        attemptStatus: 'IN_PROGRESS',
        questionTypes: { q1: 'SINGLE_CHOICE' },
        savedAnswers: [],
        drafts: [
            {
                userId: 'user-a',
                attemptId: 'attempt-a',
                sessionId: 'session-a',
                questionId: 'q1',
                questionType: 'SINGLE_CHOICE',
                sequence: 4,
                revision: 1,
                answer: { selectedOptionId: 'private-answer' },
            },
        ],
    });

    assert.equal(requests.length, 0);
    assert.equal(manager.entries.size, 0);
});

test('clears restarted Session state and never resends its previous draft', async () => {
    const requests = [];
    const deletedDrafts = [];
    const manager = new MockExamAutosaveManager({
        saveAnswer: async (request) => {
            requests.push(request);
            return { ...request, sequence: request.sequence };
        },
        deleteDraft: async (draft) => deletedDrafts.push(draft),
        deleteSessionDrafts: async () => {},
        onSessionState: () => {},
        onChange: () => {},
    });
    manager.syncFromServer({
        userId: 'user-1',
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        status: 'IN_PROGRESS',
        attemptStatus: 'IN_PROGRESS',
        startedAt: '2026-12-11T12:00:00.000Z',
        questionTypes: { q1: 'SINGLE_CHOICE' },
        savedAnswers: [],
    });
    manager.enqueue({
        userId: 'user-1',
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        questionId: 'q1',
        questionType: 'SINGLE_CHOICE',
        answer: { selectedOptionId: 'pre-restart' },
    });
    await waitFor(() => requests.length === 1);
    assert.equal(manager.entries.get(manager.entryKey('attempt-1', 'q1')).status, 'SAVED');

    manager.syncFromServer({
        userId: 'user-1',
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        status: 'PENDING',
        attemptStatus: 'IN_PROGRESS',
        startedAt: null,
        questionTypes: { q1: 'SINGLE_CHOICE' },
        savedAnswers: [],
    });

    const entry = manager.entries.get(manager.entryKey('attempt-1', 'q1'));
    assert.equal(entry.currentAnswer, null);
    assert.equal(entry.sequence, 0);
    assert.equal(entry.status, null);
    await waitFor(() => deletedDrafts.length === 1);
    assert.equal(requests.length, 1);
});

test('holds edits during online reconciliation and then sends only the latest answer', async () => {
    let online = false;
    const stateRequest = deferred();
    const requests = [];
    const manager = new MockExamAutosaveManager({
        saveAnswer: async (request) => {
            requests.push(request);
            return { ...request, sequence: request.sequence };
        },
        reconcileState: () => stateRequest.promise,
        persistDraft: async () => {},
        onSessionState: () => {},
        onChange: () => {},
        isOnline: () => online,
    });
    manager.syncFromServer({
        userId: 'user-1',
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        status: 'IN_PROGRESS',
        attemptStatus: 'IN_PROGRESS',
        questionTypes: { q1: 'SINGLE_CHOICE' },
        savedAnswers: [],
    });
    manager.enqueue({
        userId: 'user-1',
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        questionId: 'q1',
        questionType: 'SINGLE_CHOICE',
        answer: { selectedOptionId: 'offline-answer' },
    });
    online = true;
    const recovery = manager.retry({
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        questionId: 'q1',
    });
    manager.enqueue({
        userId: 'user-1',
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        questionId: 'q1',
        questionType: 'SINGLE_CHOICE',
        answer: { selectedOptionId: 'latest-answer' },
    });

    assert.equal(requests.length, 0);
    stateRequest.resolve({
        sessionId: 'session-1',
        status: 'IN_PROGRESS',
        attemptStatus: 'IN_PROGRESS',
        startedAt: null,
        savedAnswers: [
            { questionId: 'q1', sequence: 1, selectedOptionId: 'offline-answer' },
        ],
    });
    await recovery;
    await waitFor(() => requests.length === 1);
    assert.equal(requests[0].sequence, 2);
    assert.equal(requests[0].selectedOptionId, 'latest-answer');
});

test('reconciles an ambiguous timeout as saved when Backend contains the same answer', async () => {
    const requests = [];
    const deletedDrafts = [];
    const manager = new MockExamAutosaveManager({
        saveAnswer: async (request) => {
            requests.push(request);
            throw new Error('request timed out after commit');
        },
        reconcileState: async () => ({
            sessionId: 'session-1',
            status: 'IN_PROGRESS',
            attemptStatus: 'IN_PROGRESS',
            savedAnswers: [
                { questionId: 'q1', sequence: 1, selectedOptionId: 'committed-answer' },
            ],
        }),
        deleteDraft: async (draft) => deletedDrafts.push(draft),
        onSessionState: () => {},
        onChange: () => {},
    });
    manager.syncFromServer({
        userId: 'user-1',
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        status: 'IN_PROGRESS',
        attemptStatus: 'IN_PROGRESS',
        questionTypes: { q1: 'SINGLE_CHOICE' },
        savedAnswers: [],
    });
    manager.enqueue({
        userId: 'user-1',
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        questionId: 'q1',
        questionType: 'SINGLE_CHOICE',
        answer: { selectedOptionId: 'committed-answer' },
    });

    await waitFor(() => manager.entries.get(manager.entryKey('attempt-1', 'q1')).status === 'SAVED');
    assert.equal(requests.length, 1);
    assert.equal(deletedDrafts.length, 1);
});

test('does not normalize meaningful SHORT_ANSWER whitespace during recovery', async () => {
    const requests = [];
    const manager = new MockExamAutosaveManager({
        saveAnswer: async (request) => {
            requests.push(request);
            return { ...request, sequence: request.sequence };
        },
        onSessionState: () => {},
        onChange: () => {},
    });
    manager.restoreDrafts({
        userId: 'user-1',
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        status: 'IN_PROGRESS',
        attemptStatus: 'IN_PROGRESS',
        questionTypes: { q3: 'SHORT_ANSWER' },
        savedAnswers: [{ questionId: 'q3', sequence: 3, freeText: 'answer' }],
        drafts: [
            {
                userId: 'user-1',
                attemptId: 'attempt-1',
                sessionId: 'session-1',
                questionId: 'q3',
                questionType: 'SHORT_ANSWER',
                sequence: 2,
                revision: 1,
                answer: { freeText: ' answer ' },
            },
        ],
    });

    await waitFor(() => requests.length === 1);
    assert.equal(requests[0].sequence, 4);
    assert.equal(requests[0].freeText, ' answer ');
});

test('debounces SHORT_ANSWER while incrementing sequence on every input change', async () => {
    const requests = [];
    const { manager } = createManager({
        saveAnswer: async (request) => {
            requests.push(request);
            return { ...request, sequence: request.sequence };
        },
    });

    manager.enqueue({
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        questionId: 'q3',
        questionType: 'SHORT_ANSWER',
        answer: { freeText: 'に' },
        debounceMs: 40,
    });
    manager.enqueue({
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        questionId: 'q3',
        questionType: 'SHORT_ANSWER',
        answer: { freeText: '日本語' },
        debounceMs: 40,
    });

    assert.equal(requests.length, 0);
    await waitFor(() => requests.length === 1);
    assert.equal(requests[0].sequence, 2);
    assert.equal(requests[0].freeText, '日本語');
    assert.equal(requests[0].selectedOptionId, null);

    manager.enqueue({
        attemptId: 'attempt-1',
        sessionId: 'session-1',
        questionId: 'q3',
        questionType: 'SHORT_ANSWER',
        answer: { freeText: '' },
        debounceMs: 40,
    });
    await waitFor(() => requests.length === 2);
    assert.equal(requests[1].sequence, 3);
    assert.equal(requests[1].freeText, '');
});
