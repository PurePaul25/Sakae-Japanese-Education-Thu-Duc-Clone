import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { expect, test } from '@playwright/test';
import {
    createTestPrisma,
    loginViaUi,
    paceForThrottler,
    requireE2eEnvVar,
    trackApiRequests,
    verifyBackendPointsToTestDb,
} from './helpers/localTestEnv.js';

const EVIDENCE_DIR = path.resolve(process.cwd(), 'test-results/evidence-382');
fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

const P382_USER = {
    id: 'sakae_local_e2e_p382',
    email: 'sakae.local.p382@example.test',
    password: requireE2eEnvVar('E2E_USER_P382_PASSWORD'),
};

const P382_EXAMS = {
    FULL: '8d9f0000-3830-4000-8000-000000000101',
    QUOTA: '8d9f0000-3821-4000-8000-000000000101',
    PARTIAL: '8d9f0000-3832-4000-8000-000000000101',
};

function assertNoAnswerKeyLeak(payload) {
    const raw = JSON.stringify(payload || {});
    expect(raw).not.toContain('"isCorrect"');
    expect(raw).not.toContain('"correctOptionId"');
    expect(raw).not.toContain('"explanation"');
}

async function assertNoHorizontalOverflow(page, label) {
    const metrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
    }));
    expect(
        metrics.scrollWidth,
        `Horizontal overflow on ${label}: scrollWidth=${metrics.scrollWidth} innerWidth=${metrics.innerWidth}`,
    ).toBeLessThanOrEqual(metrics.innerWidth + 1);
}

