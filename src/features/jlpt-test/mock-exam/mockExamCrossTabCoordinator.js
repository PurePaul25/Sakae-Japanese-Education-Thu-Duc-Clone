const SNAPSHOT_VERSION = 1;
const COORDINATION_PREFIX = 'sakae-mock-exam-coordination';
const TAB_STALE_AFTER_MS = 15000;
const EVENT_TYPES = new Set([
    'ANSWER_CHANGED',
    'ANSWER_PERSISTED',
    'AUTOSAVE_STARTED',
    'AUTOSAVE_CONFIRMED',
    'AUTOSAVE_FAILED',
    'MEMORY_ONLY',
    'SESSION_LOCKED',
    'SESSION_UNLOCKED',
    'ATTEMPT_SUBMITTING',
    'ATTEMPT_SUBMIT_RELEASED',
    'ATTEMPT_COMPLETED',
]);
const UNSAFE_PHASES = new Set(['PERSISTING', 'IN_FLIGHT', 'MEMORY_ONLY']);
const hasLiveAutosave = (status) =>
    status.inProgress.some(
        (state) =>
            !(
                state.inactive &&
                state.phase === 'IN_FLIGHT' &&
                state.persisted
            ),
    );

const createId = () =>
    globalThis.crypto?.randomUUID?.() ||
    `${Date.now()}-${Math.random().toString(36).slice(2)}`;

const getStorage = () => {
    try {
        return globalThis.localStorage || null;
    } catch {
        return null;
    }
};

const makeScope = (userId, attemptId) =>
    `${COORDINATION_PREFIX}:${encodeURIComponent(userId)}:${encodeURIComponent(attemptId)}:`;

const isValidQuestionState = (state) =>
    state &&
    typeof state.sessionId === 'string' &&
    typeof state.questionId === 'string' &&
    Number.isInteger(state.revision) &&
    Number.isInteger(state.version) &&
    typeof state.phase === 'string' &&
    typeof state.persisted === 'boolean';

export class MockExamCrossTabCoordinator {
    constructor({
        userId,
        attemptId,
        onChange = () => {},
        storage = getStorage(),
        BroadcastChannelImpl = globalThis.BroadcastChannel,
        tabId = createId(),
    }) {
        this.userId = userId;
        this.attemptId = attemptId;
        this.onChange = onChange;
        this.storage = storage;
        this.tabId = tabId;
        this.scope = makeScope(userId, attemptId);
        this.storageKey = `${this.scope}${tabId}`;
        this.version = 0;
        this.questions = new Map();
        this.lockedSessions = new Map();
        this.completedVersion = 0;
        this.submissionVersion = 0;
        this.submitting = false;
        this.remoteTabs = new Map();
        this.closed = false;
        this.lastSeenAt = Date.now();
        this.channel = null;
        this.handleStorage = (event) => {
            if (event.key && event.key.startsWith(this.scope)) {
                this.refreshRemoteTabs();
                this.onChange(this.getStatus());
            }
        };
        this.handleMessage = (event) => {
            this.applyEvent(event.data, false);
        };

        if (typeof BroadcastChannelImpl === 'function') {
            try {
                this.channel = new BroadcastChannelImpl(this.scope);
                this.channel.addEventListener('message', this.handleMessage);
            } catch {
                this.channel = null;
            }
        }

        globalThis.addEventListener?.('storage', this.handleStorage);
        this.heartbeat = setInterval(() => {
            this.lastSeenAt = Date.now();
            this.writeSnapshot();
            this.onChange(this.getStatus());
        }, 3000);
        this.refreshRemoteTabs();
        this.writeSnapshot();
        this.onChange(this.getStatus());
    }

    publish(type, details = {}) {
        if (this.closed || !EVENT_TYPES.has(type)) return null;
        this.lastSeenAt = Date.now();
        const event = {
            eventId: createId(),
            type,
            userId: this.userId,
            attemptId: this.attemptId,
            sessionId: details.sessionId,
            questionId: details.questionId,
            sequence: Number.isInteger(details.sequence) ? details.sequence : undefined,
            revision: Number.isInteger(details.revision) ? details.revision : 0,
            timestamp: Date.now(),
            tabId: this.tabId,
            version: ++this.version,
        };
        this.applyEvent(event, true);
        try {
            this.channel?.postMessage(event);
        } catch {
            this.channel = null;
        }
        return event;
    }

