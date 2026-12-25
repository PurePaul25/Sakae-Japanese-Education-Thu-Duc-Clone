const DATABASE_NAME = 'sakae-mock-exam-drafts';
const DATABASE_VERSION = 1;
const STORE_NAME = 'pendingAnswers';
const USER_ATTEMPT_INDEX = 'userAttempt';
const SCHEMA_VERSION = 1;

let databasePromise;

const createDraftKey = (userId, attemptId, questionId) =>
    JSON.stringify([userId, attemptId, questionId]);

const getDraftId = (draft) => draft.draftId || `legacy-${draft.updatedAt}-${draft.revision}`;

const hasOnlyKeys = (value, allowedKeys) => Object.keys(value).every((key) => allowedKeys.includes(key));

const openDatabase = () => {
    if (typeof indexedDB === 'undefined' || typeof IDBKeyRange === 'undefined') {
        return Promise.reject(new Error('IndexedDB is unavailable in this browser.'));
    }

    if (!databasePromise) {
        databasePromise = new Promise((resolve, reject) => {
            const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

            request.onupgradeneeded = () => {
                const database = request.result;
                const store = database.objectStoreNames.contains(STORE_NAME)
                    ? request.transaction.objectStore(STORE_NAME)
                    : database.createObjectStore(STORE_NAME, { keyPath: 'key' });
                if (!store.indexNames.contains(USER_ATTEMPT_INDEX)) {
                    store.createIndex(USER_ATTEMPT_INDEX, ['userId', 'attemptId'], { unique: false });
                }
            };
            request.onsuccess = () => {
                const database = request.result;
                database.onversionchange = () => {
                    database.close();
                    databasePromise = null;
                };
                resolve(database);
            };
            request.onerror = () => reject(request.error || new Error('Unable to open IndexedDB.'));
            request.onblocked = () => reject(new Error('IndexedDB upgrade is blocked by another tab.'));
        }).catch((error) => {
            databasePromise = null;
            throw error;
        });
    }

    return databasePromise;
};

const runTransaction = async (mode, execute) => {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
        let result;
        let settled = false;
        const transaction = database.transaction(STORE_NAME, mode);
        const setResult = (value) => {
            result = value;
        };
        const fail = (error) => {
            if (settled) return;
            settled = true;
            reject(error || transaction.error || new Error('IndexedDB transaction failed.'));
        };

        try {
            execute(transaction.objectStore(STORE_NAME), setResult, fail);
        } catch (error) {
            fail(error);
            transaction.abort();
            return;
        }

        transaction.oncomplete = () => {
            if (settled) return;
            settled = true;
            resolve(result);
        };
        transaction.onerror = () => fail(transaction.error);
        transaction.onabort = () => fail(transaction.error);
    });
};

const isValidDraft = (draft, userId, attemptId) => {
    if (
        !draft ||
        !hasOnlyKeys(draft, [
            'key',
            'userId',
            'attemptId',
            'sessionId',
            'questionId',
            'questionType',
            'sessionStartedAt',
            'draftId',
            'sequence',
            'revision',
            'answer',
            'schemaVersion',
            'updatedAt',
        ]) ||
        draft.schemaVersion !== SCHEMA_VERSION ||
        draft.userId !== userId ||
        draft.attemptId !== attemptId ||
        typeof draft.sessionId !== 'string' ||
        typeof draft.questionId !== 'string' ||
        typeof draft.questionType !== 'string' ||
        !Number.isInteger(draft.sequence) ||
        draft.sequence < 1 ||
        !Number.isInteger(draft.revision) ||
        draft.revision < 1 ||
        (draft.draftId !== undefined && typeof draft.draftId !== 'string') ||
        !Number.isFinite(draft.updatedAt) ||
        !draft.answer ||
        typeof draft.answer !== 'object' ||
        (draft.sessionStartedAt !== null && typeof draft.sessionStartedAt !== 'string')
    ) {
        return false;
    }

    if (draft.questionType === 'MULTIPLE_SELECT') {
        return hasOnlyKeys(draft.answer, ['selectedOptionIds']) &&
            Array.isArray(draft.answer.selectedOptionIds) &&
            draft.answer.selectedOptionIds.every((optionId) => typeof optionId === 'string');
    }
    if (draft.questionType === 'SHORT_ANSWER') {
        return hasOnlyKeys(draft.answer, ['freeText']) && typeof draft.answer.freeText === 'string';
    }
    return draft.questionType === 'SINGLE_CHOICE' &&
        hasOnlyKeys(draft.answer, ['selectedOptionId']) &&
        (draft.answer.selectedOptionId === null || typeof draft.answer.selectedOptionId === 'string');
};