test.describe.serial('Phase 3.8.2 Final Verification', () => {
    let prisma;

    test.beforeAll(async () => {
        await verifyBackendPointsToTestDb();
        prisma = createTestPrisma();
    });

    test.beforeEach(() => {
        test.setTimeout(120_000);
    });

    test.afterAll(async () => {
        await prisma?.$disconnect();
    });

    test('A - User Full Exam (3 Sections, 180 pts), Reload Recovery, Submit Session & Attempt, Result & History, No Answer Key Leak', async ({
        browser,
    }) => {
        await paceForThrottler();
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        trackApiRequests(context);
        const page = await context.newPage();

        try {
            await loginViaUi(page, P382_USER);

            // 1. Mock Exam List
            await page.goto('/thi-thu-JLPT/mock-test');
            await expect(page.getByText('Chọn đề thi')).toBeVisible();
            await expect(page.getByText('Xem chi tiết').first()).toBeVisible();
            await assertNoHorizontalOverflow(page, 'List-1440');
            await page.screenshot({ path: path.join(EVIDENCE_DIR, 'list-1440.png'), fullPage: true });

            // 2. Detail & Select 3 Sections
            await page.goto(`/thi-thu-JLPT/mock-test/${P382_EXAMS.FULL}`);
            await page.waitForURL(new RegExp(`/thi-thu-JLPT/mock-test/${P382_EXAMS.FULL}`));
            await expect(page.getByText('P382 Language Knowledge')).toBeVisible();
            await expect(page.getByText('P382 Reading')).toBeVisible();
            await expect(page.getByText('P382 Listening')).toBeVisible();

            await page.getByRole('button', { name: /P382 Language Knowledge/i }).click();
            await page.getByRole('button', { name: /P382 Reading/i }).click();
            await page.getByRole('button', { name: /P382 Listening/i }).click();

            // 3. Create Attempt
            const [createRes] = await Promise.all([
                page.waitForResponse(
                    (res) =>
                        res.url().includes(`/jlpt/mock-exams/${P382_EXAMS.FULL}/attempts`) &&
                        res.request().method() === 'POST',
                ),
                page.getByRole('button', { name: 'Tạo lượt thi' }).click(),
            ]);
            expect(createRes.status()).toBe(201);
            const createJson = await createRes.json();
            assertNoAnswerKeyLeak(createJson);
            const attemptId = createJson?.data?.attempt?.id;
            await page.waitForURL(new RegExp(`/attempts/${attemptId}/prepare`));
            await assertNoHorizontalOverflow(page, 'Prepare-1440');
            await page.screenshot({ path: path.join(EVIDENCE_DIR, 'prepare-1440.png'), fullPage: true });

            // 4. Enter Sessions & Start Session (verify no answer key leak on delivery)
            await page.getByRole('button', { name: 'Vào các phiên thi' }).click();
            await page.waitForURL(new RegExp(`/attempts/${attemptId}/take$`));
            const [sessionContentRes] = await Promise.all([
                page.waitForResponse(
                    (res) =>
                        res.url().includes(`/attempts/${attemptId}/sessions/`) &&
                        !res.url().endsWith('/state') &&
                        res.request().method() === 'GET',
                ),
                page.getByRole('button', { name: /Bắt đầu phiên|Mở phiên/i }).click(),
            ]);
            expect(sessionContentRes.status()).toBe(200);
            assertNoAnswerKeyLeak(await sessionContentRes.json());

            await page.waitForURL(new RegExp(`/attempts/${attemptId}/take/`));
            await page.getByText('Đang tải dữ liệu phiên thi...').waitFor({ state: 'hidden' });

            const startBtn = page.getByRole('button', { name: 'Bắt đầu phiên' });
            if (await startBtn.isVisible()) {
                const [startRes] = await Promise.all([
                    page.waitForResponse((res) => res.url().includes('/start') && res.request().method() === 'POST'),
                    startBtn.click(),
                ]);
                expect([200, 201]).toContain(startRes.status());
            }
            await page.getByRole('button', { name: 'Nộp phiên' }).waitFor({ state: 'visible' });

            // 5. Answer SINGLE_CHOICE (Q1)
            const [q1Save] = await Promise.all([
                page.waitForResponse((res) => res.url().includes('/answers') && res.request().method() === 'PUT'),
                page.getByRole('button', { name: /まど/ }).click(),
            ]);
            expect(q1Save.status()).toBe(200);

            // 6. Answer MULTIPLE_SELECT (Q2)
            await page.getByRole('button', { name: 'Tiếp theo' }).click();
            const [q2Save1] = await Promise.all([
                page.waitForResponse((res) => res.url().includes('/answers') && res.request().method() === 'PUT'),
                page.getByRole('button', { name: /まど/ }).click(),
            ]);
            expect(q2Save1.status()).toBe(200);
            const [q2Save2] = await Promise.all([
                page.waitForResponse((res) => res.url().includes('/answers') && res.request().method() === 'PUT'),
                page.getByRole('button', { name: /ドア/ }).click(),
            ]);
            expect(q2Save2.status()).toBe(200);

            // 7. Answer SHORT_ANSWER (Q3)
            await page.getByRole('button', { name: 'Tiếp theo' }).click();
            const [q3Save] = await Promise.all([
                page.waitForResponse((res) => res.url().includes('/answers') && res.request().method() === 'PUT'),
                page.getByLabel('Câu trả lời câu 3').fill('まど'),
            ]);
            expect(q3Save.status()).toBe(200);

            // 8. Reload recovery
            await page.reload();
            await page.getByText('Đang tải dữ liệu phiên thi...').waitFor({ state: 'hidden' });
            await expect(page.getByText(/Đã lưu: 3/)).toBeVisible({ timeout: 10000 });
            await assertNoHorizontalOverflow(page, 'Taking-1440');
            await page.screenshot({ path: path.join(EVIDENCE_DIR, 'taking-1440.png'), fullPage: true });

            // 9. Submit Session (uses custom React confirmation modal)
            await page.getByRole('button', { name: 'Nộp phiên' }).click();
            await expect(page.getByRole('dialog', { name: 'Xác nhận nộp phiên?' })).toBeVisible();
            await page.screenshot({ path: path.join(EVIDENCE_DIR, 'submit-session-modal-1440.png'), fullPage: true });
            const [submitSessionRes] = await Promise.all([
                page.waitForResponse(
                    (res) =>
                        res.url().includes(`/sessions/`) &&
                        res.url().endsWith('/submit') &&
                        res.request().method() === 'POST',
                ),
                page.getByRole('button', { name: 'Nộp phiên thi' }).click(),
            ]);
            expect([200, 201]).toContain(submitSessionRes.status());

            // 10. Navigate back to Prepare & Submit Attempt
            await page.goto(`/thi-thu-JLPT/mock-test/${P382_EXAMS.FULL}/attempts/${attemptId}/prepare`);
            await expect(page.getByRole('button', { name: 'Nộp toàn bộ bài' })).toBeVisible();
            page.once('dialog', (dialog) => dialog.accept());
            const [submitAttemptRes] = await Promise.all([
                page.waitForResponse(
                    (res) =>
                        res.url().endsWith(`/attempts/${attemptId}/submit`) &&
                        res.request().method() === 'POST',
                ),
                page.getByRole('button', { name: 'Nộp toàn bộ bài' }).click(),
            ]);
            expect([200, 201]).toContain(submitAttemptRes.status());
            const resultJson = await submitAttemptRes.json();
            const resultData = resultJson?.data || resultJson;
            expect(resultData?.isFullExam).toBe(true);
            expect(resultData?.maxTotalScore).toBe(180);

            await page.waitForURL(new RegExp(`/attempts/${attemptId}/result`), { timeout: 20000 });
            await expect(page.getByText('Kết quả JLPT Mock Exam')).toBeVisible();
            await expect(page.getByText(/180/)).toBeVisible();
            await assertNoHorizontalOverflow(page, 'Result-1440');
            await page.screenshot({ path: path.join(EVIDENCE_DIR, 'result-1440.png'), fullPage: true });

            // 11. History verification
            await page.goto(`/thi-thu-JLPT/mock-test/${P382_EXAMS.FULL}/attempts`);
            await expect(page.getByText(/Hoàn thành|COMPLETED/i).first()).toBeVisible();
            await page.screenshot({ path: path.join(EVIDENCE_DIR, 'history-1440.png'), fullPage: true });
        } finally {
            await context.close();
        }
    });

    test('B - Partial Exam: SINGLE_SECTION (60 pts) & TWO_SECTIONS (120 pts) with no PASS/FAIL inference', async ({
        browser,
    }) => {
        await paceForThrottler();
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        trackApiRequests(context);
        const page = await context.newPage();

        try {
            await loginViaUi(page, P382_USER);

            // SINGLE_SECTION (60 pts)
            await page.goto(`/thi-thu-JLPT/mock-test/${P382_EXAMS.PARTIAL}`);
            await page.getByRole('button', { name: /P382 Reading/i }).click();
            const [singleCreateRes] = await Promise.all([
                page.waitForResponse(
                    (res) =>
                        res.url().includes(`/jlpt/mock-exams/${P382_EXAMS.PARTIAL}/attempts`) &&
                        res.request().method() === 'POST',
                ),
                page.getByRole('button', { name: 'Tạo lượt thi' }).click(),
            ]);
            expect(singleCreateRes.status()).toBe(201);
            const singleAttemptId = (await singleCreateRes.json())?.data?.attempt?.id;
            await page.waitForURL(new RegExp(`/attempts/${singleAttemptId}/prepare`));
            await page.getByRole('button', { name: 'Vào các phiên thi' }).click();
            await page.getByRole('button', { name: /Bắt đầu phiên|Mở phiên/i }).click();
            await page.getByText('Đang tải dữ liệu phiên thi...').waitFor({ state: 'hidden' });
            const startBtn1 = page.getByRole('button', { name: 'Bắt đầu phiên' });
            if (await startBtn1.isVisible()) {
                await Promise.all([
                    page.waitForResponse((res) => res.url().includes('/start') && res.request().method() === 'POST'),
                    startBtn1.click(),
                ]);
            }
            await Promise.all([
                page.waitForResponse((res) => res.url().includes('/answers') && res.request().method() === 'PUT'),
                page.getByRole('button', { name: /六時/ }).click(),
            ]);
            await page.goto(`/thi-thu-JLPT/mock-test/${P382_EXAMS.PARTIAL}/attempts/${singleAttemptId}/prepare`);
            page.once('dialog', (dialog) => dialog.accept());
            const [singleSubmitRes] = await Promise.all([
                page.waitForResponse((res) => res.url().endsWith(`/attempts/${singleAttemptId}/submit`) && res.request().method() === 'POST'),
                page.getByRole('button', { name: 'Nộp toàn bộ bài' }).click(),
            ]);
            const singleResult = (await singleSubmitRes.json())?.data;
            expect(singleResult?.isFullExam).toBe(false);
            expect(singleResult?.maxTotalScore).toBe(60);
            expect(singleResult?.isPassed).toBeFalsy();
            await page.waitForURL(new RegExp(`/attempts/${singleAttemptId}/result`));
            await expect(page.getByText(/60 \/ 60/).first()).toBeVisible();
            await expect(page.getByText(/Không suy diễn PASS\/FAIL/i)).toBeVisible();

            // TWO_SECTIONS (120 pts)
            await page.goto(`/thi-thu-JLPT/mock-test/${P382_EXAMS.PARTIAL}`);
            await page.getByRole('button', { name: /P382 Reading/i }).click();
            await page.getByRole('button', { name: /P382 Listening/i }).click();
            const [twoCreateRes] = await Promise.all([
                page.waitForResponse(
                    (res) =>
                        res.url().includes(`/jlpt/mock-exams/${P382_EXAMS.PARTIAL}/attempts`) &&
                        res.request().method() === 'POST',
                ),
                page.getByRole('button', { name: 'Tạo lượt thi' }).click(),
            ]);
            expect(twoCreateRes.status()).toBe(201);
            const twoAttemptId = (await twoCreateRes.json())?.data?.attempt?.id;
            await page.waitForURL(new RegExp(`/attempts/${twoAttemptId}/prepare`));
            await page.getByRole('button', { name: 'Vào các phiên thi' }).click();
            await page.getByRole('button', { name: /Bắt đầu phiên|Mở phiên/i }).click();
            await page.getByText('Đang tải dữ liệu phiên thi...').waitFor({ state: 'hidden' });
            const startBtn2 = page.getByRole('button', { name: 'Bắt đầu phiên' });
            if (await startBtn2.isVisible()) {
                await Promise.all([
                    page.waitForResponse((res) => res.url().includes('/start') && res.request().method() === 'POST'),
                    startBtn2.click(),
                ]);
            }
            await page.goto(`/thi-thu-JLPT/mock-test/${P382_EXAMS.PARTIAL}/attempts/${twoAttemptId}/prepare`);
            page.once('dialog', (dialog) => dialog.accept());
            const [twoSubmitRes] = await Promise.all([
                page.waitForResponse((res) => res.url().endsWith(`/attempts/${twoAttemptId}/submit`) && res.request().method() === 'POST'),
                page.getByRole('button', { name: 'Nộp toàn bộ bài' }).click(),
            ]);
            const twoResult = (await twoSubmitRes.json())?.data;
            expect(twoResult?.isFullExam).toBe(false);
            expect(twoResult?.maxTotalScore).toBe(120);
            expect(twoResult?.isPassed).toBeFalsy();
            await page.waitForURL(new RegExp(`/attempts/${twoAttemptId}/result`));
            await expect(page.getByText(/120/).first()).toBeVisible();
            await expect(page.getByText(/Không suy diễn PASS\/FAIL/i)).toBeVisible();
        } finally {
            await context.close();
        }
    });

    test('C - Quota (max 5 attempts, 6th rejected), Resume keeps Attempt ID, Restart resets state without deleting', async ({
        browser,
    }) => {
        await paceForThrottler();
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        trackApiRequests(context);
        const page = await context.newPage();

        try {
            await loginViaUi(page, P382_USER);
            await page.goto(`/thi-thu-JLPT/mock-test/${P382_EXAMS.QUOTA}`);
            await expect(page.getByText('P382 Quota Section')).toBeVisible();

            // Use existing attempt #1 if already created, otherwise create attempt #1 via UI
            const existingAttempts = await prisma.jlptMockExamAttempt.findMany({
                where: { examId: P382_EXAMS.QUOTA, userId: P382_USER.id },
                orderBy: { attemptNumber: 'asc' },
            });
            let a1Id;
            let a1Number;
            if (existingAttempts.length > 0) {
                a1Id = existingAttempts[0].id;
                a1Number = existingAttempts[0].attemptNumber;
            } else {
                await page.getByRole('button', { name: /P382 Quota Section/i }).click();
                const [a1Res] = await Promise.all([
                    page.waitForResponse(
                        (res) =>
                            res.url().includes(`/jlpt/mock-exams/${P382_EXAMS.QUOTA}/attempts`) &&
                            res.request().method() === 'POST',
                    ),
                    page.getByRole('button', { name: 'Tạo lượt thi' }).click(),
                ]);
                expect(a1Res.status()).toBe(201);
                const a1Data = (await a1Res.json())?.data?.attempt;
                a1Id = a1Data.id;
                a1Number = a1Data.attemptNumber;
            }

            await page.goto(`/thi-thu-JLPT/mock-test/${P382_EXAMS.QUOTA}/attempts/${a1Id}/prepare`);
            await page.getByRole('button', { name: 'Vào các phiên thi' }).click();
            await page.getByRole('button', { name: /Bắt đầu phiên|Mở phiên/i }).click();
            await page.getByText('Đang tải dữ liệu phiên thi...').waitFor({ state: 'hidden' });
            await page.getByRole('button', { name: /Bắt đầu phiên|Nộp phiên/ }).first().waitFor({ state: 'visible' });
            const startBtn = page.getByRole('button', { name: 'Bắt đầu phiên' });
            if (await startBtn.isVisible()) {
                await Promise.all([
                    page.waitForResponse((res) => res.url().includes('/start') && res.request().method() === 'POST'),
                    startBtn.click(),
                ]);
            }
            await page.getByRole('button', { name: 'Nộp phiên' }).waitFor({ state: 'visible' });
            await Promise.all([
                page.waitForResponse((res) => res.url().includes('/answers') && res.request().method() === 'PUT'),
                page.getByRole('button', { name: /みず/ }).click(),
            ]);
            await expect(page.getByText(/Đã lưu: 1/)).toBeVisible();

            // Resume keeps same Attempt ID
            await page.goto(`/thi-thu-JLPT/mock-test/${P382_EXAMS.QUOTA}/attempts/${a1Id}/prepare`);
            const [resumeRes] = await Promise.all([
                page.waitForResponse((res) => res.url().endsWith(`/attempts/${a1Id}/resume`) && res.request().method() === 'POST'),
                page.getByRole('button', { name: 'Vào các phiên thi' }).click(),
            ]);
            expect([200, 201]).toContain(resumeRes.status());
            expect((await resumeRes.json())?.data?.id).toBe(a1Id);

            // Restart keeps Attempt ID/number, resets saved answers
            await page.goto(`/thi-thu-JLPT/mock-test/${P382_EXAMS.QUOTA}/attempts/${a1Id}/prepare`);
            page.once('dialog', (dialog) => dialog.accept());
            const [restartRes] = await Promise.all([
                page.waitForResponse((res) => res.url().endsWith(`/attempts/${a1Id}/restart`) && res.request().method() === 'POST'),
                page.getByRole('button', { name: 'Làm lại' }).click(),
            ]);
            expect([200, 201]).toContain(restartRes.status());
            const restarted = (await restartRes.json())?.data;
            expect(restarted?.id).toBe(a1Id);
            expect(restarted?.attemptNumber).toBe(a1Number);
            const answerCountAfterRestart = await prisma.jlptMockExamAttemptAnswer.count({
                where: { attemptId: a1Id },
            });
            expect(answerCountAfterRestart).toBe(0);

            // Create remaining attempts up to #5 via authenticated fetch inside browser, then verify #6 rejected
            const startIndex = Math.max(2, existingAttempts.length + 1);
            const quotaResults = await page.evaluate(
                async ({ examId, startIdx }) => {
                    const csrfRes = await fetch('http://localhost:3001/api/v1/auth/csrf', { credentials: 'include' });
                    const csrfJson = await csrfRes.json();
                    const csrfToken = csrfJson?.data?.csrfToken || csrfJson?.csrfToken;
                    const statuses = [];
                    for (let i = startIdx; i <= 6; i += 1) {
                        const res = await fetch(`http://localhost:3001/api/v1/jlpt/mock-exams/${examId}/attempts`, {
                            method: 'POST',
                            credentials: 'include',
                            headers: {
                                'Content-Type': 'application/json',
                                'X-CSRF-Token': csrfToken,
                            },
                            body: JSON.stringify({
                                selectedSectionIds: ['8d9f0000-3821-4000-8000-000000000111'],
                            }),
                        });
                        statuses.push({ attempt: i, status: res.status });
                    }
                    return statuses;
                },
                { examId: P382_EXAMS.QUOTA, startIdx: startIndex },
            );

            expect(quotaResults.slice(0, -1).every((r) => r.status === 201)).toBe(true);
            expect([400, 403, 409]).toContain(quotaResults[quotaResults.length - 1].status);

            const dbCount = await prisma.jlptMockExamAttempt.count({
                where: { examId: P382_EXAMS.QUOTA, userId: P382_USER.id },
            });
            expect(dbCount).toBe(5);
        } finally {
            await context.close();
        }
    });

    test('D - Responsive verification (768px Tablet & 390px Mobile) with no horizontal overflow', async ({
        browser,
    }) => {
        await paceForThrottler();
        for (const vp of [
            { name: 'tablet-768', width: 768, height: 1024 },
            { name: 'mobile-390', width: 390, height: 844 },
        ]) {
            const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
            trackApiRequests(context);
            const page = await context.newPage();
            try {
                await loginViaUi(page, P382_USER);

                // List
                await page.goto('/thi-thu-JLPT/mock-test');
                await expect(page.getByText('Chọn đề thi')).toBeVisible();
                await expect(page.getByText('Xem chi tiết').first()).toBeVisible();
                await assertNoHorizontalOverflow(page, `List-${vp.name}`);
                await page.screenshot({ path: path.join(EVIDENCE_DIR, `list-${vp.name}.png`), fullPage: true });

                // Detail
                await page.goto(`/thi-thu-JLPT/mock-test/${P382_EXAMS.FULL}`);
                await expect(page.getByText('P382 Language Knowledge')).toBeVisible();
                await assertNoHorizontalOverflow(page, `Detail-${vp.name}`);
                await page.screenshot({ path: path.join(EVIDENCE_DIR, `detail-${vp.name}.png`), fullPage: true });

                // Practice Exam list
                await page.goto('/thi-thu-JLPT/practice/N5/vocabulary');
                await expect(page.getByText('[LOCAL E2E] Vocabulary N5')).toBeVisible();
                await assertNoHorizontalOverflow(page, `Practice-${vp.name}`);
                await page.screenshot({ path: path.join(EVIDENCE_DIR, `practice-${vp.name}.png`), fullPage: true });
            } finally {
                await context.close();
            }
        }
    });
});