    applyEvent(event, isLocal) {
        if (
            !event ||
            event.userId !== this.userId ||
            event.attemptId !== this.attemptId ||
            typeof event.tabId !== 'string' ||
            !Number.isInteger(event.version) ||
            !EVENT_TYPES.has(event.type)
        ) {
            return;
        }

        const tab = this.getTab(event.tabId);
        tab.lastSeenAt = Date.now();
        if (event.type === 'ATTEMPT_COMPLETED') {
            if (event.version > tab.completedVersion) {
                tab.completedVersion = event.version;
                if (event.tabId === this.tabId) this.completedVersion = event.version;
            }
        } else if (
            event.type === 'ATTEMPT_SUBMITTING' ||
            event.type === 'ATTEMPT_SUBMIT_RELEASED'
        ) {
            if (event.version > tab.submissionVersion) {
                tab.submissionVersion = event.version;
                tab.submitting = event.type === 'ATTEMPT_SUBMITTING';
                if (event.tabId === this.tabId) {
                    this.submissionVersion = event.version;
                    this.submitting = tab.submitting;
                }
            }
        } else if (
            (event.type === 'SESSION_LOCKED' || event.type === 'SESSION_UNLOCKED') &&
            typeof event.sessionId === 'string'
        ) {
            const currentState = tab.lockedSessions.get(event.sessionId) || { version: 0 };
            if (event.version > currentState.version) {
                const state = {
                    version: event.version,
                    locked: event.type === 'SESSION_LOCKED',
                };
                tab.lockedSessions.set(event.sessionId, state);
                if (event.tabId === this.tabId) {
                    this.lockedSessions.set(event.sessionId, state);
                }
            }
        } else if (
            typeof event.sessionId === 'string' &&
            typeof event.questionId === 'string'
        ) {
            const key = JSON.stringify([event.sessionId, event.questionId]);
            const current = tab.questions.get(key);
            const isNewRevision = !current || event.revision > current.revision;
            if (
                Number.isInteger(event.revision) &&
                (isNewRevision ||
                    (event.revision === current.revision && event.version > current.version))
            ) {
                const persisted =
                    event.type === 'ANSWER_PERSISTED' ||
                    event.type === 'AUTOSAVE_CONFIRMED' ||
                    (event.type !== 'ANSWER_CHANGED' &&
                        event.type !== 'MEMORY_ONLY' &&
                        !isNewRevision &&
                        Boolean(current?.persisted));
                let phase = current?.phase || 'PERSISTING';
                if (event.type === 'ANSWER_CHANGED') phase = 'PERSISTING';
                if (event.type === 'ANSWER_PERSISTED') phase = 'PERSISTED';
                if (event.type === 'MEMORY_ONLY') phase = 'MEMORY_ONLY';
                if (event.type === 'AUTOSAVE_STARTED') phase = 'IN_FLIGHT';
                if (event.type === 'AUTOSAVE_CONFIRMED') phase = 'CONFIRMED';
                if (event.type === 'AUTOSAVE_FAILED') {
                    phase = persisted ? 'FAILED' : 'MEMORY_ONLY';
                }

                const state = {
                    sessionId: event.sessionId,
                    questionId: event.questionId,
                    revision: event.revision,
                    sequence: event.sequence,
                    version: event.version,
                    phase,
                    persisted,
                };
                tab.questions.set(key, state);
                if (event.tabId === this.tabId) this.questions.set(key, state);
            }
        }

        if (isLocal) this.writeSnapshot();
        this.onChange(this.getStatus());
    }

