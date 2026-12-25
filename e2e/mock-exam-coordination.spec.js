import { expect, test } from '@playwright/test';

const coordinatorModule =
    '/src/features/jlpt-test/mock-exam/mockExamCrossTabCoordinator.js';

async function openTab(page) {
    await page.goto('/e2e/fixtures/browser-origin.html');
}

async function createCoordinator(
    page,
    { userId, attemptId, tabId, useBroadcastChannel = true, storage = true },
) {
    await page.evaluate(
        async ({ modulePath, userId, attemptId, tabId, useBroadcastChannel, storage }) => {
            const { MockExamCrossTabCoordinator } = await import(modulePath);
            window.coordinationTest = new MockExamCrossTabCoordinator({
                userId,
                attemptId,
                tabId,
                BroadcastChannelImpl: useBroadcastChannel ? window.BroadcastChannel : null,
                storage: storage ? window.localStorage : null,
            });
        },
        { modulePath: coordinatorModule, userId, attemptId, tabId, useBroadcastChannel, storage },
    );
}

async function closeCoordinator(page) {
    await page.evaluate(() => window.coordinationTest?.close());
}

test('BroadcastChannel shares memory-only metadata and blocks coordinator submit', async ({ browser }) => {
    const context = await browser.newContext();
    const tabA = await context.newPage();
    const tabB = await context.newPage();
    const scope = `playwright-${Date.now()}`;

    try {
        await Promise.all([openTab(tabA), openTab(tabB)]);
        await Promise.all([
            createCoordinator(tabA, { userId: 'test-user', attemptId: scope, tabId: 'tab-a' }),
            createCoordinator(tabB, { userId: 'test-user', attemptId: scope, tabId: 'tab-b' }),
        ]);

        await tabA.evaluate(() =>
            window.coordinationTest.publish('MEMORY_ONLY', {
                sessionId: 'test-session',
                questionId: 'test-question',
                sequence: 1,
                revision: 1,
            }),
        );

        await expect
            .poll(() =>
                tabB.evaluate(() =>
                    window.coordinationTest
                        .getStatus()
                        .memoryOnly.some((answer) => answer.tabId === 'tab-a'),
                ),
            )
            .toBe(true);
        await expect(
            tabB.evaluate(() => window.coordinationTest.waitForSubmitClear(100)),
        ).resolves.toBe(false);
    } finally {
        await Promise.all([closeCoordinator(tabA), closeCoordinator(tabB)]);
        await context.close();
    }
});

test('localStorage shares memory-only metadata when BroadcastChannel is unavailable', async ({ browser }) => {
    const context = await browser.newContext();
    const tabA = await context.newPage();
    const tabB = await context.newPage();
    const scope = `playwright-fallback-${Date.now()}`;

    try {
        await Promise.all([openTab(tabA), openTab(tabB)]);
        await Promise.all([
            createCoordinator(tabA, {
                userId: 'test-user',
                attemptId: scope,
                tabId: 'fallback-a',
                useBroadcastChannel: false,
            }),
            createCoordinator(tabB, {
                userId: 'test-user',
                attemptId: scope,
                tabId: 'fallback-b',
                useBroadcastChannel: false,
            }),
        ]);

        await tabA.evaluate(() =>
            window.coordinationTest.publish('MEMORY_ONLY', {
                sessionId: 'test-session',
                questionId: 'test-question',
                sequence: 2,
                revision: 1,
            }),
        );

        await expect
            .poll(() =>
                tabB.evaluate(() =>
                    window.coordinationTest
                        .getStatus()
                        .memoryOnly.some((answer) => answer.tabId === 'fallback-a'),
                ),
            )
            .toBe(true);
        await expect(
            tabB.evaluate(() => window.coordinationTest.waitForSubmitClear(100)),
        ).resolves.toBe(false);
    } finally {
        await Promise.all([closeCoordinator(tabA), closeCoordinator(tabB)]);
        await context.close();
    }
});

test('user scopes are isolated and missing shared storage fails closed', async ({ browser }) => {
    const context = await browser.newContext();
    const tabA = await context.newPage();
    const tabB = await context.newPage();
    const scope = `playwright-isolation-${Date.now()}`;

    try {
        await Promise.all([openTab(tabA), openTab(tabB)]);
        await Promise.all([
            createCoordinator(tabA, { userId: 'user-a', attemptId: scope, tabId: 'user-a-tab' }),
            createCoordinator(tabB, { userId: 'user-b', attemptId: scope, tabId: 'user-b-tab' }),
        ]);

        await tabA.evaluate(() =>
            window.coordinationTest.publish('MEMORY_ONLY', {
                sessionId: 'test-session',
                questionId: 'test-question',
                sequence: 1,
                revision: 1,
            }),
        );

        await expect
            .poll(() => tabB.evaluate(() => window.coordinationTest.getStatus().remoteQuestions.length))
            .toBe(0);

        await closeCoordinator(tabB);
        await createCoordinator(tabB, {
            userId: 'user-b',
            attemptId: scope,
            tabId: 'no-storage-tab',
            useBroadcastChannel: false,
            storage: false,
        });
        await expect(
            tabB.evaluate(() => window.coordinationTest.waitForSubmitClear(100)),
        ).resolves.toBe(false);
    } finally {
        await Promise.all([closeCoordinator(tabA), closeCoordinator(tabB)]);
        await context.close();
    }
});
