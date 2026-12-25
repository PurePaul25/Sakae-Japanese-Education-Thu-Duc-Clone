import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(__dirname, '../..');
const backendDir = path.resolve(
    __dirname,
    '../../../../Sakae_backend/sakae-japanese-api',
);
const { validateTestDatabaseUrl } = require(
    path.join(backendDir, 'scripts/test-database-url.js'),
);
const { PrismaClient } = require(
    path.join(backendDir, 'node_modules/@prisma/client'),
);

function loadLocalE2eEnv() {
    const envPath = path.join(frontendDir, '.env.e2e.local');
    if (!fs.existsSync(envPath)) return;
    const content = fs.readFileSync(envPath, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIndex = line.indexOf('=');
        if (eqIndex <= 0) continue;
        const key = line.slice(0, eqIndex).trim();
        let value = line.slice(eqIndex + 1).trim();
        if (
            (value.startsWith('"') && value.endsWith('"')) ||
            (value.startsWith("'") && value.endsWith("'"))
        ) {
            value = value.slice(1, -1);
        }
        if (process.env[key] === undefined) {
            process.env[key] = value;
        }
    }
}

loadLocalE2eEnv();

export function requireE2eEnvVar(name) {
    const value = process.env[name];
    if (!value || !value.trim()) {
        throw new Error(
            `Missing required local E2E credential env var: ${name}. Copy .env.e2e.example to .env.e2e.local (gitignored) and set ${name}, or export it in your shell before running Playwright.`,
        );
    }
    return value;
}

export const E2E_USERS = {
    A: {
        id: 'sakae_local_e2e_user_a',
        email: 'sakae.local.e2e.a@example.test',
        password: requireE2eEnvVar('E2E_USER_A_PASSWORD'),
        name: 'Local E2E User A',
    },
    B: {
        id: 'sakae_local_e2e_user_b',
        email: 'sakae.local.e2e.b@example.test',
        password: requireE2eEnvVar('E2E_USER_B_PASSWORD'),
        name: 'Local E2E User B',
    },
};

export const E2E_EXAMS = {
    TEST_A: {
        id: '8d9f0000-3677-4000-8000-000000000101',
        sessionId: '8d9f0000-3677-4000-8000-000000000121',
        q1Id: '8d9f0000-3677-4000-8000-000000000141',
        q1Opt1Id: '8d9f0000-3677-4000-8000-000000000201',
    },
    TEST_B: {
        id: '8d9f0000-3672-4000-8000-000000000101',
        sessionId: '8d9f0000-3672-4000-8000-000000000121',
        q1Id: '8d9f0000-3672-4000-8000-000000000141',
        q1Opt2Id: '8d9f0000-3672-4000-8000-000000000202',
        q2Id: '8d9f0000-3672-4000-8000-000000000142',
        q2Opt1Id: '8d9f0000-3672-4000-8000-000000000205',
        q2Opt2Id: '8d9f0000-3672-4000-8000-000000000206',
        q3Id: '8d9f0000-3672-4000-8000-000000000143',
    },
    TEST_C: {
        id: '8d9f0000-3673-4000-8000-000000000101',
        sessionId: '8d9f0000-3673-4000-8000-000000000121',
        q1Id: '8d9f0000-3673-4000-8000-000000000141',
    },
    TEST_D: {
        id: '8d9f0000-3674-4000-8000-000000000101',
        sessionId: '8d9f0000-3674-4000-8000-000000000121',
        q1Id: '8d9f0000-3674-4000-8000-000000000141',
        q4Id: '8d9f0000-3674-4000-8000-000000000144',
    },
    TEST_E: {
        id: '8d9f0000-3675-4000-8000-000000000101',
        sessionId: '8d9f0000-3675-4000-8000-000000000121',
        q1Id: '8d9f0000-3675-4000-8000-000000000141',
        q1Opt2Id: '8d9f0000-3675-4000-8000-000000000202',
        q1Opt3Id: '8d9f0000-3675-4000-8000-000000000203',
        q1Opt4Id: '8d9f0000-3675-4000-8000-000000000204',
    },
};

export const E2E_PRACTICE = {
    vocabSetId: '8d9f0000-0000-4000-8000-000000000701',
    readingSetId: '8d9f0000-0000-4000-8000-000000000711',
    readingPassageId: '8d9f0000-0000-4000-8000-000000000712',
};

export function createTestPrisma() {
    const parsed = validateTestDatabaseUrl(
        process.env.TEST_DATABASE_URL,
        process.env.DATABASE_URL,
    );
    return new PrismaClient({
        datasources: { db: { url: parsed.href } },
    });
}

export async function verifyBackendPointsToTestDb() {
    const apiUrl = process.env.E2E_API_URL || 'http://localhost:3001/api/v1';
    const parsed = new URL(apiUrl);
    if (!['localhost', '127.0.0.1'].includes(parsed.hostname.toLowerCase())) {
        throw new Error(`Unsafe E2E_API_URL: ${apiUrl}`);
    }
    const prisma = createTestPrisma();
    try {
        const rows = await prisma.$queryRaw`SELECT current_database() AS db`;
        if (rows?.[0]?.db !== 'sakae_test') {
            throw new Error(`Unexpected DB: ${rows?.[0]?.db}`);
        }
    } finally {
        await prisma.$disconnect();
    }
}

