import React from 'react';
import { AlertCircle, Check, Clock3, Flag, LoaderCircle, RefreshCw } from 'lucide-react';
import JlptContentRenderer from '../../../components/jlpt/JlptContentRenderer';
import ReadingImage from '../../../components/jlpt/ReadingImage';

const MockExamQuestionCard = ({
    entry,
    questionNumber,
    answer,
    flagged,
    editable,
    saveStatus,
    onAnswerChange,
    onRetrySave,
    onToggleFlag,
    // compact: dùng khi card nằm bên cạnh Reading Passage (layout 2 cột)
    compact = false,
}) => {
    const { question } = entry;
    const questionType = question.questionType;
    const selectedOptionIds = answer?.selectedOptionIds || [];
    const answered =
        (questionType === 'SINGLE_CHOICE' && Boolean(answer?.selectedOptionId)) ||
        (questionType === 'MULTIPLE_SELECT' && selectedOptionIds.length > 0) ||
        (questionType === 'SHORT_ANSWER' && Boolean(answer?.freeText?.trim()));

    const selectOption = (optionId) => {
        if (questionType === 'MULTIPLE_SELECT') {
            const nextIds = selectedOptionIds.includes(optionId)
                ? selectedOptionIds.filter((id) => id !== optionId)
                : [...selectedOptionIds, optionId];
            onAnswerChange(question.id, { selectedOptionIds: nextIds });
            return;
        }
        onAnswerChange(question.id, {
            selectedOptionId: answer?.selectedOptionId === optionId ? null : optionId,
        });
    };

    const renderSaveStatus = () => {
        if (!saveStatus?.status) return null;

        const statusContent = {
            SAVING: {
                label: 'Đang lưu',
                className: 'bg-blue-50 text-blue-700',
                icon: <LoaderCircle size={14} className="animate-spin" />,
            },
            UNCERTAIN: {
                label: 'Chưa xác minh',
                className: 'bg-amber-50 text-amber-700',
                icon: <AlertCircle size={14} />,
            },
            SAVED: {
                label: 'Đã lưu',
                className: 'bg-emerald-50 text-emerald-700',
                icon: <Check size={14} />,
            },
            UNSAVED: {
                label: 'Chưa lưu',
                className: 'bg-amber-50 text-amber-700',
                icon: <Clock3 size={14} />,
            },
            ERROR: {
                label: 'Lỗi lưu',
                className: 'bg-red-50 text-red-700',
                icon: <AlertCircle size={14} />,
            },
            BLOCKED: {
                label: 'Không thể lưu',
                className: 'bg-slate-100 text-slate-700',
                icon: <AlertCircle size={14} />,
            },
        }[saveStatus.status];

        if (!statusContent) return null;
        return (
            <div className="flex flex-wrap items-center gap-2" role="status">
                <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${statusContent.className}`}
                    title={saveStatus.error || undefined}
                >
                    {statusContent.icon}
                    {statusContent.label}
                </span>
                {(saveStatus.status === 'ERROR' || saveStatus.status === 'UNCERTAIN') && editable && (
                    <button
                        type="button"
                        onClick={onRetrySave}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-red-700 transition hover:bg-red-50"
                        aria-label={
                            saveStatus.status === 'UNCERTAIN'
                                ? `Đồng bộ lại câu ${questionNumber}`
                                : `Thử lưu lại câu ${questionNumber}`
                        }
                    >
                        <RefreshCw size={13} />
                        {saveStatus.status === 'UNCERTAIN' ? 'Đồng bộ' : 'Thử lại'}
                    </button>
                )}
            </div>
        );
    };

    // Card không có Reading Passage: rounded-2xl, p-5 sm:p-6, shadow-xs — giống Practice Set
    // Card có Reading Passage (compact): rounded-xl, p-4 sm:p-6, shadow-xs — variant gọn hơn
    const cardClass = compact
        ? 'rounded-xl border border-gray-200/80 bg-white p-4 sm:p-6 shadow-xs transition-all'
        : 'rounded-2xl border border-gray-200/80 bg-white p-5 sm:p-6 shadow-xs transition-all';

    return (
        <article className={cardClass}>
            <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                    <p className="text-lg font-black text-gray-800 sm:text-xl">Câu {questionNumber}</p>
                    <p className="mt-1 text-xs font-bold uppercase tracking-wide text-slate-400">
                        {entry.section.title || entry.section.type}
                        {entry.group?.title ? ` · ${entry.group.title}` : ''}
                    </p>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                    {answered && (
                        <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-700">
                            Đã trả lời
                        </span>
                    )}
                    {renderSaveStatus()}
                    <button
                        type="button"
                        onClick={() => onToggleFlag(question.id)}
                        disabled={!editable}
                        aria-pressed={flagged}
                        aria-label={flagged ? 'Bỏ đánh dấu câu hỏi' : 'Đánh dấu xem lại'}
                        title={flagged ? 'Bỏ đánh dấu' : 'Đánh dấu xem lại'}
                        className={`rounded-xl p-2.5 transition-all disabled:cursor-not-allowed disabled:opacity-50 ${
                            flagged
                                ? 'bg-amber-100 text-amber-600 ring-1 ring-amber-300'
                                : 'bg-gray-100 text-gray-400 hover:bg-amber-50 hover:text-amber-500'
                        }`}
                    >
                        <Flag size={15} />
                    </button>
                </div>
            </div>

            {question.content && (
                <div className="mb-5 text-base leading-relaxed text-gray-900 sm:text-lg">
                    <JlptContentRenderer content={question.content} />
                </div>
            )}
            {question.imageUrl && (
                <div className="mb-5 flex justify-center rounded-xl border border-slate-100 bg-slate-50 p-2">
                    <ReadingImage
                        src={question.imageUrl}
                        alt={`Hình minh họa câu ${questionNumber}`}
                        className="max-h-72 w-full rounded-lg object-contain"
                    />
                </div>
            )}

            {questionType === 'SHORT_ANSWER' ? (
                <label className="block">
                    <span className="mb-2 block text-sm font-bold text-slate-600">Câu trả lời</span>
                    <textarea
                        value={answer?.freeText || ''}
                        onChange={(event) => onAnswerChange(question.id, { freeText: event.target.value })}
                        disabled={!editable}
                        rows={3}
                        className="w-full resize-y rounded-xl border border-gray-200 bg-gray-50/50 p-3 text-base text-gray-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-70"
                        aria-label={`Câu trả lời câu ${questionNumber}`}
                    />
                </label>
            ) : questionType === 'SINGLE_CHOICE' || questionType === 'MULTIPLE_SELECT' ? (
                <div className="grid gap-2.5">
                    {(question.options || []).map((option) => {
                        const selected =
                            questionType === 'MULTIPLE_SELECT'
                                ? selectedOptionIds.includes(option.id)
                                : answer?.selectedOptionId === option.id;
                        return (
                            <button
                                key={option.id}
                                type="button"
                                disabled={!editable}
                                onClick={() => selectOption(option.id)}
                                aria-pressed={selected}
                                className={`flex w-full items-center gap-3 rounded-2xl border-2 p-2.5 text-left transition-all duration-150 active:scale-[0.99] disabled:cursor-not-allowed ${
                                    selected
                                        ? 'border-blue-600 bg-blue-50/60 shadow-xs ring-1 ring-blue-500'
                                        : 'border-gray-100 bg-gray-50/50 hover:border-blue-200 hover:bg-gray-50'
                                }`}
                            >
                                <span
                                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-sm font-black transition-all sm:h-9 sm:w-9 ${
                                        selected
                                            ? 'bg-blue-600 text-white shadow-xs'
                                            : 'border border-gray-200 bg-white text-gray-500'
                                    }`}
                                >
                                    {String.fromCharCode(64 + option.order)}
                                </span>
                                <div
                                    className={`text-[15px] leading-snug sm:text-base ${
                                        selected ? 'font-bold text-gray-900' : 'font-medium text-gray-700'
                                    }`}
                                >
                                    <JlptContentRenderer content={option.content} />
                                </div>
                            </button>
                        );
                    })}
                    {questionType === 'MULTIPLE_SELECT' && (
                        <p className="text-xs font-medium text-slate-500">Có thể chọn nhiều đáp án.</p>
                    )}
                </div>
            ) : (
                <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold text-amber-800">
                    Loại câu hỏi này chưa được hỗ trợ hiển thị đáp án trong giao diện Mock Exam.
                </p>
            )}
        </article>
    );
};

export default MockExamQuestionCard;
