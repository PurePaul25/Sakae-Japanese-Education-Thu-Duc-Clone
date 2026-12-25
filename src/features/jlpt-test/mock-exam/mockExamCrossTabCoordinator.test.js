import assert from 'node:assert/strict';
import test from 'node:test';
import { MockExamCrossTabCoordinator } from './mockExamCrossTabCoordinator.js';

class SharedStorage {
    constructor() {
        this.values = new Map();
    }

    get length() {
        return this.values.size;
    }

    key(index) {
        return [...this.values.keys()][index] || null;
    }

    getItem(key) {
        return this.values.get(key) || null;
    }

    setItem(key, value) {
        this.values.set(key, value);
    }

    removeItem(key) {
        this.values.delete(key);
    }
}

const createCoordinator = (storage, userId, tabId) =>
    new MockExamCrossTabCoordinator({
        userId,
        attemptId: 'attempt-1',
        storage,
        BroadcastChannelImpl: null,
        tabId,
    });

test('memory-only state is shared without answer content and blocks submit', async () => {
    const storage = new SharedStorage();
    const source = createCoordinator(storage, 'user-1', 'tab-a');
    const submitter = createCoordinator(storage, 'user-1', 'tab-b');

    source.publish('ANSWER_CHANGED', {
        sessionId: 'session-1',
        questionId: 'question-1',
        sequence: 4,
        revision: 1,
    });
    source.publish('MEMORY_ONLY', {
        sessionId: 'session-1',
        questionId: 'question-1',
        sequence: 4,
        revision: 1,
    });

    const snapshot = storage.getItem(source.storageKey);
    assert.equal(snapshot.includes('answer'), false);
    assert.equal(submitter.getStatus().memoryOnly.length, 1);
    assert.equal(await submitter.waitForSubmitClear(10), false);

    source.close();
    submitter.close();
});

test('submit waits for remote autosave confirmation and ignores older revisions', async () => {
    const storage = new SharedStorage();
    const source = createCoordinator(storage, 'user-1', 'tab-a');
    const submitter = createCoordinator(storage, 'user-1', 'tab-b');

    source.publish('ANSWER_CHANGED', {
        sessionId: 'session-1',
        questionId: 'question-1',
        sequence: 5,
        revision: 2,
    });
    source.publish('ANSWER_PERSISTED', {
        sessionId: 'session-1',
        questionId: 'question-1',
        sequence: 5,
        revision: 2,
    });
    source.publish('AUTOSAVE_STARTED', {
        sessionId: 'session-1',
        questionId: 'question-1',
        sequence: 5,
        revision: 2,
    });

    const settled = submitter.waitForSubmitClear(1000);
    setTimeout(() => {
        source.publish('AUTOSAVE_CONFIRMED', {
            sessionId: 'session-1',
            questionId: 'question-1',
            sequence: 5,
            revision: 2,
        });
        source.publish('AUTOSAVE_CONFIRMED', {
            sessionId: 'session-1',
            questionId: 'question-1',
            sequence: 3,
            revision: 1,
        });
    }, 20);

    assert.equal(await settled, true);
    assert.equal(submitter.getStatus().remoteQuestions[0].revision, 2);
    assert.equal(submitter.getStatus().remoteQuestions[0].phase, 'CONFIRMED');

    source.close();
    submitter.close();
});

test('allows an inactive persisted in-flight answer to be reconciled by the submitter', async () => {
    const storage = new SharedStorage();
    const source = createCoordinator(storage, 'user-1', 'tab-a');
    source.publish('ANSWER_CHANGED', {
        sessionId: 'session-1',
        questionId: 'question-1',
        sequence: 5,
        revision: 1,
    });
    source.publish('ANSWER_PERSISTED', {
        sessionId: 'session-1',
        questionId: 'question-1',
        sequence: 5,
        revision: 1,
    });
    source.publish('AUTOSAVE_STARTED', {
        sessionId: 'session-1',
        questionId: 'question-1',
        sequence: 5,
        revision: 1,
    });
    const snapshot = JSON.parse(storage.getItem(source.storageKey));
    storage.setItem(
        source.storageKey,
        JSON.stringify({ ...snapshot, lastSeenAt: Date.now() - 20000 }),
    );
    const submitter = createCoordinator(storage, 'user-1', 'tab-b');

    assert.equal(submitter.getStatus().inProgress[0].inactive, true);
    assert.equal(await submitter.waitForSubmitClear(10), true);

    source.close();
    submitter.close();
});

test('another User and completed Attempt events do not permit unsafe submit', async () => {
    const storage = new SharedStorage();
    const source = createCoordinator(storage, 'user-1', 'tab-a');
    const sameUser = createCoordinator(storage, 'user-1', 'tab-b');
    const otherUser = createCoordinator(storage, 'user-2', 'tab-c');

    source.publish('ATTEMPT_COMPLETED');

    assert.equal(sameUser.getStatus().attemptCompleted, true);
    assert.equal(await sameUser.waitForSubmitClear(10), false);
    assert.equal(otherUser.getStatus().attemptCompleted, false);
    assert.equal(await otherUser.waitForSubmitClear(10), true);

    source.close();
    sameUser.close();
    otherUser.close();
});

test('session lock is shared and removed only by a newer unlock event', () => {
    const storage = new SharedStorage();
    const source = createCoordinator(storage, 'user-1', 'tab-a');
    const submitter = createCoordinator(storage, 'user-1', 'tab-b');

    source.publish('SESSION_LOCKED', { sessionId: 'session-1' });
    assert.deepEqual(submitter.getStatus().lockedSessions, ['session-1']);

    source.publish('SESSION_UNLOCKED', { sessionId: 'session-1' });
    assert.deepEqual(submitter.getStatus().lockedSessions, []);

    source.close();
    submitter.close();
});

test('attempt submission lock prevents edits and concurrent submit in another tab', async () => {
    const storage = new SharedStorage();
    const submitter = createCoordinator(storage, 'user-1', 'tab-a');
    const otherTab = createCoordinator(storage, 'user-1', 'tab-b');
    const release = submitter.beginAttemptSubmission();

    assert.equal(typeof release, 'function');
    assert.equal(otherTab.getStatus().attemptSubmitting, true);
    assert.equal(await otherTab.waitForSubmitClear(10), false);
    assert.equal(otherTab.beginAttemptSubmission(), null);

    release();
    assert.equal(otherTab.getStatus().attemptSubmitting, false);

    submitter.close();
    otherTab.close();
});

test('submit fails closed when shared cross-tab storage is unavailable', async () => {
    const coordinator = new MockExamCrossTabCoordinator({
        userId: 'user-1',
        attemptId: 'attempt-1',
        storage: null,
        BroadcastChannelImpl: null,
        tabId: 'tab-a',
    });

    assert.equal(coordinator.getStatus().available, false);
    assert.equal(await coordinator.waitForSubmitClear(10), false);
    coordinator.close();
});
