import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { expect, test } from '@playwright/test';
import {
    E2E_EXAMS,
    E2E_PRACTICE,
    E2E_USERS,
    loginViaUi,
    paceForThrottler,
    trackApiRequests,
    verifyBackendPointsToTestDb,
} from './helpers/localTestEnv.js';

const EVIDENCE_DIR = path.resolve(process.cwd(), 'test-results/evidence');
fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

function assertNoAnswerKeyLeaked(payload) {
    const raw = JSON.stringify(payload);
    expect(raw).not.toContain('isCorrect');
    expect(raw).not.toContain('correctOptionId');
    expect(raw).not.toContain('explanation');
}

test.describe.serial('Phase 3.6.7.8 Practice Browser Regression', () => {
    test.beforeAll(async () => {
        await verifyBackendPointsToTestDb();
    });

    test.beforeEach(() => {
        test.setTimeout(90_000);
    });

    test('Practice Vocabulary & Reading end-to-end with JWT cookies, image rendering, no answer-key leak, and Mock Exam isolation', async ({
        browser,
    }) => {
        await paceForThrottler();
        const context = await browser.newContext();
        trackApiRequests(context);
        const page = await context.newPage();

        try {
            await loginViaUi(page, E2E_USERS.A);

            // 1. Practice Vocabulary
            await page.goto('/thi-thu-JLPT/practice/N5/vocabulary');
            await expect(page.getByText('[LOCAL E2E] Vocabulary N5')).toBeVisible();

            const [vocabPopup] = await Promise.all([
                page.waitForEvent('popup'),
                page.getByText('[LOCAL E2E] Vocabulary N5').click(),
            ]);
            trackApiRequests(vocabPopup);

            const vocabFetchRes = await vocabPopup.waitForResponse(
                (res) =>
                    res.url().includes(`/jlpt/practice/sets/${E2E_PRACTICE.vocabSetId}`) &&
                    res.request().method() === 'GET',
            );
            expect(vocabFetchRes.status()).toBe(200);
            const vocabFetchJson = await vocabFetchRes.json();
            assertNoAnswerKeyLeaked(vocabFetchJson);

            await vocabPopup.getByRole('button', { name: 'Bắt đầu làm bài' }).click();
            await expect(vocabPopup.getByText('「せんせい」の意味はどれですか。')).toBeVisible();

            const vocabStorageBeforeSubmit = await vocabPopup.evaluate((setId) => {
                return localStorage.getItem(`jlpt_practice_set_state_${setId}`);
            }, E2E_PRACTICE.vocabSetId);
            assertNoAnswerKeyLeaked(vocabStorageBeforeSubmit);

            await vocabPopup.getByRole('button', { name: /Giáo viên/ }).click();
            await vocabPopup.getByRole('button', { name: 'Nộp bài' }).click();
            const [vocabSubmitRes] = await Promise.all([
                vocabPopup.waitForResponse(
                    (res) =>
                        res.url().includes(`/jlpt/practice/sets/${E2E_PRACTICE.vocabSetId}/submit`) &&
                        res.request().method() === 'POST',
                ),
                vocabPopup.getByRole('button', { name: 'Nộp bài' }).last().click(),
            ]);
            expect(vocabSubmitRes.status()).toBe(200);
            const vocabSubmitJson = await vocabSubmitRes.json();
            expect(vocabSubmitJson?.data?.score).toBe(100);
            expect(vocabSubmitJson?.data?.correct).toBe(1);

            await vocabPopup.waitForURL(
                new RegExp(`/thi-thu-JLPT/practice/result/set/${E2E_PRACTICE.vocabSetId}`),
            );
            await expect(vocabPopup.getByText('Trả lời đúng')).toBeVisible();
            await vocabPopup.screenshot({
                path: path.join(EVIDENCE_DIR, 'practice-vocabulary-result.png'),
                fullPage: true,
            });
            await vocabPopup.close();

            // 2. Practice Reading (Passage + Image + Question)
            await page.goto('/thi-thu-JLPT/practice/N5/reading');
            await expect(page.getByText('[LOCAL E2E] Reading N5')).toBeVisible();

            const [readingPopup] = await Promise.all([
                page.waitForEvent('popup'),
                page.getByText('[LOCAL E2E] Reading N5').click(),
            ]);
            trackApiRequests(readingPopup);

            const readingFetchRes = await readingPopup.waitForResponse(
                (res) =>
                    res.url().includes(
                        `/jlpt/practice/sets/${E2E_PRACTICE.readingSetId}`,
                    ) && res.request().method() === 'GET',
            );
            expect(readingFetchRes.status()).toBe(200);
            const readingFetchJson = await readingFetchRes.json();
            assertNoAnswerKeyLeaked(readingFetchJson);

            await readingPopup.getByRole('button', { name: 'Bắt đầu làm bài' }).click();
            await expect(
                readingPopup.getByText('田中さんは毎朝六時に起きて、日本語を勉強します。'),
            ).toBeVisible();
            await expect(readingPopup.getByText('田中さんは何時に起きますか。')).toBeVisible();

            const readingImg = readingPopup.locator('img[src*="practice-reading.svg"]');
            await expect(readingImg).toBeVisible();
            const imgMetrics = await readingImg.evaluate((img) => ({
                complete: img.complete,
                naturalWidth: img.naturalWidth,
                naturalHeight: img.naturalHeight,
            }));
            expect(imgMetrics.complete).toBe(true);
            expect(imgMetrics.naturalWidth).toBeGreaterThan(0);

            await readingPopup.screenshot({
                path: path.join(EVIDENCE_DIR, 'practice-reading-exam.png'),
                fullPage: true,
            });

            await readingPopup.getByRole('button', { name: /六時/ }).click();
            await readingPopup.getByRole('button', { name: 'Nộp bài' }).click();
            const [readingSubmitRes] = await Promise.all([
                readingPopup.waitForResponse(
                    (res) =>
                        res.url().includes(
                            `/jlpt/practice/sets/${E2E_PRACTICE.readingSetId}/submit`,
                        ) && res.request().method() === 'POST',
                ),
                readingPopup.getByRole('button', { name: 'Nộp bài' }).last().click(),
            ]);
            expect(readingSubmitRes.status()).toBe(200);
            const readingSubmitJson = await readingSubmitRes.json();
            expect(readingSubmitJson?.data?.score).toBe(100);
            expect(readingSubmitJson?.data?.correct).toBe(1);

            await readingPopup.waitForURL(
                new RegExp(
                    `/thi-thu-JLPT/practice/result/set/${E2E_PRACTICE.readingSetId}`,
                ),
            );
            await expect(readingPopup.getByText('Trả lời đúng')).toBeVisible();
            await readingPopup.screenshot({
                path: path.join(EVIDENCE_DIR, 'practice-reading-result.png'),
                fullPage: true,
            });
            await readingPopup.close();

            // 3. Verify Mock Exam does not mutate Practice localStorage keys
            const practiceStorageBeforeMock = await page.evaluate(() => {
                const keys = {};
                for (let i = 0; i < localStorage.length; i += 1) {
                    const k = localStorage.key(i);
                    if (k && k.startsWith('jlpt_practice_')) {
                        keys[k] = localStorage.getItem(k);
                    }
                }
                return keys;
            });

            await page.goto(`/thi-thu-JLPT/mock-test/${E2E_EXAMS.TEST_A.id}`);
            await expect(page.getByText('[LOCAL E2E 3.6.7.8] Test A Isolation')).toBeVisible();

            const practiceStorageAfterMock = await page.evaluate(() => {
                const keys = {};
                for (let i = 0; i < localStorage.length; i += 1) {
                    const k = localStorage.key(i);
                    if (k && k.startsWith('jlpt_practice_')) {
                        keys[k] = localStorage.getItem(k);
                    }
                }
                return keys;
            });
            expect(practiceStorageAfterMock).toEqual(practiceStorageBeforeMock);
        } finally {
            await context.close();
        }
    });
});
