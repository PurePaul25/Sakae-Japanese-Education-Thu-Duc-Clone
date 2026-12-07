import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    AlertTriangle,
    ArrowLeft,
    BookOpen,
    ChevronLeft,
    ChevronRight,
    Loader2,
    Pencil,
    Plus,
    Search,
    Trash2,
    X,
} from 'lucide-react';
import {
    adminGetSets,
    adminGetSetById,
    adminCreateSet,
    adminUpdateSet,
    adminDeleteSet,
    adminGetPassages,
    adminGetPassageById,
    adminCreatePassage,
    adminUpdatePassage,
    adminDeletePassage,
    adminGetQuestionById,
    adminCreateQuestion,
    adminUpdateQuestion,
    adminDeleteQuestion,
} from '../../services/jlptPracticeService';
import { useToast } from '../../contexts/ToastContext';
import JlptRichTextEditor from '../jlpt/JlptRichTextEditor';
import JlptContentRenderer from '../jlpt/JlptContentRenderer';

const LEVELS = ['N5', 'N4', 'N3', 'N2', 'N1'];
const OPTION_LABELS = ['A', 'B', 'C', 'D'];
const MODAL_DURATION = 300;

const extractError = (error) => {
    const message = error?.response?.data?.message;
    if (Array.isArray(message)) return message.join(', ');
    return typeof message === 'string' ? message : 'Có lỗi xảy ra. Vui lòng thử lại.';
};

const passageBelongsToSet = (passage, setId) => {
    if (passage.practiceSetId) return passage.practiceSetId === setId;
    const linkedSetIds = [
        ...new Set((passage.questions ?? []).map((question) => question.practiceSetId).filter(Boolean)),
    ];
    return linkedSetIds.length === 1 && linkedSetIds[0] === setId;
};

const useBodyScrollLock = (enabled) => {
    useEffect(() => {
        if (!enabled) return;
        const previousOverflow = document.body.style.overflow;
        const previousPaddingRight = document.body.style.paddingRight;
        const previousHtmlOverflow = document.documentElement.style.overflow;
        const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
        document.body.style.overflow = 'hidden';
        document.body.style.paddingRight = `${scrollbarWidth > 0 ? scrollbarWidth : 0}px`;
        document.documentElement.style.overflow = 'hidden';
        return () => {
            document.body.style.overflow = previousOverflow;
            document.body.style.paddingRight = previousPaddingRight;
            document.documentElement.style.overflow = previousHtmlOverflow;
        };
    }, [enabled]);
};

