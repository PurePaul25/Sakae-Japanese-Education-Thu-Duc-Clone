import React, { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, CheckCircle2, Loader2, RotateCcw } from 'lucide-react';
import SEO from '../../../hooks/useSEO';
import {
    getMockExamAttemptDetail,
    getMockExamAttemptResult,
    getMockExamDetail,
} from '../../../services/jlptMockExamService';

const GRADE_LABELS = {
    FAIL: 'Yếu',
    AVERAGE: 'Trung bình',
    GOOD: 'Khá',
    EXCELLENT: 'Tốt',
};

const formatDate = (value) => {
    if (!value) return 'Không xác định';
    const date = new Date(value);
    return Number.isNaN(date.getTime())
        ? 'Không xác định'
        : date.toLocaleString('vi-VN');
};

const MockExamResult = () => {
    const { examId, attemptId } = useParams();
    const location = useLocation();
    const navigate = useNavigate();
    const [detail, setDetail] = useState(null);
    const [exam, setExam] = useState(null);
    const [result, setResult] = useState(location.state?.result ?? null);
    const [loading, setLoading] = useState(!location.state?.result);
    const [error, setError] = useState('');

    const loadResult = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const [attemptDetail, attemptResult, examDetail] = await Promise.all([
                getMockExamAttemptDetail(examId, attemptId),
                getMockExamAttemptResult(examId, attemptId),
                getMockExamDetail(examId),
            ]);
            setDetail(attemptDetail);
            setResult(attemptResult);
            setExam(examDetail);
        } catch (loadError) {
            const status = loadError?.response?.status;
            if (status === 404) {
                setError('Kết quả chưa sẵn sàng hoặc Attempt chưa được nộp.');
            } else if (status === 401) {
                setError('Phiên đăng nhập không còn hợp lệ. Hãy đăng nhập lại.');
            } else if (status === 403) {
                setError('Bạn không có quyền xem kết quả lượt thi này.');
            } else {
                setError(loadError?.response?.data?.message || 'Không thể tải kết quả thi thử.');
            }
        } finally {
            setLoading(false);
        }
    }, [attemptId, examId]);

    useEffect(() => {
        if (location.state?.result) {
            Promise.all([
                getMockExamAttemptDetail(examId, attemptId),
                getMockExamDetail(examId),
            ])
                .then(([attemptDetail, examDetail]) => {
                    setDetail(attemptDetail);
                    setExam(examDetail);
                })
                .catch(() => {
                    setDetail(null);
                    setExam(null);
                });
        } else {
            void loadResult();
        }
    }, [attemptId, examId, loadResult, location.state]);

    const sectionTitles = (detail?.selectedSections || []).reduce((titles, section) => {
        titles[section.id] = section.title || section.type || 'Section';
        return titles;
    }, {});

    return (
        <div className="min-h-screen bg-slate-50 pt-24 pb-14 text-slate-900">
            <SEO page="jlptTest" />
            <main className="mx-auto max-w-5xl px-4 sm:px-6">
                <button
                    type="button"
                    onClick={() => navigate(`/thi-thu-JLPT/mock-test/${examId}/attempts/${attemptId}/prepare`)}
                    className="mb-6 flex items-center gap-2 font-black text-slate-500 hover:text-red-600"
                >
                    <ArrowLeft size={18} />
                    Quay lại lượt thi
                </button>

                {loading && (
                    <div className="flex flex-col items-center gap-4 rounded-[2rem] bg-white py-24">
                        <Loader2 size={36} className="animate-spin text-red-600" />
                        <p className="font-bold text-slate-500">Đang tải kết quả...</p>
                    </div>
                )}

                {!loading && error && (
                    <div className="rounded-[2rem] border border-red-100 bg-white p-10 text-center">
                        <AlertCircle size={40} className="mx-auto mb-4 text-red-500" />
                        <p className="font-bold text-slate-700">{error}</p>
                        <button
                            type="button"
                            onClick={loadResult}
                            className="mt-5 flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-3 font-black text-white mx-auto"
                        >
                            <RotateCcw size={17} />
                            Thử lại
                        </button>
                    </div>
                )}

                {!loading && !error && result && (
                    <div className="space-y-5">
                        <section className="rounded-[2rem] border border-slate-100 bg-white p-6 md:p-8">
                            <div className="flex flex-wrap items-start justify-between gap-4">
                                <div>
                                    <p className="text-xs font-black uppercase tracking-widest text-slate-400">
                                        Kết quả JLPT Mock Exam
                                    </p>
                                    <h1 className="mt-2 text-2xl font-black text-slate-900 md:text-3xl">
                                        {exam?.title || 'Lượt thi thử JLPT'}
                                    </h1>
                                    <p className="mt-2 text-sm font-bold text-slate-500">
                                        Cấp độ: {exam?.level || 'Theo đề thi'} · Hoàn thành:{' '}
                                        {formatDate(result.completedAt)}
                                    </p>
                                </div>
                                <span
                                    className={`rounded-full px-4 py-2 text-sm font-black ${
                                        result.isResultComplete
                                            ? 'bg-emerald-50 text-emerald-700'
                                            : 'bg-amber-50 text-amber-800'
                                    }`}
                                >
                                    {result.isResultComplete ? 'Kết quả hoàn chỉnh' : 'Kết quả chưa hoàn chỉnh'}
                                </span>
                            </div>

                            {result.isFullExam ? (
                                <div className="mt-6 rounded-2xl bg-slate-900 p-6 text-white">
                                    <p className="text-sm font-bold text-slate-300">Tổng điểm 3 Section</p>
                                    <p className="mt-1 text-4xl font-black">
                                        {result.totalScaledScore}
                                        <span className="text-lg text-slate-300"> / {result.maxTotalScore}</span>
                                    </p>
                                </div>
                            ) : (
                                <div className="mt-6 rounded-2xl bg-blue-50 p-5 text-blue-900">
                                    <p className="font-black">Chế độ luyện tập Partial Section</p>
                                    <p className="mt-1 text-sm font-bold">
                                        Tổng điểm các Section đã chọn: {result.totalScaledScore} /{' '}
                                        {result.maxTotalScore}. Không suy diễn PASS/FAIL toàn kỳ thi.
                                    </p>
                                </div>
                            )}

                            {!result.isResultComplete && (
                                <div
                                    role="alert"
                                    className="mt-5 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm font-bold text-amber-900"
                                >
                                    <AlertCircle size={18} className="mt-0.5 shrink-0" />
                                    <span>
                                        Một số câu thuộc SHORT_ANSWER hoặc MULTIPLE_SELECT chưa được chấm.
                                        Những câu này không được coi là câu sai.
                                    </span>
                                </div>
                            )}
                        </section>

                        <section className="grid gap-4 md:grid-cols-2">
                            {(result.sections || []).map((section) => (
                                <article
                                    key={section.sectionId}
                                    className="rounded-2xl border border-slate-100 bg-white p-5"
                                >
                                    <div className="flex items-start justify-between gap-3">
                                        <div>
                                            <p className="text-xs font-black uppercase tracking-widest text-slate-400">
                                                Section
                                            </p>
                                            <h2 className="mt-1 text-lg font-black text-slate-900">
                                                {sectionTitles[section.sectionId] ||
                                                    `Section ${section.sectionId}`}
                                            </h2>
                                        </div>
                                        <span
                                            className={`rounded-full px-3 py-1 text-xs font-black ${
                                                section.isBelowMinimum
                                                    ? 'bg-red-50 text-red-700'
                                                    : 'bg-emerald-50 text-emerald-700'
                                            }`}
                                        >
                                            {GRADE_LABELS[section.grade] || section.grade}
                                            {section.isBelowMinimum ? ' · Điểm liệt' : ''}
                                        </span>
                                    </div>

                                    <div className="mt-5">
                                        <p className="text-3xl font-black text-slate-900">
                                            {section.scaledScore}
                                            <span className="text-base text-slate-400"> / 60</span>
                                        </p>
                                        <p className="mt-1 text-xs font-bold text-slate-500">
                                            Raw: {section.rawScore} / {section.maxRawScore}
                                        </p>
                                    </div>

                                    <dl className="mt-5 grid grid-cols-2 gap-3 text-sm">
                                        <div className="rounded-xl bg-emerald-50 p-3">
                                            <dt className="text-slate-500">Đúng</dt>
                                            <dd className="text-lg font-black text-emerald-700">
                                                {section.correctCount}
                                            </dd>
                                        </div>
                                        <div className="rounded-xl bg-red-50 p-3">
                                            <dt className="text-slate-500">Sai</dt>
                                            <dd className="text-lg font-black text-red-700">
                                                {section.wrongCount}
                                            </dd>
                                        </div>
                                        <div className="rounded-xl bg-slate-50 p-3">
                                            <dt className="text-slate-500">Chưa trả lời</dt>
                                            <dd className="text-lg font-black text-slate-700">
                                                {section.unansweredCount}
                                            </dd>
                                        </div>
                                        <div className="rounded-xl bg-amber-50 p-3">
                                            <dt className="text-slate-500">Chưa chấm</dt>
                                            <dd className="text-lg font-black text-amber-800">
                                                {section.ungradedCount}
                                            </dd>
                                        </div>
                                    </dl>

                                    {!section.isComplete && (
                                        <p className="mt-4 flex items-center gap-2 text-xs font-black text-amber-800">
                                            <AlertCircle size={15} />
                                            Section chưa được chấm đầy đủ.
                                        </p>
                                    )}
                                </article>
                            ))}
                        </section>

                        <div className="flex items-center gap-2 rounded-2xl border border-slate-100 bg-white p-4 text-sm font-bold text-slate-600">
                            <CheckCircle2 size={18} className="text-emerald-600" />
                            Kết quả được lấy trực tiếp từ máy chủ. Không có dữ liệu đáp án chuẩn hoặc
                            explanation trong trang này.
                        </div>
                    </div>
                )}
            </main>
        </div>
    );
};

export default MockExamResult;