export async function loginViaUi(page, user) {
    await page.goto('/dang-nhap');
    await page.locator('input[type="email"]').fill(user.email);
    await page.locator('input[type="password"]').fill(user.password);
    const [loginResponse] = await Promise.all([
        page.waitForResponse(
            (res) => res.url().includes('/auth/login') && res.request().method() === 'POST',
        ),
        page.getByRole('button', { name: 'Đăng Nhập' }).click(),
    ]);
    if (loginResponse.status() !== 200) {
        throw new Error(`Login failed with status ${loginResponse.status()}`);
    }
    await page.waitForURL((url) => !url.pathname.includes('/dang-nhap'));
}

const apiRequestTimestamps = [];

export function trackApiRequests(pageOrContext) {
    pageOrContext.on('request', (req) => {
        if (req.url().includes('/api/v1/')) {
            apiRequestTimestamps.push(Date.now());
        }
    });
}

export async function paceForThrottler(maxPerWindow = 42, windowMs = 61000) {
    const now = Date.now();
    while (apiRequestTimestamps.length && now - apiRequestTimestamps[0] > windowMs) {
        apiRequestTimestamps.shift();
    }
    if (apiRequestTimestamps.length >= maxPerWindow) {
        const waitMs = Math.max(1000, windowMs - (now - apiRequestTimestamps[0]) + 250);
        await new Promise((resolve) => setTimeout(resolve, waitMs));
        const after = Date.now();
        while (apiRequestTimestamps.length && after - apiRequestTimestamps[0] > windowMs) {
            apiRequestTimestamps.shift();
        }
    }
}

export async function logoutViaUi(page) {
    if (page.url().includes('/take') || page.url().includes('/dang-nhap')) {
        await page.goto('/');
    }
    const avatarBtn = page.locator('header button:has(img):visible').first();
    await avatarBtn.waitFor({ state: 'visible' });
    await avatarBtn.click();
    const logoutBtn = page.getByRole('button', { name: /Đăng xuất/i });
    const [logoutResponse] = await Promise.all([
        page.waitForResponse(
            (res) => res.url().includes('/auth/logout') && res.request().method() === 'POST',
        ),
        logoutBtn.click(),
    ]);
    if (logoutResponse.status() !== 200) {
        throw new Error(`Logout failed with status ${logoutResponse.status()}`);
    }
}

export async function readIndexedDbDrafts(page) {
    return page.evaluate(async () => {
        return new Promise((resolve, reject) => {
            const req = indexedDB.open('sakae-mock-exam-drafts', 1);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains('pendingAnswers')) {
                    const store = db.createObjectStore('pendingAnswers', { keyPath: 'key' });
                    store.createIndex('userAttempt', ['userId', 'attemptId'], { unique: false });
                }
            };
            req.onerror = () => reject(req.error);
            req.onsuccess = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains('pendingAnswers')) {
                    db.close();
                    resolve([]);
                    return;
                }
                const tx = db.transaction('pendingAnswers', 'readonly');
                const store = tx.objectStore('pendingAnswers');
                const getAllReq = store.getAll();
                getAllReq.onerror = () => reject(getAllReq.error);
                getAllReq.onsuccess = () => {
                    const rows = getAllReq.result || [];
                    db.close();
                    resolve(rows);
                };
            };
        });
    });
}

export async function createAttemptAndStartSession(page, examId) {
    await page.goto(`/thi-thu-JLPT/mock-test/${examId}`);
    await page.getByRole('button', { name: /Local E2E Language Knowledge/i }).click();
    await page.getByRole('button', { name: /Local E2E Reading/i }).click();

    const [createAttemptRes] = await Promise.all([
        page.waitForResponse(
            (res) =>
                res.url().includes(`/jlpt/mock-exams/${examId}/attempts`) &&
                res.request().method() === 'POST',
        ),
        page.getByRole('button', { name: 'Tạo lượt thi' }).click(),
    ]);
    if (createAttemptRes.status() !== 201) {
        throw new Error(`Create attempt failed: ${createAttemptRes.status()}`);
    }
    const createdJson = await createAttemptRes.json();
    const attemptId = createdJson?.data?.attempt?.id;
    await page.waitForURL(new RegExp(`/attempts/${attemptId}/prepare`));

    await page.getByRole('button', { name: 'Vào các phiên thi' }).click();
    await page.waitForURL(new RegExp(`/attempts/${attemptId}/take$`));

    await Promise.all([
        page.waitForResponse(
            (res) =>
                res.url().includes(`/attempts/${attemptId}/sessions/`) &&
                res.url().endsWith('/state') &&
                res.request().method() === 'GET',
        ),
        page.getByRole('button', { name: /Bắt đầu phiên|Mở phiên/i }).click(),
    ]);
    await page.waitForURL(new RegExp(`/attempts/${attemptId}/take/`));
    await page.getByText('Đang tải dữ liệu phiên thi...').waitFor({ state: 'hidden' });

    await page
        .getByRole('button', { name: /Bắt đầu phiên|Nộp phiên/ })
        .first()
        .waitFor({ state: 'visible' });

    const startBtn = page.getByRole('button', { name: 'Bắt đầu phiên' });
    if (await startBtn.isVisible()) {
        const [startRes] = await Promise.all([
            page.waitForResponse(
                (res) => res.url().includes('/start') && res.request().method() === 'POST',
            ),
            startBtn.click(),
        ]);
        if (![200, 201].includes(startRes.status())) {
            throw new Error(`Start session failed: ${startRes.status()}`);
        }
    }

    await page.getByRole('button', { name: 'Nộp phiên' }).waitFor({ state: 'visible' });
    const sessionUrl = page.url();
    const sessionId = sessionUrl.split('/take/')[1];
    return { attemptId, sessionId };
}
