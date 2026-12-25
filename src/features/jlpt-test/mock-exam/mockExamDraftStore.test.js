import assert from 'node:assert/strict';
import test from 'node:test';
import { getMockExamDrafts, saveMockExamDraft } from './mockExamDraftStore.js';

test('does not access stored drafts when the authenticated user is unavailable', async () => {
    assert.deepEqual(await getMockExamDrafts(null, 'attempt-1'), {
        drafts: [],
        discardedCount: 0,
    });
});

test('rejects grading metadata from a durable answer draft', async () => {
    await assert.rejects(
        saveMockExamDraft({
            userId: 'user-1',
            attemptId: 'attempt-1',
            sessionId: 'session-1',
            questionId: 'question-1',
            questionType: 'SINGLE_CHOICE',
            sessionStartedAt: null,
            sequence: 1,
            revision: 1,
            answer: {
                selectedOptionId: 'option-1',
                correctOptionId: 'option-2',
            },
        }),
        /supported storage schema/,
    );
});

test('surfaces IndexedDB unavailability instead of claiming a draft was saved', async () => {
    await assert.rejects(
        saveMockExamDraft({
            userId: 'user-1',
            attemptId: 'attempt-1',
            sessionId: 'session-1',
            questionId: 'question-1',
            questionType: 'SINGLE_CHOICE',
            sessionStartedAt: null,
            sequence: 1,
            revision: 1,
            answer: { selectedOptionId: 'option-1' },
        }),
        /IndexedDB is unavailable/,
    );
});