export const saveMockExamDraft = async (draft) => {
    if (!draft?.userId || !draft?.attemptId || !draft?.questionId) {
        throw new Error('A user, attempt, and question are required to persist an answer draft.');
    }

    const record = {
        ...draft,
        key: createDraftKey(draft.userId, draft.attemptId, draft.questionId),
        schemaVersion: SCHEMA_VERSION,
        updatedAt: Number.isFinite(draft.updatedAt) ? draft.updatedAt : Date.now(),
    };
    if (!isValidDraft(record, record.userId, record.attemptId)) {
        throw new Error('The answer draft does not match the supported storage schema.');
    }

    await runTransaction('readwrite', (store, setResult, fail) => {
        const getRequest = store.get(record.key);
        getRequest.onsuccess = () => {
            const existing = getRequest.result;
            if (existing && existing.updatedAt > record.updatedAt) {
                setResult(false);
                return;
            }
            const putRequest = store.put(record);
            putRequest.onsuccess = () => setResult(true);
            putRequest.onerror = () => fail(putRequest.error);
        };
        getRequest.onerror = () => fail(getRequest.error);
    });
};

export const getMockExamDrafts = async (userId, attemptId) => {
    if (!userId || !attemptId) return { drafts: [], discardedCount: 0 };

    const records = await runTransaction('readonly', (store, setResult, fail) => {
        const request = store.index(USER_ATTEMPT_INDEX).getAll([userId, attemptId]);
        request.onsuccess = () => setResult(request.result || []);
        request.onerror = () => fail(request.error);
    });

    const drafts = [];
    const invalidKeys = [];
    records.forEach((record) => {
        if (isValidDraft(record, userId, attemptId)) {
            drafts.push({ ...record, draftId: getDraftId(record) });
        }
        else if (typeof record?.key === 'string') invalidKeys.push(record.key);
    });

    if (invalidKeys.length) {
        await runTransaction('readwrite', (store, setResult, fail) => {
            let remaining = invalidKeys.length;
            invalidKeys.forEach((key) => {
                const request = store.delete(key);
                request.onsuccess = () => {
                    remaining -= 1;
                    if (remaining === 0) setResult(true);
                };
                request.onerror = () => fail(request.error);
            });
        });
    }

    return { drafts, discardedCount: invalidKeys.length };
};

export const deleteMockExamDraft = async ({ userId, attemptId, questionId, revision, draftId }) => {
    const key = createDraftKey(userId, attemptId, questionId);
    await runTransaction('readwrite', (store, setResult, fail) => {
        const getRequest = store.get(key);
        getRequest.onsuccess = () => {
            const current = getRequest.result;
            const matchesDraft =
                !draftId || getDraftId(current || {}) === draftId;
            if (
                current &&
                matchesDraft &&
                (!Number.isInteger(revision) || current.revision <= revision)
            ) {
                const deleteRequest = store.delete(key);
                deleteRequest.onsuccess = () => setResult(true);
                deleteRequest.onerror = () => fail(deleteRequest.error);
            } else {
                setResult(false);
            }
        };
        getRequest.onerror = () => fail(getRequest.error);
    });
};

export const deleteMockExamSessionDrafts = async (userId, attemptId, sessionId) => {
    const { drafts } = await getMockExamDrafts(userId, attemptId);
    await Promise.all(
        drafts
            .filter((draft) => draft.sessionId === sessionId)
            .map((draft) =>
                deleteMockExamDraft({
                    userId,
                    attemptId,
                    questionId: draft.questionId,
                    revision: draft.revision,
                    draftId: draft.draftId,
                }),
            ),
    );
};
