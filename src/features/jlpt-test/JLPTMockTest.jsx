import React from 'react';
import { Routes, Route } from 'react-router-dom';
import JLPTHub from './JLPTHub';
import MockExamList from './mock-exam/MockExamList';
import MockExamDetail from './mock-exam/MockExamDetail';
import MockExamHistory from './mock-exam/MockExamHistory';
import MockExamPrepare from './mock-exam/MockExamPrepare';
import MockExamTakingView from './mock-exam/MockExamTakingView';
import MockExamResult from './mock-exam/MockExamResult';
import ProtectedRoute from '../../components/auth/ProtectedRoute';

// Practice — selection screens
import PracticeLevelSelection from './practice/PracticeLevelSelection';
import PracticeTypeSelection from './practice/PracticeTypeSelection';
import PracticeTestSelection from './practice/PracticeTestSelection';

// Practice — set-based flow (Phase 3.1 / 3.2)
import PracticeSetExamView from './practice/PracticeSetExamView';
import PracticeSetResultView from './practice/PracticeSetResultView';

const LegacyExamView = React.lazy(() => import('./ExamView'));
const LegacyResultView = React.lazy(() => import('./ResultView'));

const JLPTMockTest = () => {
    return (
        <Routes>
            <Route index element={<JLPTHub />} />

            {/* ── Mock Test ─────────────────────────────────────────────── */}
            <Route
                path="mock-test"
                element={
                    <ProtectedRoute>
                        <MockExamList />
                    </ProtectedRoute>
                }
            />
            <Route
                path="mock-test/:examId"
                element={
                    <ProtectedRoute>
                        <MockExamDetail />
                    </ProtectedRoute>
                }
            />
            <Route
                path="mock-test/:examId/attempts"
                element={
                    <ProtectedRoute>
                        <MockExamHistory />
                    </ProtectedRoute>
                }
            />
            <Route
                path="mock-test/:examId/attempts/:attemptId/prepare"
                element={
                    <ProtectedRoute>
                        <MockExamPrepare />
                    </ProtectedRoute>
                }
            />
            <Route
                path="mock-test/:examId/attempts/:attemptId/take"
                element={
                    <ProtectedRoute>
                        <MockExamTakingView />
                    </ProtectedRoute>
                }
            />
            <Route
                path="mock-test/:examId/attempts/:attemptId/take/:sessionId"
                element={
                    <ProtectedRoute>
                        <MockExamTakingView />
                    </ProtectedRoute>
                }
            />
            <Route
                path="mock-test/:examId/attempts/:attemptId/result"
                element={
                    <ProtectedRoute>
                        <MockExamResult />
                    </ProtectedRoute>
                }
            />
            {import.meta.env.DEV && (
                <>
                    <Route path="exam/:testId/:qIndex" element={<LegacyExamView />} />
                    <Route path="exam/:testId" element={<LegacyExamView />} />
                    <Route path="result/:testId" element={<LegacyResultView />} />
                </>
            )}

            {/* ── Practice — level / category selection ─────────────────── */}
            <Route path="practice" element={<PracticeLevelSelection />} />
            <Route path="practice/:levelId" element={<PracticeTypeSelection />} />

            {/*
              Practice — set list.
              URL: /thi-thu-JLPT/practice/:levelId/:type
              type = vocabulary | kanji | grammar | reading
              PracticeTestSelection fetches GET /jlpt/practice/sets?level=&category=
              and opens popup to /practice/exam/set/:setId
            */}
            <Route path="practice/:levelId/:type" element={<PracticeTestSelection />} />

            {/*
              Practice — exam popup (set-based).
              URL: /thi-thu-JLPT/practice/exam/set/:setId
              Fetches GET /jlpt/practice/sets/:setId
              Submits via POST /jlpt/practice/sets/:setId/submit
              No /answer call on option click.
            */}
            <Route path="practice/exam/set/:setId" element={<PracticeSetExamView />} />
            <Route path="practice/exam/passage/:passageId" element={<PracticeSetExamView />} />

            {/*
              Practice — result page (set-based).
              URL: /thi-thu-JLPT/practice/result/set/:setId
              Reads backend result from localStorage (setResultKey).
            */}
            <Route path="practice/result/set/:setId" element={<PracticeSetResultView />} />
            <Route path="practice/result/passage/:passageId" element={<PracticeSetResultView />} />
        </Routes>
    );
};

export default JLPTMockTest;
