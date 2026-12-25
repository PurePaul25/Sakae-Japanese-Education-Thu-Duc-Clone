import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, ChevronLeft, ChevronRight, Clock3, Layers3, Loader2 } from 'lucide-react';
import SEO from '../../../hooks/useSEO';
import { getMockExamList } from '../../../services/jlptMockExamService';

const LEVELS = ['N5', 'N4', 'N3', 'N2', 'N1'];
const PAGE_SIZE = 12;

const getErrorMessage = (error) => {
    if (error?.response?.status === 401) return 'Bạn cần đăng nhập để xem danh sách thi thử.';
    if (error?.response?.status === 503) {
        return error.response?.data?.message || 'Cấu hình đề thi hiện chưa khả dụng.';
    }
    return error?.response?.data?.message || 'Không thể tải danh sách đề thi. Vui lòng thử lại.';
};

const formatPublishedDate = (value) => {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString('vi-VN');
};

const MockExamList = () => {
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const levelParam = searchParams.get('level');
    const pageParam = Number(searchParams.get('page') || 1);
    const level = LEVELS.includes(levelParam) ? levelParam : '';
    const page = Number.isInteger(pageParam) && pageParam > 0 ? pageParam : 1;

    const [exams, setExams] = useState([]);
    const [meta, setMeta] = useState({ page: 1, limit: PAGE_SIZE, total: 0, totalPages: 1 });
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    const loadExams = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const data = await getMockExamList({
                ...(level ? { level } : {}),
                page,
                limit: PAGE_SIZE,
            });
            setExams(Array.isArray(data?.items) ? data.items : []);
            setMeta(data?.meta ?? { page, limit: PAGE_SIZE, total: 0, totalPages: 1 });
        } catch (loadError) {
            setError(getErrorMessage(loadError));
        } finally {
            setLoading(false);
        }
    }, [level, page]);

    useEffect(() => {
        loadExams();
    }, [loadExams]);

    const updateFilter = (nextLevel, nextPage = 1) => {
        const nextParams = {};
        if (nextLevel) nextParams.level = nextLevel;
        if (nextPage > 1) nextParams.page = String(nextPage);
        setSearchParams(nextParams);
    };

    return (
        <div className="pt-24 pb-14 bg-slate-50 min-h-screen">
            <SEO page="jlptTest" />
            <div className="max-w-7xl mx-auto px-4">
                <button
                    onClick={() => navigate('/thi-thu-JLPT')}
                    className="flex items-center gap-2 text-slate-500 hover:text-red-600 font-bold mb-6 transition-colors cursor-pointer"
                >
                    <ArrowLeft size={20} />
                    <span>Quay lại trung tâm JLPT</span>
                </button>

                <div className="flex flex-col md:flex-row md:items-end justify-between gap-5 mb-8">
                    <div>
                        <span className="inline-block px-3 py-1 bg-red-100 text-red-600 rounded-lg text-xs font-black tracking-widest mb-3">
                            THI THỬ JLPT
                        </span>
                        <h1 className="text-3xl md:text-4xl font-black text-slate-900">Chọn đề thi</h1>
                    </div>
                </div>

                <div className="flex flex-wrap gap-2 mb-8">
                    <button
                        onClick={() => updateFilter('')}
                        className={`px-4 py-2 rounded-xl text-sm font-black border transition-colors ${!level ? 'bg-red-600 border-red-600 text-white' : 'bg-white border-slate-200 text-slate-600 hover:border-red-400'}`}
                    >
                        Tất cả
                    </button>
                    {LEVELS.map((item) => (
                        <button
                            key={item}
                            onClick={() => updateFilter(item)}
                            className={`px-4 py-2 rounded-xl text-sm font-black border transition-colors ${level === item ? 'bg-red-600 border-red-600 text-white' : 'bg-white border-slate-200 text-slate-600 hover:border-red-400'}`}
                        >
                            {item}
                        </button>
                    ))}
                </div>

                {loading && (
                    <div className="flex flex-col items-center justify-center py-24 gap-4">
                        <Loader2 className="animate-spin text-red-600" size={36} />
                        <p className="text-slate-500 font-bold">Đang tải danh sách đề...</p>
                    </div>
                )}

                {!loading && error && (
                    <div className="flex flex-col items-center justify-center py-20 gap-4 text-center">
                        <AlertCircle size={40} className="text-red-500" />
                        <p className="text-slate-700 font-bold">{error}</p>
                        {error.includes('đăng nhập') ? (
                            <button
                                onClick={() => navigate('/dang-nhap')}
                                className="px-6 py-3 bg-red-600 text-white rounded-xl font-black"
                            >
                                Đăng nhập
                            </button>
                        ) : (
                            <button
                                onClick={loadExams}
                                className="px-6 py-3 bg-slate-900 text-white rounded-xl font-black"
                            >
                                Thử lại
                            </button>
                        )}
                    </div>
                )}

                {!loading && !error && exams.length === 0 && (
                    <div className="bg-white rounded-[2rem] border border-slate-100 p-16 text-center">
                        <Layers3 size={48} className="mx-auto mb-5 text-slate-300" />
                        <h2 className="text-xl font-black text-slate-800">Chưa có đề thi được xuất bản</h2>
                        <p className="mt-2 text-slate-500">
                            {level ? `Không tìm thấy đề thi cấp ${level}.` : 'Danh sách đề thi đang được cập nhật.'}
                        </p>
                    </div>
                )}

                {!loading && !error && exams.length > 0 && (
                    <>
                        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
                            {exams.map((exam) => (
                                <article
                                    key={exam.id}
                                    className="bg-white border border-slate-100 rounded-[1.5rem] p-6 shadow-sm hover:shadow-xl transition-all"
                                >
                                    <div className="flex items-start justify-between gap-3 mb-5">
                                        <span className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-black">
                                            {exam.level}
                                        </span>
                                        {formatPublishedDate(exam.publishedAt) && (
                                            <span className="text-xs font-bold text-slate-400">
                                                Cập nhật {formatPublishedDate(exam.publishedAt)}
                                            </span>
                                        )}
                                    </div>
                                    <h2 className="text-xl font-black text-slate-900 leading-tight min-h-12">
                                        {exam.title}
                                    </h2>
                                    {exam.description && (
                                        <p className="mt-3 text-sm text-slate-500 line-clamp-3">{exam.description}</p>
                                    )}
                                    <div className="grid grid-cols-2 gap-3 mt-6">
                                        <div className="rounded-xl bg-slate-50 px-3 py-3">
                                            <Layers3 size={16} className="text-red-500 mb-2" />
                                            <p className="text-xs text-slate-400 font-bold">Section</p>
                                            <p className="font-black text-slate-800">{exam.sectionCount}</p>
                                        </div>
                                        <div className="rounded-xl bg-slate-50 px-3 py-3">
                                            <Clock3 size={16} className="text-orange-500 mb-2" />
                                            <p className="text-xs text-slate-400 font-bold">Câu hỏi</p>
                                            <p className="font-black text-slate-800">{exam.questionCount}</p>
                                        </div>
                                    </div>
                                    <button
                                        onClick={() => navigate(`/thi-thu-JLPT/mock-test/${exam.id}`)}
                                        className="mt-6 w-full py-3 rounded-xl bg-slate-900 text-white font-black hover:bg-red-600 transition-colors"
                                    >
                                        Xem chi tiết
                                    </button>
                                </article>
                            ))}
                        </div>

                        {meta.totalPages > 1 && (
                            <div className="flex items-center justify-center gap-3 mt-10">
                                <button
                                    disabled={page <= 1}
                                    onClick={() => updateFilter(level, page - 1)}
                                    className="w-11 h-11 rounded-xl border border-slate-200 bg-white flex items-center justify-center disabled:opacity-40"
                                >
                                    <ChevronLeft size={20} />
                                </button>
                                <span className="px-4 py-2 text-sm font-black text-slate-600">
                                    Trang {meta.page} / {meta.totalPages}
                                </span>
                                <button
                                    disabled={page >= meta.totalPages}
                                    onClick={() => updateFilter(level, page + 1)}
                                    className="w-11 h-11 rounded-xl border border-slate-200 bg-white flex items-center justify-center disabled:opacity-40"
                                >
                                    <ChevronRight size={20} />
                                </button>
                            </div>
                        )}
                    </>
                )}
            </div>
        </div>
    );
};

export default MockExamList;