    getTab(tabId) {
        if (tabId === this.tabId) {
            return {
                questions: this.questions,
                lockedSessions: this.lockedSessions,
                completedVersion: this.completedVersion,
                submissionVersion: this.submissionVersion,
                submitting: this.submitting,
            };
        }
        let tab = this.remoteTabs.get(tabId);
        if (!tab) {
            tab = {
                questions: new Map(),
                lockedSessions: new Map(),
                completedVersion: 0,
                submissionVersion: 0,
                submitting: false,
            };
            this.remoteTabs.set(tabId, tab);
        }
        return tab;
    }

    writeSnapshot() {
        if (!this.storage || this.closed) return;
        const snapshot = {
            schemaVersion: SNAPSHOT_VERSION,
            userId: this.userId,
            attemptId: this.attemptId,
            tabId: this.tabId,
            questions: [...this.questions.values()],
            lockedSessions: [...this.lockedSessions.entries()],
            completedVersion: this.completedVersion,
            submissionVersion: this.submissionVersion,
            submitting: this.submitting,
            lastSeenAt: this.lastSeenAt,
        };
        try {
            this.storage.setItem(this.storageKey, JSON.stringify(snapshot));
        } catch {
            this.storage = null;
        }
    }

    readSnapshot(key) {
        try {
            const snapshot = JSON.parse(this.storage.getItem(key) || 'null');
            if (
                snapshot?.schemaVersion !== SNAPSHOT_VERSION ||
                snapshot.userId !== this.userId ||
                snapshot.attemptId !== this.attemptId ||
                typeof snapshot.tabId !== 'string'
            ) {
                return null;
            }
            const questions = Array.isArray(snapshot.questions)
                ? snapshot.questions.filter(isValidQuestionState)
                : [];
            const lockedSessions = Array.isArray(snapshot.lockedSessions)
                ? snapshot.lockedSessions.filter(
                      ([sessionId, state]) =>
                          typeof sessionId === 'string' &&
                          Number.isInteger(state?.version) &&
                          typeof state.locked === 'boolean',
                  )
                : [];
            return {
                tabId: snapshot.tabId,
                questions,
                lockedSessions,
                completedVersion: Number.isInteger(snapshot.completedVersion)
                    ? snapshot.completedVersion
                    : 0,
                submissionVersion: Number.isInteger(snapshot.submissionVersion)
                    ? snapshot.submissionVersion
                    : 0,
                submitting: snapshot.submitting === true,
                lastSeenAt: Number.isFinite(snapshot.lastSeenAt) ? snapshot.lastSeenAt : 0,
            };
        } catch {
            return null;
        }
    }

    mergeSnapshot(snapshot) {
        if (!snapshot || snapshot.tabId === this.tabId) return;
        const tab = this.getTab(snapshot.tabId);
        for (const question of snapshot.questions) {
            const key = JSON.stringify([question.sessionId, question.questionId]);
            const current = tab.questions.get(key);
            if (!current || question.version > current.version) {
                tab.questions.set(key, question);
            }
        }
        for (const [sessionId, version] of snapshot.lockedSessions) {
            if (version.version > (tab.lockedSessions.get(sessionId)?.version || 0)) {
                tab.lockedSessions.set(sessionId, version);
            }
        }
        tab.completedVersion = Math.max(tab.completedVersion, snapshot.completedVersion);
        if (snapshot.submissionVersion > tab.submissionVersion) {
            tab.submissionVersion = snapshot.submissionVersion;
            tab.submitting = snapshot.submitting;
        }
        tab.lastSeenAt = Math.max(tab.lastSeenAt || 0, snapshot.lastSeenAt);
    }

    refreshRemoteTabs() {
        if (!this.storage) return;
        try {
            for (let index = 0; index < this.storage.length; index += 1) {
                const key = this.storage.key(index);
                if (!key || !key.startsWith(this.scope)) continue;
                this.mergeSnapshot(this.readSnapshot(key));
            }
        } catch {
            this.storage = null;
        }
    }

