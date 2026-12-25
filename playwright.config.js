import { defineConfig } from '@playwright/test';
import process from 'node:process';

const baseURL = process.env.E2E_BASE_URL || 'http://localhost:5173';
const apiURL = process.env.E2E_API_URL || 'http://localhost:3000/api/v1';
const localHosts = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

const assertLocalUrl = (name, value) => {
    let url;
    try {
        url = new URL(value);
    } catch {
        throw new Error(`${name} must be a valid local URL.`);
    }

    if (!['http:', 'https:'].includes(url.protocol) || !localHosts.has(url.hostname.toLowerCase())) {
        throw new Error(`${name} must use localhost or a loopback address.`);
    }
};

assertLocalUrl('E2E_BASE_URL', baseURL);
assertLocalUrl('E2E_API_URL', apiURL);

export default defineConfig({
    testDir: './e2e',
    fullyParallel: false,
    workers: 1,
    reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
    use: {
        baseURL,
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
    },
    projects: [
        {
            name: 'chromium',
            use: { browserName: 'chromium' },
        },
    ],
    webServer: {
        command: 'npm run dev -- --host localhost --port 5173 --strictPort',
        url: baseURL,
        reuseExistingServer: false,
        env: {
            VITE_API_URL: apiURL,
        },
    },
});