const DeleteConfirmModal = ({ target, show, onConfirm, onCancel, loading }) => {
    useBodyScrollLock(show);
    if (!target) return null;

    const { entity, item } = target;
    const labels = {
        set: {
            title: 'chủ đề đọc hiểu',
            subject: `Chủ đề "${item.title}"`,
            warning: 'Nếu chủ đề còn đoạn văn hoặc câu hỏi liên kết, hệ thống sẽ từ chối xóa để bảo toàn dữ liệu.',
        },
        passage: {
            title: 'đoạn văn',
            subject: `Đoạn văn "${item.title || `Đoạn văn ${item.order || ''}`}"`,
            warning: 'Không thể xóa đoạn văn khi còn câu hỏi liên kết. Hãy xóa các câu hỏi trước.',
        },
        question: {
            title: 'câu hỏi',
            subject: `Câu hỏi ${item.order || ''}`.trim(),
            warning: 'Hành động này không thể hoàn tác. Các đáp án và giải thích liên quan cũng sẽ bị xóa.',
        },
    }[entity];

    return (
        <div
            className={`fixed inset-0 z-[70] flex items-center justify-center p-5 transition-opacity duration-300 ${show ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
        >
            <div
                className={`absolute inset-0 bg-black/70 transition-opacity duration-300 ${show ? 'opacity-100' : 'opacity-0'}`}
            />
            <div
                className={`relative w-full max-w-2xl rounded-2xl bg-white p-6 shadow-2xl transition-all duration-300 dark:bg-slate-900 ${
                    show ? 'translate-y-0 scale-100 opacity-100' : 'translate-y-4 scale-95 opacity-0'
                }`}
            >
                <div className="flex flex-col items-center gap-4 text-center">
                    <div className="flex h-16 w-16 items-center justify-center rounded-full bg-red-100 dark:bg-red-900/30">
                        <Trash2 size={32} className="text-red-600" />
                    </div>
                    <div>
                        <h3 className="mb-1 text-3xl font-bold text-slate-800 dark:text-white">
                            Xóa vĩnh viễn {labels.title}?
                        </h3>
                        <p className="leading-relaxed text-slate-500 dark:text-slate-400">
                            <span className="font-semibold text-slate-700 dark:text-slate-200">{labels.subject}</span>{' '}
                            sẽ bị xóa khỏi hệ thống.
                        </p>
                        <div className="mt-3 rounded-xl border border-red-100 bg-red-50 p-3 text-left text-sm dark:border-red-900/30 dark:bg-red-950/40">
                            <p className="mb-1 font-semibold text-red-700 dark:text-red-300">
                                Cảnh báo an toàn dữ liệu:
                            </p>
                            <p className="leading-normal text-red-600 dark:text-red-400">{labels.warning}</p>
                        </div>
                    </div>
                    <div className="flex w-full gap-3">
                        <button
                            type="button"
                            onClick={onCancel}
                            disabled={loading || !show}
                            className="flex-1 rounded-xl border cursor-pointer border-slate-200 px-4 py-2.5 font-semibold text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
                        >
                            Hủy
                        </button>
                        <button
                            type="button"
                            onClick={onConfirm}
                            disabled={loading || !show}
                            className="flex-1 rounded-xl cursor-pointer bg-red-600 px-4 py-2.5 font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-60"
                        >
                            {loading ? (
                                <span className="flex items-center justify-center gap-2">
                                    <Loader2 size={14} className="animate-spin" /> Đang xóa...
                                </span>
                            ) : (
                                'Xóa vĩnh viễn'
                            )}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

const Breadcrumb = ({ setItem, passage, question, onReading, onSet, onPassage }) => (
    <nav className="mb-4 flex flex-wrap items-center gap-1.5 text-sm animate-in fade-in duration-200">
        <button
            onClick={onReading}
            className="cursor-pointer font-semibold text-red-600 transition-colors hover:text-red-700 hover:underline"
        >
            Đọc hiểu
        </button>
        {setItem && (
            <>
                <ChevronRight size={14} className="text-slate-400" />
                <button
                    onClick={() => onSet(setItem)}
                    className="cursor-pointer font-semibold text-slate-600 transition-colors hover:text-red-600 dark:text-slate-300"
                >
                    {setItem.title}
                </button>
            </>
        )}
        {passage && (
            <>
                <ChevronRight size={14} className="text-slate-400" />
                <button
                    onClick={() => onPassage(passage)}
                    className="cursor-pointer font-semibold text-slate-600 transition-colors hover:text-red-600 dark:text-slate-300"
                >
                    {passage.title || `Đoạn văn ${passage.order || ''}`}
                </button>
            </>
        )}
        {question && (
            <>
                <ChevronRight size={14} className="text-slate-400" />
                <span className="text-slate-500">Câu hỏi {question.order || ''}</span>
            </>
        )}
    </nav>
);

const Modal = ({ title, children, onClose, wide = false, show }) => {
    useBodyScrollLock(show);
    return (
        <div
            className={`fixed inset-0 z-[70] flex items-center justify-center p-4 transition-opacity duration-300 ${
                show ? 'opacity-100' : 'pointer-events-none opacity-0'
            }`}
        >
            <button
                type="button"
                className={`absolute inset-0 cursor-pointer bg-black/70 transition-opacity duration-300 ${show ? 'opacity-100' : 'opacity-0'}`}
                onClick={onClose}
                aria-label="Đóng hộp thoại"
            />
            <div
                onClick={(event) => event.stopPropagation()}
                className={`relative max-h-[92vh] w-full ${wide ? 'max-w-3xl' : 'max-w-lg'} overflow-y-auto rounded-2xl bg-white shadow-2xl transition-all duration-300 dark:bg-slate-900 ${
                    show ? 'translate-y-0 scale-100 opacity-100' : 'translate-y-4 scale-95 opacity-0'
                }`}
            >
                <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                    <h3 className="text-lg font-bold text-slate-800 dark:text-white">{title}</h3>
                    <button
                        type="button"
                        onClick={onClose}
                        className="cursor-pointer rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-100 dark:hover:bg-slate-800"
                        aria-label="Đóng"
                    >
                        <X size={18} />
                    </button>
                </div>
                {children}
            </div>
        </div>
    );
};

const AdminJlptReadingHierarchy = ({ setId, passageId, questionId }) => {
    const navigate = useNavigate();
    const { addToast } = useToast();
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [sets, setSets] = useState([]);
    const [passages, setPassages] = useState([]);
    const [setItem, setSetItem] = useState(null);
    const [passage, setPassage] = useState(null);
    const [questions, setQuestions] = useState([]);
    const [question, setQuestion] = useState(null);
    const [search, setSearch] = useState('');
    const [levelFilter, setLevelFilter] = useState('');
    const [passageAssignments, setPassageAssignments] = useState({});

    const [modal, setModal] = useState(null);
    const [modalVisible, setModalVisible] = useState(false);
    const modalOpenTimerRef = useRef(null);
    const modalCloseTimerRef = useRef(null);
    const [setForm, setSetForm] = useState({ level: 'N5', title: '' });
    const [passageForm, setPassageForm] = useState({
        title: '',
        passage: '',
        passageTranslation: '',
        imageUrl: '',
        order: '',
    });
    const [questionForm, setQuestionForm] = useState(null);
    const [saving, setSaving] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [initialQuestionJson, setInitialQuestionJson] = useState('');

    const basePath = '/admin/dashboard/doc-hieu';

    const goSetList = () => navigate(basePath);
    const goSet = (item) => navigate(item ? `${basePath}/${item.id}` : basePath);
    const goPassage = (item) => navigate(setItem ? `${basePath}/${setItem.id}/${item.id}` : basePath);

    const load = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const [setsData, passagesData] = await Promise.all([
                adminGetSets({ category: 'READING', limit: 500 }),
                adminGetPassages(),
            ]);
            const setItems = setsData?.items ?? [];
            const passageItems = Array.isArray(passagesData) ? passagesData : [];
            setSets(setItems);
            setPassages(passageItems);

            if (setId) {
                let foundSet = setItems.find((item) => item.id === setId);
                if (!foundSet) {
                    const legacyPassage = passageItems.find((item) => item.id === setId);
                    if (legacyPassage) {
                        const linkedSetIds = [
                            ...new Set((legacyPassage.questions ?? []).map((q) => q.practiceSetId).filter(Boolean)),
                        ];
                        const linkedSetId =
                            legacyPassage.practiceSetId || (linkedSetIds.length === 1 ? linkedSetIds[0] : null);
                        if (linkedSetId) navigate(`${basePath}/${linkedSetId}/${legacyPassage.id}`, { replace: true });
                        else
                            setError(
                                linkedSetIds.length > 1
                                    ? 'Đoạn văn này có câu hỏi thuộc nhiều chủ đề; hãy gán lại thủ công từ danh sách Đọc hiểu.'
                                    : 'Đoạn văn cũ chưa được gán vào chủ đề đọc hiểu.',
                            );
                        setLoading(false);
                        return;
                    }
                    if (!legacyPassage) {
                        const exactSet = await adminGetSetById(setId);
                        if (exactSet?.category === 'READING') foundSet = exactSet;
                        else {
                            setError('Không tìm thấy chủ đề đọc hiểu.');
                            setLoading(false);
                            return;
                        }
                    }
                }
                setSetItem(foundSet);
                if (passageId) {
                    const foundPassage = await adminGetPassageById(passageId);
                    setPassage(foundPassage);
                    const belongsToSet = passageBelongsToSet(foundPassage, foundSet.id);
                    if (!belongsToSet) {
                        setError('Đoạn văn không thuộc chủ đề đọc hiểu đang chọn.');
                        return;
                    }
                    setQuestions(foundPassage.questions ?? []);
                    if (questionId) {
                        const foundQuestion = await adminGetQuestionById(questionId);
                        if (foundQuestion.readingPassageId !== foundPassage.id) {
                            setError('Câu hỏi không thuộc đoạn văn đang chọn.');
                            return;
                        }
                        const questionBelongsToSet =
                            foundQuestion.practiceSetId === foundSet.id ||
                            (!foundQuestion.practiceSetId && foundPassage.practiceSetId === foundSet.id);
                        if (!questionBelongsToSet) {
                            setError('Câu hỏi không thuộc chủ đề đọc hiểu đang chọn.');
                            return;
                        }
                        setQuestion(foundQuestion);
                        const nextForm = {
                            content: foundQuestion.content || '',
                            explanation: foundQuestion.explanation || '',
                            options: (foundQuestion.options ?? [])
                                .slice()
                                .sort((a, b) => a.order - b.order)
                                .map((option) => ({
                                    content: option.content || '',
                                    isCorrect: !!option.isCorrect,
                                    order: option.order,
                                    id: option.id,
                                })),
                            order: foundQuestion.order || 1,
                            isActive: foundQuestion.isActive !== false,
                        };
                        setQuestionForm(nextForm);
                        setInitialQuestionJson(JSON.stringify(nextForm));
                    }
                }
            }
        } catch (err) {
            setError(extractError(err));
        } finally {
            setLoading(false);
        }
    }, [basePath, setId, passageId, questionId, navigate]);

    useEffect(() => {
        void load();
    }, [load]);

    useEffect(
        () => () => {
            if (modalOpenTimerRef.current) window.clearTimeout(modalOpenTimerRef.current);
            if (modalCloseTimerRef.current) window.clearTimeout(modalCloseTimerRef.current);
        },
        [],
    );

    const openModal = (nextModal) => {
        if (modalOpenTimerRef.current) window.clearTimeout(modalOpenTimerRef.current);
        if (modalCloseTimerRef.current) window.clearTimeout(modalCloseTimerRef.current);
        setModal(nextModal);
        setModalVisible(false);
        modalOpenTimerRef.current = window.setTimeout(() => {
            setModalVisible(true);
            modalOpenTimerRef.current = null;
        }, 10);
    };

    const closeModal = (afterClose) => {
        if (modalOpenTimerRef.current) window.clearTimeout(modalOpenTimerRef.current);
        setModalVisible(false);
        if (modalCloseTimerRef.current) window.clearTimeout(modalCloseTimerRef.current);
        modalCloseTimerRef.current = window.setTimeout(() => {
            setModal(null);
            modalCloseTimerRef.current = null;
            afterClose?.();
        }, MODAL_DURATION);
    };

    useEffect(() => {
        const onBeforeUnload = (event) => {
            if (!questionId || !questionForm || JSON.stringify(questionForm) === initialQuestionJson) {
                return;
            }
            event.preventDefault();
            event.returnValue = '';
        };
        window.addEventListener('beforeunload', onBeforeUnload);
        return () => window.removeEventListener('beforeunload', onBeforeUnload);
    }, [questionId, questionForm, initialQuestionJson]);

    const navigateGuarded = (target) => {
        if (questionId && questionForm && JSON.stringify(questionForm) !== initialQuestionJson) {
            if (!window.confirm('Bạn có thay đổi chưa lưu. Bạn có chắc muốn rời trang?')) return;
        }
        navigate(target);
    };

    const setPassagesForItem = useMemo(() => {
        if (!setItem) return [];
        return passages.filter((item) => passageBelongsToSet(item, setItem.id));
    }, [passages, setItem]);

    const unassignedPassages = useMemo(() => passages.filter((item) => !item.practiceSetId), [passages]);

    const filteredSets = useMemo(
        () =>
            sets.filter((item) => {
                if (levelFilter && item.level !== levelFilter) return false;
                if (search && !`${item.title} ${item.description || ''}`.toLowerCase().includes(search.toLowerCase()))
                    return false;
                return item.category === 'READING';
            }),
        [sets, levelFilter, search],
    );

    const openSetModal = (item = null) => {
        if (item)
            setSetForm({
                level: item.level,
                title: item.title,
            });
        else setSetForm({ level: 'N5', title: '' });
        openModal({ type: 'set', item });
    };

    const openPassageModal = (item = null) => {
        if (item)
            setPassageForm({
                title: item.title || '',
                passage: item.passage || '',
                passageTranslation: item.passageTranslation || '',
                imageUrl: item.imageUrl || '',
                order: item.order ?? '',
            });
        else {
            setPassageForm({
                title: '',
                passage: '',
                passageTranslation: '',
                imageUrl: '',
                order: '',
            });
        }
        openModal({ type: 'passage', item });
    };

    const openQuestionModal = (item = null) => {
        const options = item
            ? (item.options ?? [])
                  .slice()
                  .sort((a, b) => a.order - b.order)
                  .slice(0, 4)
                  .map((option) => ({
                      content: option.content || '',
                      isCorrect: !!option.isCorrect,
                      order: option.order,
                  }))
            : [];
        while (options.length < 4) {
            options.push({
                content: '',
                isCorrect: options.length === 0,
                order: options.length + 1,
            });
        }
        const nextForm = item
            ? {
                  content: item.content || '',
                  explanation: item.explanation || '',
                  order: item.order ?? '',
                  isActive: item.isActive !== false,
                  options,
              }
            : {
                  content: '',
                  explanation: '',
                  order: '',
                  isActive: true,
                  options: OPTION_LABELS.map((_, index) => ({
                      content: '',
                      isCorrect: index === 0,
                      order: index + 1,
                  })),
              };
        setQuestionForm(nextForm);
        setInitialQuestionJson(item ? JSON.stringify(nextForm) : '');
        openModal({ type: 'question', item });
    };

    const saveSet = async (event) => {
        event.preventDefault();
        if (!setForm.title.trim()) return addToast('Vui lòng nhập tên chủ đề đọc hiểu.', 'error');
        setSaving(true);
        try {
            if (modal.item) {
                await adminUpdateSet(modal.item.id, {
                    title: setForm.title.trim(),
                    isActive: modal.item.isActive,
                });
            } else {
                await adminCreateSet({
                    level: setForm.level,
                    category: 'READING',
                    title: setForm.title.trim(),
                    isActive: true,
                });
            }
            addToast('Đã lưu chủ đề đọc hiểu.', 'success');
            closeModal(() => {
                void load();
            });
        } catch (err) {
            addToast(extractError(err), 'error');
        } finally {
            setSaving(false);
        }
    };

    const savePassageSafe = async (event) => {
        event.preventDefault();
        if (!passageForm.passage.trim()) return addToast('Vui lòng nhập nội dung đoạn văn.', 'error');
        if (
            passageForm.order !== '' &&
            (!Number.isInteger(Number(passageForm.order)) || Number(passageForm.order) < (modal.item ? 0 : 1))
        ) {
            return addToast(`Thứ tự phải là số nguyên từ ${modal.item ? 0 : 1} trở lên.`, 'error');
        }
        setSaving(true);
        try {
            const payload = {
                title: passageForm.title.trim() || undefined,
                passage: passageForm.passage.trim(),
                passageTranslation: passageForm.passageTranslation.trim() || undefined,
                imageUrl: passageForm.imageUrl.trim() || null,
                practiceSetId: setItem.id,
                ...(passageForm.order !== '' && { order: Number(passageForm.order) }),
            };
            if (modal.item) await adminUpdatePassage(modal.item.id, payload);
            else await adminCreatePassage({ level: setItem.level, questions: [], ...payload });
            addToast('Đã lưu đoạn văn.', 'success');
            closeModal(() => {
                void load();
            });
        } catch (err) {
            addToast(extractError(err), 'error');
        } finally {
            setSaving(false);
        }
    };

    const saveQuestion = async (event) => {
        event.preventDefault();
        if (!questionForm.content.trim()) return addToast('Vui lòng nhập nội dung câu hỏi.', 'error');
        if (
            questionForm.order !== '' &&
            (!Number.isInteger(Number(questionForm.order)) || Number(questionForm.order) < (modal.item ? 0 : 1))
        ) {
            return addToast(`Thứ tự phải là số nguyên từ ${modal.item ? 0 : 1} trở lên.`, 'error');
        }
        if (questionForm.options.some((option) => !option.content.trim()))
            return addToast('Vui lòng nhập đủ 4 đáp án.', 'error');
        if (questionForm.options.filter((option) => option.isCorrect).length !== 1)
            return addToast('Chọn đúng một đáp án đúng.', 'error');
        if (!questionForm.explanation.trim()) return addToast('Vui lòng nhập giải thích đáp án.', 'error');
        setSaving(true);
        try {
            const payload = {
                content: questionForm.content.trim(),
                explanation: questionForm.explanation.trim() || undefined,
                options: questionForm.options.map(({ content, isCorrect, order }) => ({
                    content,
                    isCorrect,
                    order,
                })),
                isActive: questionForm.isActive,
                ...(questionForm.order !== '' && { order: Number(questionForm.order) }),
            };
            if (modal.item) {
                await adminUpdateQuestion(modal.item.id, payload);
                addToast('Đã cập nhật câu hỏi.', 'success');
            } else {
                await adminCreateQuestion({
                    ...payload,
                    level: setItem.level,
                    category: 'READING',
                    practiceSetId: setItem.id,
                    readingPassageId: passage.id,
                });
                addToast('Đã tạo câu hỏi.', 'success');
            }
            closeModal(() => {
                setQuestionForm(null);
                setInitialQuestionJson('');
                void load();
            });
        } catch (err) {
            addToast(extractError(err), 'error');
        } finally {
            setSaving(false);
        }
    };

    const openDeleteModal = (entity, item) => {
        openModal({ type: 'delete', entity, item });
    };

    const confirmDelete = async () => {
        if (modal?.type !== 'delete') return;
        const { entity, item } = modal;
        setDeleting(true);
        try {
            if (entity === 'set') {
                await adminDeleteSet(item.id);
                setSets((current) => current.filter((set) => set.id !== item.id));
                addToast('Đã xóa chủ đề đọc hiểu.', 'success');
                closeModal(() => {
                    void load();
                });
            } else if (entity === 'passage') {
                await adminDeletePassage(item.id);
                setPassages((current) => current.filter((passageItem) => passageItem.id !== item.id));
                addToast('Đã xóa đoạn văn.', 'success');
                closeModal(() => {
                    void load();
                });
            } else {
                await adminDeleteQuestion(item.id);
                setQuestions((current) => current.filter((questionItem) => questionItem.id !== item.id));
                addToast('Đã xóa câu hỏi.', 'success');
                closeModal(() => {
                    navigate(`${basePath}/${setItem.id}/${passage.id}`);
                });
            }
        } catch (err) {
            addToast(extractError(err), 'error');
        } finally {
            setDeleting(false);
        }
    };

    const assignPassage = async (item) => {
        const targetSetId = passageAssignments[item.id];
        if (!targetSetId) return;
        try {
            await adminUpdatePassage(item.id, { practiceSetId: targetSetId });
            addToast('Đã gán đoạn văn vào chủ đề.', 'success');
            setPassageAssignments((current) => ({ ...current, [item.id]: '' }));
            await load();
        } catch (err) {
            addToast(extractError(err), 'error');
        }
    };

    const saveQuestionDetail = async () => {
        if (!questionForm.content.trim()) return addToast('Vui lòng nhập nội dung câu hỏi.', 'error');
        if (questionForm.options.some((option) => !option.content.trim()))
            return addToast('Vui lòng nhập đủ 4 đáp án.', 'error');
        if (questionForm.options.filter((option) => option.isCorrect).length !== 1)
            return addToast('Chọn đúng một đáp án đúng.', 'error');
        if (!questionForm.explanation.trim()) return addToast('Vui lòng nhập giải thích đáp án.', 'error');
        setSaving(true);
        try {
            await adminUpdateQuestion(question.id, {
                content: questionForm.content,
                explanation: questionForm.explanation,
                options: questionForm.options,
                order: Number(questionForm.order),
                isActive: questionForm.isActive,
                practiceSetId: setItem.id,
                readingPassageId: passage.id,
            });
            setInitialQuestionJson(JSON.stringify(questionForm));
            addToast('Đã lưu câu hỏi.', 'success');
            await load();
        } catch (err) {
            addToast(extractError(err), 'error');
        } finally {
            setSaving(false);
        }
    };

    if (loading)
        return (
            <div className="flex min-h-[400px] items-center justify-center">
                <Loader2 className="animate-spin text-red-600" size={32} />
            </div>
        );

    if (error && (passageId || questionId || !setId || (setId && !setItem))) {
        const backTarget =
            questionId && setId && passageId
                ? `${basePath}/${setId}/${passageId}`
                : passageId && setId
                  ? `${basePath}/${setId}`
                  : basePath;
        return (
            <div className="rounded-xl border border-red-200 bg-red-50 p-5 dark:border-red-900/50 dark:bg-red-950/30">
                <p className="font-semibold text-red-700 dark:text-red-300">{error}</p>
                <button
                    onClick={() => navigate(backTarget)}
                    className="mt-3 cursor-pointer text-sm font-semibold text-red-700 underline dark:text-red-300"
                >
                    Quay lại danh sách
                </button>
            </div>
        );
    }

    const modalView =
        modal &&
        (modal.type === 'delete' ? (
            <DeleteConfirmModal
                target={modal}
                show={modalVisible}
                onConfirm={confirmDelete}
                onCancel={() => !deleting && closeModal()}
                loading={deleting}
            />
        ) : modal.type === 'set' ? (
            <Modal
                title={modal.item ? 'Chỉnh sửa chủ đề đọc hiểu' : 'Tạo chủ đề đọc hiểu'}
                onClose={closeModal}
                show={modalVisible}
            >
                <form onSubmit={saveSet} className="space-y-4 p-5">
                    <div className="rounded-xl border border-blue-100 bg-blue-50 p-3 text-sm text-blue-800 dark:border-blue-900/40 dark:bg-blue-950/30 dark:text-blue-200">
                        Chỉ cần tạo chủ đề trước. Sau đó, bạn có thể thêm nhiều đoạn văn và tạo câu hỏi riêng cho từng
                        đoạn.
                    </div>
                    <div>
                        <label className="mb-1 block text-sm font-semibold">Cấp độ JLPT</label>
                        <select
                            disabled={!!modal.item}
                            value={setForm.level}
                            onChange={(event) => {
                                const level = event.target.value;
                                setSetForm((form) => ({
                                    ...form,
                                    level,
                                }));
                            }}
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm transition duration-200 focus:border-red-400 focus:outline-none focus:ring-2 focus:ring-red-400 dark:border-slate-700 dark:bg-slate-800"
                        >
                            {LEVELS.map((level) => (
                                <option key={level} value={level}>
                                    {level}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className="mb-1 block text-sm font-semibold">Tiêu đề chủ đề *</label>
                        <input
                            value={setForm.title}
                            onChange={(event) => setSetForm((form) => ({ ...form, title: event.target.value }))}
                            maxLength={200}
                            required
                            placeholder="Ví dụ: Luyện đọc N5 - Chủ đề đời sống"
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm transition duration-200 focus:border-red-400 focus:outline-none focus:ring-2 focus:ring-red-400 dark:border-slate-700 dark:bg-slate-800"
                        />
                    </div>
                    <div className="flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                        <button
                            type="button"
                            onClick={closeModal}
                            className="rounded-xl border border-slate-200 px-4 py-2 text-sm cursor-pointer font-semibold transition-colors hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                        >
                            Hủy
                        </button>
                        <button
                            disabled={saving}
                            className="rounded-xl bg-red-600 px-5 py-2 text-sm cursor-pointer font-semibold text-white shadow-sm shadow-red-200 transition-all hover:bg-red-700 active:scale-[0.98] disabled:opacity-60 dark:shadow-none"
                        >
                            {saving ? 'Đang lưu...' : 'Lưu'}
                        </button>
                    </div>
                </form>
            </Modal>
        ) : modal.type === 'passage' ? (
            <Modal
                title={modal.item ? 'Chỉnh sửa đoạn văn' : 'Thêm đoạn văn vào chủ đề'}
                onClose={closeModal}
                show={modalVisible}
                wide
            >
                <form onSubmit={savePassageSafe} className="space-y-4 p-5">
                    <p className="rounded-xl border border-blue-100 bg-blue-50 p-3 text-sm text-blue-800 dark:border-blue-900/40 dark:bg-blue-950/30 dark:text-blue-200">
                        Mỗi đoạn văn được quản lý riêng và có thể chứa nhiều câu hỏi. Hãy lưu đoạn văn trước, rồi thêm
                        câu hỏi ở bước tiếp theo.
                    </p>
                    <div>
                        <label className="mb-1 block text-sm font-semibold">Tiêu đề đoạn văn (không bắt buộc)</label>
                        <input
                            value={passageForm.title}
                            onChange={(event) => setPassageForm((form) => ({ ...form, title: event.target.value }))}
                            maxLength={200}
                            placeholder="Ví dụ: Một ngày ở trường"
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm transition duration-200 focus:border-red-400 focus:outline-none focus:ring-2 focus:ring-red-400 dark:border-slate-700 dark:bg-slate-800"
                        />
                    </div>
                    <div>
                        <label className="mb-1 block text-sm font-semibold">Nội dung đoạn văn tiếng Nhật *</label>
                        <p className="mb-2 text-xs text-slate-500">
                            Dán toàn bộ đoạn văn vào đây. Có thể kéo góc dưới để mở rộng khung nhập.
                        </p>
                        <textarea
                            value={passageForm.passage}
                            onChange={(event) => setPassageForm((form) => ({ ...form, passage: event.target.value }))}
                            rows={12}
                            required
                            placeholder="Nhập hoặc dán nội dung đoạn văn tiếng Nhật..."
                            className="min-h-64 w-full resize-y rounded-xl border border-slate-200 bg-white px-3 py-3 text-base leading-7 transition duration-200 focus:border-red-400 focus:outline-none focus:ring-2 focus:ring-red-400 dark:border-slate-700 dark:bg-slate-800"
                        />
                    </div>
                    <div>
                        <label className="mb-1 block text-sm font-semibold">Bản dịch tiếng Việt (không bắt buộc)</label>
                        <textarea
                            value={passageForm.passageTranslation}
                            onChange={(event) =>
                                setPassageForm((form) => ({ ...form, passageTranslation: event.target.value }))
                            }
                            rows={6}
                            placeholder="Nhập bản dịch để tiện đối chiếu khi biên soạn..."
                            className="min-h-36 w-full resize-y rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm leading-6 transition duration-200 focus:border-red-400 focus:outline-none focus:ring-2 focus:ring-red-400 dark:border-slate-700 dark:bg-slate-800"
                        />
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                            <label className="mb-1 block text-sm font-semibold">URL ảnh</label>
                            <input
                                value={passageForm.imageUrl}
                                onChange={(event) =>
                                    setPassageForm((form) => ({ ...form, imageUrl: event.target.value }))
                                }
                                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm transition duration-200 focus:border-red-400 focus:outline-none focus:ring-2 focus:ring-red-400 dark:border-slate-700 dark:bg-slate-800"
                            />
                        </div>
                        <div>
                            <label className="mb-1 block text-sm font-semibold">
                                Thứ tự{' '}
                                <span className="font-normal text-slate-400">
                                    {modal.item ? '(để trống để giữ nguyên)' : '(để trống để tự động)'}
                                </span>
                            </label>
                            <input
                                type="number"
                                min="1"
                                value={passageForm.order}
                                onChange={(event) => setPassageForm((form) => ({ ...form, order: event.target.value }))}
                                placeholder={modal.item ? 'Nhập thứ tự' : 'Backend tự cấp'}
                                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm transition duration-200 focus:border-red-400 focus:outline-none focus:ring-2 focus:ring-red-400 dark:border-slate-700 dark:bg-slate-800"
                            />
                        </div>
                    </div>
                    <div className="flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                        <button
                            type="button"
                            onClick={closeModal}
                            className="cursor-pointer rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold transition-colors hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                        >
                            Hủy
                        </button>
                        <button
                            disabled={saving}
                            className="cursor-pointer rounded-xl bg-red-600 px-5 py-2 text-sm font-semibold text-white shadow-sm shadow-red-200 transition-all hover:bg-red-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 dark:shadow-none"
                        >
                            {saving ? 'Đang lưu...' : 'Lưu'}
                        </button>
                    </div>
                </form>
            </Modal>
        ) : (
            <Modal
                title={modal.item ? 'Chỉnh sửa câu hỏi' : 'Thêm câu hỏi cho đoạn văn'}
                onClose={closeModal}
                show={modalVisible}
                wide
            >
                {questionForm && (
                    <form onSubmit={saveQuestion} className="space-y-4 p-5">
                        <p className="rounded-xl border border-blue-100 bg-blue-50 p-3 text-sm text-blue-800 dark:border-blue-900/40 dark:bg-blue-950/30 dark:text-blue-200">
                            Câu hỏi này sẽ gắn với đoạn văn “{passage?.title || `Đoạn văn ${passage?.order || ''}`}”.
                            Nhập đủ 4 đáp án, chọn một đáp án đúng bằng nút A–D và ghi giải thích.
                        </p>
                        <div>
                            <label className="mb-1 block text-sm font-semibold text-slate-700 dark:text-slate-300">
                                Nội dung câu hỏi *
                            </label>
                            <JlptRichTextEditor
                                value={questionForm.content}
                                onChange={(content) => setQuestionForm((form) => ({ ...form, content }))}
                                placeholder="Nội dung câu hỏi..."
                                minHeight="120px"
                            />
                        </div>
                        <div>
                            <label className="mb-1 block text-sm font-semibold text-slate-700 dark:text-slate-300">
                                Thứ tự{' '}
                                <span className="font-normal text-slate-400">
                                    {modal.item ? '(để trống để giữ nguyên)' : '(để trống để backend tự cấp)'}
                                </span>
                            </label>
                            <input
                                type="number"
                                min="1"
                                value={questionForm.order}
                                onChange={(event) =>
                                    setQuestionForm((form) => ({ ...form, order: event.target.value }))
                                }
                                placeholder={modal.item ? 'Nhập thứ tự' : 'Backend tự cấp'}
                                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm transition duration-200 focus:border-red-400 focus:outline-none focus:ring-2 focus:ring-red-400 dark:border-slate-700 dark:bg-slate-800"
                            />
                        </div>
                        <div className="space-y-2">
                            <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">4 đáp án *</p>
                            <p className="text-xs text-slate-500">Bấm vào chữ cái A–D để đánh dấu đáp án đúng.</p>
                            {questionForm.options.map((option, index) => (
                                <div key={index} className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setQuestionForm((form) => ({
                                                ...form,
                                                options: form.options.map((item, itemIndex) => ({
                                                    ...item,
                                                    isCorrect: itemIndex === index,
                                                })),
                                            }))
                                        }
                                        className={`h-8 w-8 cursor-pointer rounded-lg border-2 text-xs font-bold transition-colors ${option.isCorrect ? 'border-green-500 bg-green-500 text-white' : 'border-slate-200 text-slate-500 hover:border-green-400 dark:border-slate-700'}`}
                                        aria-label={`Đánh dấu đáp án ${OPTION_LABELS[index]} là đúng`}
                                    >
                                        {OPTION_LABELS[index]}
                                    </button>
                                    <input
                                        value={option.content}
                                        onChange={(event) =>
                                            setQuestionForm((form) => ({
                                                ...form,
                                                options: form.options.map((item, itemIndex) =>
                                                    itemIndex === index
                                                        ? { ...item, content: event.target.value }
                                                        : item,
                                                ),
                                            }))
                                        }
                                        placeholder={`Đáp án ${OPTION_LABELS[index]}`}
                                        className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm transition duration-200 focus:border-red-400 focus:outline-none focus:ring-2 focus:ring-red-400 dark:border-slate-700 dark:bg-slate-800"
                                    />
                                </div>
                            ))}
                        </div>
                        <div>
                            <label className="mb-1 block text-sm font-semibold text-slate-700 dark:text-slate-300">
                                Giải thích đáp án *
                            </label>
                            <JlptRichTextEditor
                                value={questionForm.explanation}
                                onChange={(explanation) => setQuestionForm((form) => ({ ...form, explanation }))}
                                placeholder="Giải thích vì sao đáp án được chọn là đúng..."
                                minHeight="100px"
                            />
                        </div>
                        {modal.item && (
                            <label className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-300">
                                <input
                                    type="checkbox"
                                    checked={questionForm.isActive}
                                    onChange={(event) =>
                                        setQuestionForm((form) => ({ ...form, isActive: event.target.checked }))
                                    }
                                    className="h-4 w-4 accent-red-600"
                                />
                                Câu hỏi đang hoạt động
                            </label>
                        )}
                        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                            <button
                                type="button"
                                onClick={closeModal}
                                className="cursor-pointer rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold transition-colors hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                            >
                                Hủy
                            </button>
                            <button
                                disabled={saving}
                                className="cursor-pointer rounded-xl bg-red-600 px-5 py-2 text-sm font-semibold text-white shadow-sm shadow-red-200 transition-all hover:bg-red-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 dark:shadow-none"
                            >
                                {saving ? 'Đang lưu...' : modal.item ? 'Lưu thay đổi' : 'Tạo câu hỏi'}
                            </button>
                        </div>
                    </form>
                )}
            </Modal>
        ));

    if (!setId) {
        return (
            <div>
                {modalView}
                <div className="mb-5">
                    <h2 className="text-2xl font-bold text-slate-800 dark:text-white">Quản lý Đọc hiểu</h2>
                    <p className="mt-1 text-sm text-slate-500">
                        Tạo chủ đề, thêm các đoạn văn, rồi gắn câu hỏi và đáp án cho từng đoạn.
                    </p>
                </div>
                <Breadcrumb setItem={null} onReading={goSetList} />
                <ol className="mb-4 grid gap-2 rounded-xl border border-slate-200 bg-white p-4 text-sm dark:border-slate-800 dark:bg-slate-900 sm:grid-cols-3">
                    <li>
                        <span className="font-bold text-red-600">1. Chủ đề</span>
                        <br />
                        Tạo tiêu đề và chọn cấp độ JLPT.
                    </li>
                    <li>
                        <span className="font-bold text-red-600">2. Đoạn văn</span>
                        <br />
                        Thêm một hoặc nhiều đoạn văn vào chủ đề.
                    </li>
                    <li>
                        <span className="font-bold text-red-600">3. Câu hỏi</span>
                        <br />
                        Mỗi đoạn có câu hỏi, 4 đáp án và giải thích.
                    </li>
                </ol>
                <div className="mb-4 flex flex-wrap gap-2">
                    <div className="relative min-w-[220px] flex-1">
                        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                            placeholder="Tìm chủ đề đọc hiểu..."
                            className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm transition duration-200 focus:border-red-400 focus:outline-none focus:ring-2 focus:ring-red-400 dark:border-slate-700 dark:bg-slate-900"
                        />
                    </div>
                    <select
                        value={levelFilter}
                        onChange={(event) => setLevelFilter(event.target.value)}
                        className="rounded-xl border border-slate-200 cursor-pointer bg-white px-3 py-2 text-sm transition duration-200 focus:border-red-400 focus:outline-none focus:ring-2 focus:ring-red-400 dark:border-slate-700 dark:bg-slate-900"
                    >
                        <option value="">Tất cả cấp độ</option>
                        {LEVELS.map((level) => (
                            <option key={level} value={level}>
                                {level}
                            </option>
                        ))}
                    </select>
                    <button
                        onClick={() => openSetModal()}
                        className="flex cursor-pointer items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-red-200 transition-all hover:bg-red-700 active:scale-[0.98] dark:shadow-none"
                    >
                        <Plus size={16} /> Tạo chủ đề
                    </button>
                </div>
                {error && (
                    <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                        {error}
                    </div>
                )}
                {filteredSets.length === 0 ? (
                    <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-white py-16 text-slate-500 shadow-sm animate-in fade-in duration-200 dark:border-slate-800 dark:bg-slate-900">
                        <BookOpen size={34} />
                        <p className="mt-3">Chưa có chủ đề đọc hiểu.</p>
                    </div>
                ) : (
                    <div className="grid gap-3 md:grid-cols-2">
                        {filteredSets.map((item) => {
                            const itemPassages = passages.filter((p) => passageBelongsToSet(p, item.id));
                            const questionCount =
                                item.questionCount ??
                                item.questionsCount ??
                                item.questions?.length ??
                                itemPassages.reduce((sum, p) => sum + (p.questions?.length || 0), 0);
                            return (
                                <article
                                    key={item.id}
                                    onClick={() => goSet(item)}
                                    className="cursor-pointer rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-red-300 hover:shadow-md animate-in fade-in slide-in-from-bottom-1 duration-200 dark:border-slate-800 dark:bg-slate-900"
                                >
                                    <div className="flex items-start justify-between gap-3">
                                        <div>
                                            <span className="text-xs font-bold text-red-600">{item.level}</span>
                                            <h3 className="mt-1 font-bold text-slate-800 dark:text-white">
                                                {item.title}
                                            </h3>
                                        </div>
                                        <div className="flex gap-1" onClick={(event) => event.stopPropagation()}>
                                            <button
                                                onClick={() => openSetModal(item)}
                                                className="rounded-lg p-2 text-slate-400 transition-colors cursor-pointer hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-900/20"
                                                title="Chỉnh sửa chủ đề"
                                            >
                                                <Pencil size={15} />
                                            </button>
                                            <button
                                                onClick={() => openDeleteModal('set', item)}
                                                className="rounded-lg p-2 text-slate-400 transition-colors cursor-pointer hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-900/20"
                                                title="Xóa chủ đề"
                                            >
                                                <Trash2 size={15} />
                                            </button>
                                        </div>
                                    </div>
                                    {item.description && (
                                        <p className="mt-2 line-clamp-2 text-sm text-slate-500">{item.description}</p>
                                    )}
                                    <p className="mt-3 text-xs font-semibold text-slate-400">
                                        {itemPassages.length} đoạn văn · {questionCount} câu hỏi
                                    </p>
                                </article>
                            );
                        })}
                    </div>
                )}
                {unassignedPassages.length > 0 && (
                    <section className="mt-6 rounded-xl border border-amber-200 bg-amber-50/60 p-4 dark:border-amber-900/50 dark:bg-amber-950/20">
                        <h3 className="font-bold text-amber-800 dark:text-amber-300">
                            Đoạn văn chưa gán chủ đề ({unassignedPassages.length})
                        </h3>
                        <p className="mt-1 text-sm text-amber-700 dark:text-amber-400">
                            Các đoạn văn cũ được giữ nguyên. Hãy chọn chủ đề phù hợp để đưa chúng vào cấu trúc mới.
                        </p>
                        <div className="mt-3 space-y-2">
                            {unassignedPassages.map((item) => {
                                const linkedSetIds = [
                                    ...new Set((item.questions ?? []).map((q) => q.practiceSetId).filter(Boolean)),
                                ];
                                return (
                                    <div
                                        key={item.id}
                                        className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200/70 bg-white p-3 dark:border-amber-900/40 dark:bg-slate-900"
                                    >
                                        <div className="min-w-[180px] flex-1">
                                            <p className="text-sm font-semibold text-slate-800 dark:text-white">
                                                {item.title || `Đoạn văn ${item.order || ''}`}
                                            </p>
                                            <p className="line-clamp-1 whitespace-pre-wrap text-xs text-slate-500">
                                                {item.passage}
                                            </p>
                                            <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                                                {item.questions?.length || 0} câu hỏi
                                                {linkedSetIds.length > 0
                                                    ? ` · chủ đề liên kết qua câu hỏi: ${linkedSetIds.length === 1 ? linkedSetIds[0] : 'nhiều chủ đề (cần rà soát)'}`
                                                    : ''}
                                            </p>
                                        </div>
                                        <select
                                            value={passageAssignments[item.id] || ''}
                                            onChange={(event) =>
                                                setPassageAssignments((current) => ({
                                                    ...current,
                                                    [item.id]: event.target.value,
                                                }))
                                            }
                                            className="min-w-[190px] rounded-lg border border-slate-200 px-2 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                                        >
                                            <option value="">Chọn chủ đề đọc hiểu...</option>
                                            {sets
                                                .filter((set) => set.level === item.level)
                                                .map((set) => (
                                                    <option key={set.id} value={set.id}>
                                                        {set.level} · {set.title}
                                                    </option>
                                                ))}
                                        </select>
                                        <button
                                            onClick={() => assignPassage(item)}
                                            disabled={!passageAssignments[item.id]}
                                            className="cursor-pointer rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
                                        >
                                            Gán đoạn văn
                                        </button>
                                    </div>
                                );
                            })}
                        </div>
                    </section>
                )}
            </div>
        );
    }

    if (!passageId) {
        return (
            <div>
                {modalView}
                <Breadcrumb setItem={setItem} onReading={goSetList} onSet={goSet} />
                <div className="mb-4 flex items-center justify-between gap-3">
                    <div>
                        <h2 className="text-2xl font-bold text-slate-800 dark:text-white">{setItem?.title}</h2>
                        <p className="mt-1 text-sm text-slate-500">{setItem?.level} · Các đoạn văn trong chủ đề</p>
                    </div>
                    <button
                        onClick={() => openPassageModal()}
                        className="flex cursor-pointer items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-red-200 transition-all hover:bg-red-700 active:scale-[0.98] dark:shadow-none"
                    >
                        <Plus size={16} /> Thêm đoạn văn
                    </button>
                </div>
                {error && (
                    <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                        {error}
                    </div>
                )}
                {setPassagesForItem.length === 0 ? (
                    <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-white py-16 text-slate-500 shadow-sm animate-in fade-in duration-200 dark:border-slate-800 dark:bg-slate-900">
                        <BookOpen size={34} />
                        <p className="mt-3">Chủ đề này chưa có đoạn văn.</p>
                        <button
                            onClick={() => openPassageModal()}
                            className="mt-2 cursor-pointer text-sm font-semibold text-red-600"
                        >
                            Thêm đoạn văn đầu tiên
                        </button>
                    </div>
                ) : (
                    <div className="space-y-3">
                        {setPassagesForItem.map((item) => (
                            <article
                                key={item.id}
                                onClick={() => goPassage(item)}
                                className="cursor-pointer rounded-xl border border-slate-200 bg-white p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-red-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
                            >
                                <div className="flex items-start justify-between gap-3">
                                    <div className="min-w-0">
                                        <h3 className="font-bold text-slate-800 dark:text-white">
                                            {item.title || `Đoạn văn ${item.order || ''}`}
                                        </h3>
                                        <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-sm leading-6 text-slate-500">
                                            {item.passage}
                                        </p>
                                    </div>
                                    <div className="flex shrink-0 gap-1" onClick={(event) => event.stopPropagation()}>
                                        <button
                                            onClick={() => openPassageModal(item)}
                                            className="cursor-pointer rounded-lg p-2 text-slate-400 transition-colors hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-900/20"
                                            title="Chỉnh sửa đoạn văn"
                                        >
                                            <Pencil size={15} />
                                        </button>
                                        <button
                                            onClick={() => openDeleteModal('passage', item)}
                                            className="cursor-pointer rounded-lg p-2 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-900/20"
                                            title="Xóa đoạn văn"
                                        >
                                            <Trash2 size={15} />
                                        </button>
                                    </div>
                                </div>
                                <p className="mt-3 text-xs font-semibold text-slate-400">
                                    {item.questions?.length || 0} câu hỏi
                                </p>
                            </article>
                        ))}
                    </div>
                )}
            </div>
        );
    }

    if (!questionId) {
        return (
            <div>
                {modalView}
                <Breadcrumb
                    setItem={setItem}
                    passage={passage}
                    onReading={goSetList}
                    onSet={goSet}
                    onPassage={goPassage}
                />
                <div className="mb-4 flex items-start justify-between gap-3">
                    <div>
                        <h2 className="text-2xl font-bold text-slate-800 dark:text-white">
                            {passage?.title || `Đoạn văn ${passage?.order || ''}`}
                        </h2>
                        <p className="mt-1 text-sm font-medium text-slate-500">Các câu hỏi gắn với đoạn văn này</p>
                    </div>
                    <button
                        onClick={() => openQuestionModal()}
                        className="flex shrink-0 cursor-pointer items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-red-200 transition-all hover:bg-red-700 active:scale-[0.98] dark:shadow-none"
                    >
                        <Plus size={16} /> Thêm câu hỏi
                    </button>
                </div>
                <section className="mb-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                    <h3 className="mb-2 text-sm font-bold text-slate-700 dark:text-slate-200">Nội dung đoạn văn</h3>
                    <p className="max-h-64 overflow-y-auto whitespace-pre-wrap text-sm leading-7 text-slate-600 dark:text-slate-300">
                        {passage?.passage}
                    </p>
                </section>
                {error && (
                    <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                        {error}
                    </div>
                )}
                {questions.length === 0 ? (
                    <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-white py-16 text-slate-500 shadow-sm animate-in fade-in duration-200 dark:border-slate-800 dark:bg-slate-900">
                        <AlertTriangle size={34} />
                        <p className="mt-3">Đoạn văn này chưa có câu hỏi.</p>
                        <button
                            onClick={() => openQuestionModal()}
                            className="mt-2 cursor-pointer text-sm font-semibold text-red-600 transition-colors hover:text-red-700 hover:underline"
                        >
                            Thêm câu hỏi đầu tiên
                        </button>
                    </div>
                ) : (
                    <div className="space-y-3">
                        {[...questions]
                            .sort((a, b) => (a.order || 0) - (b.order || 0))
                            .map((item) => {
                                const correct = (item.options || []).find((option) => option.isCorrect);
                                return (
                                    <article
                                        key={item.id}
                                        className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition-all hover:-translate-y-0.5 hover:border-red-300 hover:shadow-md animate-in fade-in slide-in-from-bottom-1 duration-200 dark:border-slate-800 dark:bg-slate-900"
                                    >
                                        <div className="flex items-start justify-between gap-3">
                                            <div className="min-w-0">
                                                <p className="text-xs font-bold text-slate-400">
                                                    Câu hỏi {item.order || '?'}
                                                </p>
                                                <div className="mt-1 line-clamp-2 text-sm font-semibold text-slate-800 dark:text-white">
                                                    <JlptContentRenderer content={item.content} />
                                                </div>
                                            </div>
                                            <div className="flex shrink-0 items-center gap-1">
                                                <button
                                                    type="button"
                                                    onClick={() => openQuestionModal(item)}
                                                    className="rounded-lg p-2 text-slate-400 transition-colors cursor-pointer hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-900/20"
                                                    title="Chỉnh sửa câu hỏi"
                                                    aria-label="Chỉnh sửa câu hỏi"
                                                >
                                                    <Pencil size={15} />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => openDeleteModal('question', item)}
                                                    className="rounded-lg p-2 text-slate-400 transition-colors cursor-pointer hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-900/20"
                                                    title="Xóa câu hỏi"
                                                    aria-label="Xóa câu hỏi"
                                                >
                                                    <Trash2 size={15} />
                                                </button>
                                            </div>
                                        </div>
                                        <p className="mt-3 text-xs text-slate-400">
                                            {item.options?.length || 0} đáp án ·{' '}
                                            {correct ? 'Có đáp án đúng' : 'Chưa có đáp án đúng'}
                                        </p>
                                    </article>
                                );
                            })}
                    </div>
                )}
            </div>
        );
    }

    const sortedQuestions = [...questions].sort((a, b) => (a.order || 0) - (b.order || 0));
    const currentIndex = sortedQuestions.findIndex((item) => item.id === questionId);
    const previous = currentIndex > 0 ? sortedQuestions[currentIndex - 1] : null;
    const next =
        currentIndex >= 0 && currentIndex < sortedQuestions.length - 1 ? sortedQuestions[currentIndex + 1] : null;

    return (
        <div>
            {modalView}
            <Breadcrumb
                setItem={setItem}
                passage={passage}
                question={question}
                onReading={goSetList}
                onSet={goSet}
                onPassage={goPassage}
            />
            <div className="mb-4 flex items-center justify-between">
                <button
                    onClick={() => navigateGuarded(`${basePath}/${setItem.id}/${passage.id}`)}
                    className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                >
                    <ArrowLeft size={16} /> Quay lại câu hỏi
                </button>
                <div className="flex gap-2">
                    <button
                        disabled={!previous}
                        onClick={() => navigateGuarded(`${basePath}/${setItem.id}/${passage.id}/${previous.id}`)}
                        className="cursor-pointer rounded-lg border border-slate-200 p-2 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700"
                    >
                        <ChevronLeft size={16} />
                    </button>
                    <button
                        disabled={!next}
                        onClick={() => navigateGuarded(`${basePath}/${setItem.id}/${passage.id}/${next.id}`)}
                        className="cursor-pointer rounded-lg border border-slate-200 p-2 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700"
                    >
                        <ChevronRight size={16} />
                    </button>
                </div>
            </div>
            {questionForm && (
                <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                    <div>
                        <label className="mb-2 block text-sm font-bold text-slate-700 dark:text-slate-300">
                            Nội dung câu hỏi *
                        </label>
                        <JlptRichTextEditor
                            value={questionForm.content}
                            onChange={(content) => setQuestionForm((form) => ({ ...form, content }))}
                            placeholder="Nhập nội dung câu hỏi..."
                            minHeight="120px"
                        />
                    </div>
                    <div>
                        <label className="mb-2 block text-sm font-bold text-slate-700 dark:text-slate-300">
                            4 đáp án *
                        </label>
                        <p className="mb-2 text-xs text-slate-500">Bấm chữ cái A–D để chọn duy nhất một đáp án đúng.</p>
                        <div className="space-y-2">
                            {questionForm.options.map((option, index) => (
                                <div key={index} className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setQuestionForm((form) => ({
                                                ...form,
                                                options: form.options.map((item, itemIndex) => ({
                                                    ...item,
                                                    isCorrect: itemIndex === index,
                                                })),
                                            }))
                                        }
                                        className={`h-8 w-8 cursor-pointer rounded-lg border-2 text-xs font-bold ${option.isCorrect ? 'border-green-500 bg-green-500 text-white' : 'border-slate-200 text-slate-400'}`}
                                    >
                                        {OPTION_LABELS[index]}
                                    </button>
                                    <input
                                        value={option.content}
                                        onChange={(event) =>
                                            setQuestionForm((form) => ({
                                                ...form,
                                                options: form.options.map((item, itemIndex) =>
                                                    itemIndex === index
                                                        ? { ...item, content: event.target.value }
                                                        : item,
                                                ),
                                            }))
                                        }
                                        placeholder={`Đáp án ${OPTION_LABELS[index]}`}
                                        className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                                    />
                                </div>
                            ))}
                        </div>
                    </div>
                    <div>
                        <label className="mb-2 block text-sm font-bold text-slate-700 dark:text-slate-300">
                            Giải thích đáp án *
                        </label>
                        <p className="mb-2 text-xs text-slate-500">
                            Ghi rõ căn cứ trong đoạn văn để người học hiểu đáp án.
                        </p>
                        <JlptRichTextEditor
                            value={questionForm.explanation}
                            onChange={(explanation) => setQuestionForm((form) => ({ ...form, explanation }))}
                            placeholder="Giải thích vì sao đáp án được chọn là đúng..."
                            minHeight="100px"
                        />
                    </div>
                    <div className="flex flex-wrap justify-between gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                        <button
                            onClick={() => openDeleteModal('question', question)}
                            className="flex cursor-pointer items-center gap-2 rounded-xl border border-red-200 px-4 py-2 text-sm font-semibold text-red-600"
                        >
                            <Trash2 size={15} /> Xóa câu hỏi
                        </button>
                        <div className="flex gap-2">
                            <button
                                onClick={() => navigateGuarded(`${basePath}/${setItem.id}/${passage.id}`)}
                                className="cursor-pointer rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 dark:border-slate-700"
                            >
                                Hủy
                            </button>
                            <button
                                disabled={saving}
                                onClick={saveQuestionDetail}
                                className="cursor-pointer rounded-xl bg-red-600 px-5 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
                            >
                                {saving ? 'Đang lưu...' : 'Lưu'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default AdminJlptReadingHierarchy;