    getStatus() {
        this.refreshRemoteTabs();
        const remoteQuestions = [];
        const inactiveTabs = new Set();
        const inactiveSubmitters = new Set();
        const lockedSessions = new Set();
        let attemptCompleted = false;
        let attemptSubmitting = false;
        for (const [tabId, tab] of this.remoteTabs) {
            if (tabId === this.tabId) continue;
            attemptCompleted = attemptCompleted || tab.completedVersion > 0;
            attemptSubmitting = attemptSubmitting || tab.submitting;
            const inactive = Date.now() - (tab.lastSeenAt || 0) > TAB_STALE_AFTER_MS;
            if (inactive && tab.submitting) inactiveSubmitters.add(tabId);
            for (const [sessionId, state] of tab.lockedSessions) {
                if (state.locked) lockedSessions.add(sessionId);
            }
            for (const state of tab.questions.values()) {
                if (inactive && state.phase !== 'CONFIRMED') inactiveTabs.add(tabId);
                remoteQuestions.push({ ...state, tabId, inactive });
            }
        }
        return {
            available: Boolean(this.storage),
            attemptCompleted,
            attemptSubmitting,
            lockedSessions: [...lockedSessions],
            memoryOnly: remoteQuestions.filter((state) => state.phase === 'MEMORY_ONLY'),
            inProgress: remoteQuestions.filter((state) =>
                UNSAFE_PHASES.has(state.phase) && state.phase !== 'MEMORY_ONLY',
            ),
            persisted: remoteQuestions.filter((state) =>
                ['PERSISTED', 'FAILED'].includes(state.phase),
            ),
            inactive: [...inactiveTabs],
            inactiveSubmitters: [...inactiveSubmitters],
            remoteQuestions,
        };
    }

    async waitForSubmitClear(timeoutMs = 15000) {
        if (!this.storage) return false;
        const deadline = Date.now() + timeoutMs;
        do {
            const status = this.getStatus();
            if (
                !status.available ||
                status.memoryOnly.length ||
                status.attemptCompleted ||
                status.attemptSubmitting
            ) {
                return false;
            }
            if (!hasLiveAutosave(status)) return true;
            await new Promise((resolve) => setTimeout(resolve, 100));
        } while (Date.now() < deadline);
        const status = this.getStatus();
        return (
            status.available &&
            !status.memoryOnly.length &&
            !status.attemptCompleted &&
            !status.attemptSubmitting &&
            !hasLiveAutosave(status)
        );
    }

    async waitForSessionSubmitClear(sessionId, timeoutMs = 10000) {
        if (!this.storage || !sessionId) return false;
        const deadline = Date.now() + timeoutMs;
        do {
            const status = this.getStatus();
            if (
                !status.available ||
                status.attemptCompleted ||
                status.attemptSubmitting ||
                status.memoryOnly.some((state) => state.sessionId === sessionId) ||
                status.persisted.some((state) => state.sessionId === sessionId) ||
                status.lockedSessions.includes(sessionId)
            ) {
                return false;
            }
            if (!status.inProgress.some((state) => state.sessionId === sessionId)) return true;
            await new Promise((resolve) => setTimeout(resolve, 100));
        } while (Date.now() < deadline);
        return false;
    }

    beginAttemptSubmission() {
        const status = this.getStatus();
        if (
            !status.available ||
            status.attemptCompleted ||
            status.attemptSubmitting
        ) {
            return null;
        }
        const event = this.publish('ATTEMPT_SUBMITTING');
        if (!event) return null;
        let released = false;
        return () => {
            if (released) return;
            released = true;
            this.publish('ATTEMPT_SUBMIT_RELEASED');
        };
    }

    close() {
        if (this.closed) return;
        this.closed = true;
        clearInterval(this.heartbeat);
        const unresolved =
            this.completedVersion > 0 ||
            this.submitting ||
            [...this.lockedSessions.values()].some((state) => state.locked) ||
            [...this.questions.values()].some((state) => state.phase !== 'CONFIRMED');
        if (this.storage && !unresolved) {
            try {
                this.storage.removeItem(this.storageKey);
            } catch {
                this.storage = null;
            }
        }
        globalThis.removeEventListener?.('storage', this.handleStorage);
        this.channel?.removeEventListener('message', this.handleMessage);
        this.channel?.close();
    }
}
