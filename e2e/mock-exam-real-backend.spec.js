import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { expect, test } from '@playwright/test';
import {
    createAttemptAndStartSession,
    createTestPrisma,
    E2E_EXAMS,
    E2E_USERS,
    loginViaUi,
    logoutViaUi,
    paceForThrottler,
    readIndexedDbDrafts,
    trackApiRequests,
    verifyBackendPointsToTestDb,
} from './helpers/localTestEnv.js';

const EVIDENCE_DIR = path.resolve(process.cwd(), 'test-results/evidence');
fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

test.describe.serial('Phase 3.6.7.8 Mock Exam Real-Backend Browser E2E', () => {
    let prisma;

    test.beforeAll(async () => {
        await verifyBackendPointsToTestDb();
        prisma = createTestPrisma();
    });

    test.beforeEach(() => {
        test.setTimeout(90_000);
    });

    test.afterAll(async () => {
        await prisma?.$disconnect();
    });

    test('Test A - Authentication & Account Isolation', async ({ browser }) => {
        await paceForThrottler();
        const context = await browser.newContext();
        trackApiRequests(context);
        const page = await context.newPage();
        const apiTrace = [];
        page.on('response', (res) => {
            if (res.url().includes('/api/v1/jlpt/mock-exams')) {
                apiTrace.push({
                    method: res.request().method(),
                    url: res.url().replace(/^https?:\/\/[^/]+/, ''),
                    status: res.status(),
                });
            }
        });

        try {
            await loginViaUi(page, E2E_USERS.A);
            const { attemptId, sessionId } = await createAttemptAndStartSession(
                page,
                E2E_EXAMS.TEST_A.id,
            );

            const [saveRes] = await Promise.all([
                page.waitForResponse(
                    (res) =>
                        res.url().includes(`/attempts/${attemptId}/answers`) &&
                        res.request().method() === 'PUT',
                ),
                page.getByRole('button', { name: /まど/ }).click(),
            ]);
            expect(saveRes.status()).toBe(200);
            await expect(page.getByText('Đã lưu', { exact: true }).first()).toBeVisible();

            const attemptPrepareUrl = `/thi-thu-JLPT/mock-test/${E2E_EXAMS.TEST_A.id}/attempts/${attemptId}/prepare`;
            const attemptTakeUrl = `/thi-thu-JLPT/mock-test/${E2E_EXAMS.TEST_A.id}/attempts/${attemptId}/take/${sessionId}`;

            await logoutViaUi(page);
            await loginViaUi(page, E2E_USERS.B);

            const unauthorizedPutRequests = [];
            page.on('request', (req) => {
                if (
                    req.method() === 'PUT' &&
                    req.url().includes(`/attempts/${attemptId}/answers`)
                ) {
                    unauthorizedPutRequests.push(req.url());
                }
            });

            // User B visits User A's Attempt prepare page
            const prepareBlockedResPromise = page.waitForResponse(
                (res) =>
                    res.url().includes(`/api/v1/jlpt/mock-exams/${E2E_EXAMS.TEST_A.id}/attempts/${attemptId}`) &&
                    res.request().method() === 'GET',
            );
            await page.goto(attemptPrepareUrl);
            const prepareBlockedRes = await prepareBlockedResPromise;
            expect(prepareBlockedRes.status()).toBe(404);
            await expect(page.getByText('Không tìm thấy lượt thi của User.')).toBeVisible();
            await expect(page.getByText('Local E2E Language Knowledge')).toHaveCount(0);

            // User B visits User A's Session take page
            const sessionBlockedResPromise = page.waitForResponse(
                (res) =>
                    res.url().includes(
                        `/api/v1/jlpt/mock-exams/${E2E_EXAMS.TEST_A.id}/attempts/${attemptId}/sessions/${sessionId}`,
                    ) && res.request().method() === 'GET',
            );
            await page.goto(attemptTakeUrl);
            const sessionBlockedRes = await sessionBlockedResPromise;
            expect(sessionBlockedRes.status()).toBe(404);
            await expect(page.getByText('Không tìm thấy phiên thi.')).toBeVisible();
            await expect(page.getByText('（ ）を あけて ください。')).toHaveCount(0);
            expect(unauthorizedPutRequests).toEqual([]);

            // User B also cannot read User A's draft or directly PUT autosave to A's attempt
            const userBDrafts = await readIndexedDbDrafts(page);
            expect(
                userBDrafts.filter((d) => d.userId === E2E_USERS.A.id),
            ).toEqual([]);

            const forgedPut = await page.evaluate(
                async ({ examId, attemptId: targetAttemptId, sessionId: targetSessionId, q1Id, optId }) => {
                    const csrfRes = await fetch('http://localhost:3001/api/v1/auth/csrf', {
                        credentials: 'include',
                    });
                    const csrfJson = await csrfRes.json();
                    const csrfToken = csrfJson?.data?.csrfToken || csrfJson?.csrfToken;
                    const putRes = await fetch(
                        `http://localhost:3001/api/v1/jlpt/mock-exams/${examId}/attempts/${targetAttemptId}/answers`,
                        {
                            method: 'PUT',
                            credentials: 'include',
                            headers: {
                                'Content-Type': 'application/json',
                                'X-CSRF-Token': csrfToken,
                            },
                            body: JSON.stringify({
                                sessionId: targetSessionId,
                                questionId: q1Id,
                                sequence: 99,
                                selectedOptionId: optId,
                            }),
                        },
                    );
                    return { status: putRes.status, body: await putRes.json() };
                },
                {
                    examId: E2E_EXAMS.TEST_A.id,
                    attemptId,
                    sessionId,
                    q1Id: E2E_EXAMS.TEST_A.q1Id,
                    optId: E2E_EXAMS.TEST_A.q1Opt1Id,
                },
            );
            expect(forgedPut.status).toBe(404);

            const dbAnswer = await prisma.jlptMockExamAttemptAnswer.findUnique({
                where: {
                    attemptId_questionId: { attemptId, questionId: E2E_EXAMS.TEST_A.q1Id },
                },
            });
            expect(dbAnswer?.sequence).toBe(1);
            expect(dbAnswer?.selectedOptionId).toBe(E2E_EXAMS.TEST_A.q1Opt1Id);

            await page.screenshot({
                path: path.join(EVIDENCE_DIR, 'test-a-account-isolation.png'),
                fullPage: true,
            });
            console.log('[Test A API Trace]', JSON.stringify(apiTrace));
        } finally {
            await context.close();
        }
    });

    test('Test B - Persisted Pending Draft (Offline -> IndexedDB -> Reconnect -> Backend & Cleanup)', async ({
        browser,
    }) => {
        await paceForThrottler();
        const context = await browser.newContext();
        trackApiRequests(context);
        const page = await context.newPage();
        const putResponses = [];
        page.on('response', async (res) => {
            if (res.url().includes('/answers') && res.request().method() === 'PUT') {
                let body = null;
                try {
                    body = await res.json();
                } catch {
                    body = null;
                }
                putResponses.push({ status: res.status(), data: body?.data || body });
            }
        });

        try {
            await loginViaUi(page, E2E_USERS.A);
            const { attemptId } = await createAttemptAndStartSession(page, E2E_EXAMS.TEST_B.id);

            await context.setOffline(true);
            await page.evaluate(() => window.dispatchEvent(new Event('offline')));
            await expect(page.getByText(/Mất kết nối\./)).toBeVisible();

            // Q1: SINGLE_CHOICE
            await page.getByRole('button', { name: /ドア/ }).click();
            await expect(page.getByText('Chưa lưu', { exact: true }).first()).toBeVisible();
            await expect(page.getByText('Đã lưu', { exact: true })).toHaveCount(0);

            // Q2: MULTIPLE_SELECT (2 clicks -> sequence 2)
            await page.getByRole('button', { name: 'Tiếp theo' }).click();
            await page.getByRole('button', { name: /まど/ }).click();
            await page.getByRole('button', { name: /ドア/ }).click();

            // Q3: SHORT_ANSWER
            await page.getByRole('button', { name: 'Tiếp theo' }).click();
            await page.getByLabel('Câu trả lời câu 3').fill('まど');

            // Verify IndexedDB has all 3 pending drafts while offline and Backend has 0 answers
            await expect
                .poll(async () => {
                    const drafts = await readIndexedDbDrafts(page);
                    return drafts.filter(
                        (d) => d.userId === E2E_USERS.A.id && d.attemptId === attemptId,
                    ).length;
                })
                .toBe(3);

            const offlineDrafts = (await readIndexedDbDrafts(page)).filter(
                (d) => d.userId === E2E_USERS.A.id && d.attemptId === attemptId,
            );
            const q1Draft = offlineDrafts.find((d) => d.questionId === E2E_EXAMS.TEST_B.q1Id);
            const q2Draft = offlineDrafts.find((d) => d.questionId === E2E_EXAMS.TEST_B.q2Id);
            const q3Draft = offlineDrafts.find((d) => d.questionId === E2E_EXAMS.TEST_B.q3Id);
            expect(q1Draft?.sequence).toBe(1);
            expect(q1Draft?.answer).toEqual({ selectedOptionId: E2E_EXAMS.TEST_B.q1Opt2Id });
            expect(q2Draft?.sequence).toBe(2);
            expect(q2Draft?.answer).toEqual({
                selectedOptionIds: [E2E_EXAMS.TEST_B.q2Opt1Id, E2E_EXAMS.TEST_B.q2Opt2Id].sort(),
            });
            expect(q3Draft?.sequence).toBe(1);
            expect(q3Draft?.answer).toEqual({ freeText: 'まど' });

            const dbBeforeReconnect = await prisma.jlptMockExamAttemptAnswer.count({
                where: { attemptId },
            });
            expect(dbBeforeReconnect).toBe(0);

            await page.screenshot({
                path: path.join(EVIDENCE_DIR, 'test-b-offline-pending-draft.png'),
                fullPage: true,
            });

            // Reconnect and verify sync + Backend persistence + IndexedDB cleanup
            await context.setOffline(false);
            await page.evaluate(() => window.dispatchEvent(new Event('online')));

            await expect(page.getByText(/Đã lưu: 3/)).toBeVisible({ timeout: 15000 });
            await expect
                .poll(async () => {
                    const drafts = await readIndexedDbDrafts(page);
                    return drafts.filter(
                        (d) => d.userId === E2E_USERS.A.id && d.attemptId === attemptId,
                    ).length;
                })
                .toBe(0);

            const dbAnswers = await prisma.jlptMockExamAttemptAnswer.findMany({
                where: { attemptId },
                include: { selectedOptions: { orderBy: { optionId: 'asc' } } },
                orderBy: { questionId: 'asc' },
            });
            expect(dbAnswers).toHaveLength(3);
            const dbQ1 = dbAnswers.find((a) => a.questionId === E2E_EXAMS.TEST_B.q1Id);
            const dbQ2 = dbAnswers.find((a) => a.questionId === E2E_EXAMS.TEST_B.q2Id);
            const dbQ3 = dbAnswers.find((a) => a.questionId === E2E_EXAMS.TEST_B.q3Id);
            expect(dbQ1?.selectedOptionId).toBe(E2E_EXAMS.TEST_B.q1Opt2Id);
            expect(dbQ1?.sequence).toBeGreaterThanOrEqual(1);
            expect(dbQ2?.selectedOptions.map((o) => o.optionId)).toEqual(
                [E2E_EXAMS.TEST_B.q2Opt1Id, E2E_EXAMS.TEST_B.q2Opt2Id].sort(),
            );
            expect(dbQ2?.sequence).toBeGreaterThanOrEqual(2);
            expect(dbQ3?.freeText).toBe('まど');
            expect(dbQ3?.sequence).toBeGreaterThanOrEqual(1);

            await page.screenshot({
                path: path.join(EVIDENCE_DIR, 'test-b-reconnected-saved.png'),
                fullPage: true,
            });
            console.log('[Test B PUT Responses]', JSON.stringify(putResponses));
        } finally {
            await context.close();
        }
    });

    test('Test C - Cross-tab Memory-only Answer blocks Submit and is not shown as SAVED', async ({
        browser,
    }) => {
        await paceForThrottler();
        const context = await browser.newContext();
        trackApiRequests(context);
        const tabA = await context.newPage();

        try {
            await loginViaUi(tabA, E2E_USERS.A);
            const { attemptId } = await createAttemptAndStartSession(
                tabA,
                E2E_EXAMS.TEST_C.id,
            );

            const tabB = await context.newPage();
            await tabB.goto(
                `/thi-thu-JLPT/mock-test/${E2E_EXAMS.TEST_C.id}/attempts/${attemptId}/prepare`,
            );
            await expect(tabB.getByRole('button', { name: 'Nộp toàn bộ bài' })).toBeVisible();

            // Simulate IndexedDB persistence failure AND network autosave failure ONLY in tabA
            // so the answer exists solely in tabA memory (MEMORY_ONLY).
            await tabA.route('**/jlpt/mock-exams/*/attempts/*/answers', (route) =>
                route.abort('failed'),
            );
            await tabA.evaluate(() => {
                const origPut = IDBObjectStore.prototype.put;
                window.__sakaeRestoreIdbPut = () => {
                    IDBObjectStore.prototype.put = origPut;
                };
                IDBObjectStore.prototype.put = function failPut() {
                    throw new DOMException('Simulated storage failure', 'QuotaExceededError');
                };
            });

            await tabA.getByRole('button', { name: /まど/ }).click();

            await expect(
                tabA.getByText(/Không thể lưu đáp án tạm trên thiết bị; đáp án chưa xác nhận chỉ còn trong tab hiện tại\./),
            ).toBeVisible();
            await expect(tabA.getByText('Đã lưu', { exact: true })).toHaveCount(0);

            await expect(
                tabB.getByText(/Tab khác đang giữ đáp án chưa được lưu bền vững/),
            ).toBeVisible({ timeout: 10000 });

            const submitRequests = [];
            tabB.on('request', (req) => {
                if (req.url().includes('/submit') && req.method() === 'POST') {
                    submitRequests.push(req.url());
                }
            });
            tabB.once('dialog', (dialog) => dialog.accept());
            await tabB.getByRole('button', { name: 'Nộp toàn bộ bài' }).click();

            await expect(
                tabB.getByText(/Còn đáp án chưa được xác nhận hoặc không thể đối soát trên toàn bộ Attempt/),
            ).toBeVisible({ timeout: 10000 });
            expect(submitRequests).toEqual([]);

            const resultCount = await prisma.jlptMockExamResult.count({ where: { attemptId } });
            const attemptRow = await prisma.jlptMockExamAttempt.findUnique({
                where: { id: attemptId },
                select: { status: true },
            });
            expect(resultCount).toBe(0);
            expect(attemptRow?.status).toBe('IN_PROGRESS');

            await tabA.screenshot({
                path: path.join(EVIDENCE_DIR, 'test-c-tab-a-memory-only.png'),
                fullPage: true,
            });
            await tabB.screenshot({
                path: path.join(EVIDENCE_DIR, 'test-c-tab-b-submit-blocked.png'),
                fullPage: true,
            });
        } finally {
            await context.close();
        }
    });

    test('Test D - Concurrent Submit produces single Result, same Result ID, reload works, no autosave after COMPLETED', async ({
        browser,
    }) => {
        await paceForThrottler();
        const ctx1 = await browser.newContext();
        const ctx2 = await browser.newContext();
        trackApiRequests(ctx1);
        trackApiRequests(ctx2);

        const tab1 = await ctx1.newPage();
        const tab2 = await ctx2.newPage();
        const submitTrace = [];

        const attachSubmitLogger = (label, page) => {
            page.on('response', async (res) => {
                if (
                    res.url().includes('/jlpt/mock-exams/') &&
                    (res.url().endsWith('/submit') || res.url().endsWith('/result'))
                ) {
                    let body = null;
                    try {
                        body = await res.json();
                    } catch {
                        body = null;
                    }
                    submitTrace.push({
                        tab: label,
                        method: res.request().method(),
                        url: res.url().replace(/^https?:\/\/[^/]+/, ''),
                        status: res.status(),
                        resultId: body?.data?.id || null,
                    });
                }
            });
        };
        attachSubmitLogger('tab1', tab1);
        attachSubmitLogger('tab2', tab2);

        try {
            await loginViaUi(tab1, E2E_USERS.A);
            await loginViaUi(tab2, E2E_USERS.A);

            const { attemptId, sessionId } = await createAttemptAndStartSession(
                tab1,
                E2E_EXAMS.TEST_D.id,
            );

            // Answer Q1 (SINGLE_CHOICE correct) and Q4 (READING SINGLE_CHOICE correct)
            await Promise.all([
                tab1.waitForResponse(
                    (res) => res.url().includes('/answers') && res.request().method() === 'PUT',
                ),
                tab1.getByRole('button', { name: /まど/ }).click(),
            ]);
            await tab1.getByRole('button', { name: 'Tiếp theo' }).click();
            await tab1.getByRole('button', { name: 'Tiếp theo' }).click();
            await tab1.getByRole('button', { name: 'Tiếp theo' }).click();
            await Promise.all([
                tab1.waitForResponse(
                    (res) => res.url().includes('/answers') && res.request().method() === 'PUT',
                ),
                tab1.getByRole('button', { name: /六時/ }).click(),
            ]);
            await expect(tab1.getByText(/Đã lưu: 2/)).toBeVisible();

            // Keep a taking tab open to test post-completion lock & autosave rejection
            const tabTaking = await ctx1.newPage();
            await tabTaking.goto(
                `/thi-thu-JLPT/mock-test/${E2E_EXAMS.TEST_D.id}/attempts/${attemptId}/take/${sessionId}`,
            );
            await expect(tabTaking.getByRole('button', { name: 'Nộp phiên' })).toBeVisible();

            const prepareUrl = `/thi-thu-JLPT/mock-test/${E2E_EXAMS.TEST_D.id}/attempts/${attemptId}/prepare`;
            await Promise.all([tab1.goto(prepareUrl), tab2.goto(prepareUrl)]);
            await Promise.all([
                expect(tab1.getByRole('button', { name: 'Nộp toàn bộ bài' })).toBeVisible(),
                expect(tab2.getByRole('button', { name: 'Nộp toàn bộ bài' })).toBeVisible(),
            ]);

            tab1.once('dialog', (dialog) => dialog.accept());
            tab2.once('dialog', (dialog) => dialog.accept());

            await Promise.all([
                tab1.getByRole('button', { name: 'Nộp toàn bộ bài' }).click(),
                tab2.getByRole('button', { name: 'Nộp toàn bộ bài' }).click(),
            ]);

            await Promise.all([
                tab1.waitForURL(new RegExp(`/attempts/${attemptId}/result`), { timeout: 20000 }),
                tab2.waitForURL(new RegExp(`/attempts/${attemptId}/result`), { timeout: 20000 }),
            ]);
            await Promise.all([
                expect(tab1.getByText('Kết quả JLPT Mock Exam')).toBeVisible(),
                expect(tab2.getByText('Kết quả JLPT Mock Exam')).toBeVisible(),
            ]);

            const tab1Ids = submitTrace.filter((t) => t.tab === 'tab1' && t.resultId).map((t) => t.resultId);
            const tab2Ids = submitTrace.filter((t) => t.tab === 'tab2' && t.resultId).map((t) => t.resultId);
            expect(tab1Ids.length).toBeGreaterThanOrEqual(1);
            expect(tab2Ids.length).toBeGreaterThanOrEqual(1);
            const expectedResultId = tab1Ids[0];
            expect(tab2Ids[0]).toBe(expectedResultId);

            // Verify PostgreSQL has exactly 1 Result with matching ID
            const dbResults = await prisma.jlptMockExamResult.findMany({
                where: { attemptId },
                include: { sections: true },
            });
            expect(dbResults).toHaveLength(1);
            expect(dbResults[0].id).toBe(expectedResultId);

            // Reload & reopen Result on both tabs
            await tab1.reload();
            await expect(tab1.getByText('Kết quả JLPT Mock Exam')).toBeVisible();
            await tab2.goto(
                `/thi-thu-JLPT/mock-test/${E2E_EXAMS.TEST_D.id}/attempts/${attemptId}/result`,
            );
            await expect(tab2.getByText('Kết quả JLPT Mock Exam')).toBeVisible();

            // Verify taking tab locks editing and no autosave succeeds after COMPLETED
            await tabTaking.reload();
            await expect(
                tabTaking.getByText('Attempt đã hoàn thành; không thể chỉnh sửa phiên thi.'),
            ).toBeVisible();
            const postCompleteAutosave = await tabTaking.evaluate(
                async ({ examId, attemptId: id, sessionId: sId, q1Id }) => {
                    const csrfRes = await fetch('http://localhost:3001/api/v1/auth/csrf', {
                        credentials: 'include',
                    });
                    const csrfJson = await csrfRes.json();
                    const csrfToken = csrfJson?.data?.csrfToken || csrfJson?.csrfToken;
                    const putRes = await fetch(
                        `http://localhost:3001/api/v1/jlpt/mock-exams/${examId}/attempts/${id}/answers`,
                        {
                            method: 'PUT',
                            credentials: 'include',
                            headers: {
                                'Content-Type': 'application/json',
                                'X-CSRF-Token': csrfToken,
                            },
                            body: JSON.stringify({
                                sessionId: sId,
                                questionId: q1Id,
                                sequence: 50,
                                selectedOptionId: null,
                            }),
                        },
                    );
                    return { status: putRes.status, body: await putRes.json() };
                },
                {
                    examId: E2E_EXAMS.TEST_D.id,
                    attemptId,
                    sessionId,
                    q1Id: E2E_EXAMS.TEST_D.q1Id,
                },
            );
            expect(postCompleteAutosave.status).toBe(409);

            await tab1.screenshot({
                path: path.join(EVIDENCE_DIR, 'test-d-concurrent-submit-result.png'),
                fullPage: true,
            });
            console.log(
                '[Test D Submit Trace]',
                JSON.stringify({ expectedResultId, dbResultCount: dbResults.length, submitTrace, postCompleteAutosave }),
            );
        } finally {
            await ctx1.close();
            await ctx2.close();
        }
    });

    test('Test E - Cross-tab Stale Answer rejects older sequence and converges both tabs to Backend', async ({
        browser,
    }) => {
        await paceForThrottler();
        const context = await browser.newContext();
        trackApiRequests(context);
        const tabA = await context.newPage();
        const tabB = await context.newPage();
        const events = [];

        const attachAnswerLogger = (label, page) => {
            page.on('response', async (res) => {
                if (res.url().includes('/answers') && res.request().method() === 'PUT') {
                    let body = null;
                    try {
                        body = await res.json();
                    } catch {
                        body = null;
                    }
                    events.push({
                        tab: label,
                        status: res.status(),
                        reqBody: res.request().postDataJSON(),
                        resBody: body,
                    });
                }
            });
        };
        attachAnswerLogger('tabA', tabA);
        attachAnswerLogger('tabB', tabB);

        try {
            await loginViaUi(tabA, E2E_USERS.A);
            const { attemptId, sessionId } = await createAttemptAndStartSession(
                tabA,
                E2E_EXAMS.TEST_E.id,
            );
            await tabB.goto(
                `/thi-thu-JLPT/mock-test/${E2E_EXAMS.TEST_E.id}/attempts/${attemptId}/take/${sessionId}`,
            );
            await expect(tabB.getByRole('button', { name: 'Nộp phiên' })).toBeVisible();

            // Hold tabA's first PUT (seq 1) in flight so tabB sends seq 1 & seq 2 FIRST
            let releaseStalePut;
            const stalePutHeld = new Promise((resolve) => {
                releaseStalePut = resolve;
            });
            let firstPutIntercepted = false;
            let notifyFirstPutIntercepted;
            const firstPutWaiter = new Promise((resolve) => {
                notifyFirstPutIntercepted = resolve;
            });

            await tabA.route('**/jlpt/mock-exams/*/attempts/*/answers', async (route) => {
                const req = route.request();
                if (!firstPutIntercepted && req.method() === 'PUT') {
                    firstPutIntercepted = true;
                    notifyFirstPutIntercepted(req.postDataJSON());
                    await stalePutHeld;
                }
                await route.continue();
            });

            // 1. Tab A clicks ドア (seq 1) -> held in flight
            await tabA.getByRole('button', { name: /ドア/ }).click();
            const interceptedReq = await firstPutWaiter;
            expect(interceptedReq.sequence).toBe(1);

            // 2. Tab B clicks つくえ (seq 1) then いす (seq 2) -> both land at Backend FIRST
            await Promise.all([
                tabB.waitForResponse(
                    (res) => res.url().includes('/answers') && res.request().method() === 'PUT',
                ),
                tabB.getByRole('button', { name: /つくえ/ }).click(),
            ]);
            await Promise.all([
                tabB.waitForResponse(
                    (res) => res.url().includes('/answers') && res.request().method() === 'PUT',
                ),
                tabB.getByRole('button', { name: /いす/ }).click(),
            ]);
            await expect(tabB.getByText('Đã lưu', { exact: true }).first()).toBeVisible();

            // Confirm Backend holds sequence 2 (いす) right before stale sequence 1 is released
            const midDb = await prisma.jlptMockExamAttemptAnswer.findUnique({
                where: {
                    attemptId_questionId: { attemptId, questionId: E2E_EXAMS.TEST_E.q1Id },
                },
            });
            expect(midDb?.sequence).toBe(2);
            expect(midDb?.selectedOptionId).toBe(E2E_EXAMS.TEST_E.q1Opt4Id);

            // 3. Release Tab A's stale sequence 1 -> Backend rejects with 409 STALE_ANSWER_SEQUENCE
            // and Tab A's manager reconciles to sequence 3 (keeping Tab A's latest intent ドア),
            // or if Tab A had no newer local change it converges to Backend.
            const stale409Promise = tabA.waitForResponse(
                (res) =>
                    res.url().includes('/answers') &&
                    res.request().method() === 'PUT' &&
                    res.status() === 409,
            );
            const reconciled200Promise = tabA.waitForResponse(
                (res) =>
                    res.url().includes('/answers') &&
                    res.request().method() === 'PUT' &&
                    res.status() === 200,
            );
            releaseStalePut();
            const stale409Res = await stale409Promise;
            const stale409Json = await stale409Res.json();
            expect(stale409Json?.errors?.code).toBe('STALE_ANSWER_SEQUENCE');
            expect(stale409Json?.errors?.currentSequence).toBe(2);

            const reconciled200Res = await reconciled200Promise;
            const reconciled200Json = await reconciled200Res.json();
            expect(reconciled200Json?.data?.sequence).toBe(3);

            // Wait for Tab A SAVED, then sync Tab B so both tabs converge to Backend state
            await expect(tabA.getByText('Đã lưu', { exact: true }).first()).toBeVisible();
            await tabB.reload();
            await expect(tabB.getByRole('button', { name: 'Nộp phiên' })).toBeVisible();
            await expect(tabB.getByText('Đã lưu', { exact: true }).first()).toBeVisible();

            const finalDb = await prisma.jlptMockExamAttemptAnswer.findUnique({
                where: {
                    attemptId_questionId: { attemptId, questionId: E2E_EXAMS.TEST_E.q1Id },
                },
            });
            expect(finalDb?.sequence).toBe(3);
            expect(finalDb?.selectedOptionId).toBe(E2E_EXAMS.TEST_E.q1Opt2Id);

            const tabASelected = await tabA
                .locator('button[aria-pressed="true"]')
                .filter({ hasText: /ドア/ })
                .count();
            const tabBSelected = await tabB
                .locator('button[aria-pressed="true"]')
                .filter({ hasText: /ドア/ })
                .count();
            expect(tabASelected).toBe(1);
            expect(tabBSelected).toBe(1);

            await tabA.screenshot({
                path: path.join(EVIDENCE_DIR, 'test-e-stale-sequence-converged.png'),
                fullPage: true,
            });
            console.log('[Test E Sequence Events]', JSON.stringify(events));
        } finally {
            await context.close();
        }
    });
});
