import React, { useEffect, useRef } from 'react';
import { X, Grid3X3 } from 'lucide-react';

const MockExamQuestionPalette = ({
    entries,
    activeIndex,
    flaggedQuestions,
    open,
    onClose,
    onSelect,
}) => {
    const dialogRef = useRef(null);

    // ESC để đóng
    useEffect(() => {
        if (!open) return undefined;
        const handleKeyDown = (e) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [open, onClose]);

    // Focus vào dialog khi mở để screen reader nhận đúng context
    useEffect(() => {
        if (open && dialogRef.current) {
            dialogRef.current.focus();
        }
    }, [open]);

    if (!open) return null;

    const answeredCount = entries.filter((entry) => entry.answered).length;
    const totalCount = entries.length;

    return (
        <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
            {/* Backdrop */}
            <button
                type="button"
                className="fixed inset-0 bg-black/50 backdrop-blur-[2px] transition-opacity"
                onClick={onClose}
                aria-label="Đóng bảng câu hỏi"
                tabIndex={-1}
            />

            {/* Panel — trượt lên trên mobile, pop-in center trên sm+ */}
            <section
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="mock-exam-palette-title"
                tabIndex={-1}
                className="relative z-10 flex max-h-[85vh] w-full max-w-4xl flex-col rounded-t-3xl border border-gray-100 bg-white p-5 shadow-2xl outline-none sm:max-h-[80vh] sm:rounded-2xl sm:p-6"
                style={{ animation: 'mockPaletteSlideIn 0.22s ease-out both' }}
            >
                {/* Handle bar — chỉ hiển thị trên mobile */}
                <div className="mx-auto mb-3 h-1.5 w-12 shrink-0 rounded-full bg-gray-300/80 sm:hidden" />

                {/* Header */}
                <div className="mb-3 flex items-center justify-between border-b border-gray-100 pb-3">
                    <div className="flex items-center gap-2.5">
                        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-red-50 text-red-600">
                            <Grid3X3 size={20} />
                        </div>
                        <div>
                            <h2 id="mock-exam-palette-title" className="text-xl font-black text-gray-800">
                                Bảng câu hỏi
                            </h2>
                            <p className="mt-0.5 text-[13px] font-medium text-slate-500">
                                Đã trả lời{' '}
                                <span className="font-bold text-red-600">{answeredCount}/{totalCount}</span>
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Đóng bảng câu hỏi"
                        className="rounded-full p-2 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700"
                    >
                        <X size={20} />
                    </button>
                </div>

                {/* Grid câu hỏi */}
                <div className="custom-scrollbar flex-1 overflow-y-auto py-3">
                    <div className="grid grid-cols-5 gap-2 sm:grid-cols-8">
                        {entries.map((entry, index) => {
                            const isCurrent = activeIndex === index;
                            const isAnswered = entry.answered;
                            const isFlagged = flaggedQuestions[entry.question.id];
                            const saveStatus = entry.saveStatus?.status;
                            const statusMarker = {
                                SAVING: 'bg-blue-600',
                                UNCERTAIN: 'bg-amber-600',
                                SAVED: 'bg-emerald-500',
                                UNSAVED: 'bg-amber-500',
                                ERROR: 'bg-red-600',
                                BLOCKED: 'bg-slate-500',
                            }[saveStatus];
                            return (
                                <button
                                    key={entry.question.id}
                                    type="button"
                                    onClick={() => onSelect(index)}
                                    className={`relative flex h-12 items-center justify-center rounded-xl border font-black transition-all active:scale-95 ${
                                        isCurrent
                                            ? 'border-red-600 bg-red-600 text-white shadow-md shadow-red-200 ring-2 ring-red-400'
                                            : isAnswered
                                              ? 'border-blue-200 bg-blue-100 text-blue-700 hover:bg-blue-200'
                                              : isFlagged
                                                ? 'border-amber-300 bg-amber-100 text-amber-700 hover:bg-amber-200'
                                                : 'border-gray-100 bg-gray-50 text-gray-600 hover:bg-gray-100'
                                    }`}
                                    aria-label={`Câu ${index + 1}${isAnswered ? ', đã trả lời' : ', chưa trả lời'}`}
                                    aria-current={isCurrent ? 'true' : undefined}
                                    title={saveStatus ? `Trạng thái lưu: ${saveStatus}` : undefined}
                                >
                                    {index + 1}
                                    {statusMarker && !isCurrent && (
                                        <span
                                            className={`absolute -left-1 -top-1 h-3 w-3 rounded-full border-2 border-white ${statusMarker}`}
                                        />
                                    )}
                                    {isFlagged && !isCurrent && (
                                        <span className="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-white bg-amber-500" />
                                    )}
                                </button>
                            );
                        })}
                    </div>
                    {entries.length === 0 && (
                        <p className="py-8 text-center text-sm font-medium text-slate-500">
                            Phiên thi không có câu hỏi.
                        </p>
                    )}
                </div>

                {/* Legend */}
                <div className="mt-2 grid grid-cols-3 gap-2 border-t border-gray-100 pt-4 text-xs font-bold text-gray-500 sm:text-sm">
                    <span className="flex items-center gap-1.5">
                        <i className="h-4 w-4 shrink-0 rounded-md bg-red-600" />
                        Đang xem
                    </span>
                    <span className="flex items-center gap-1.5">
                        <i className="h-4 w-4 shrink-0 rounded-md border border-blue-200 bg-blue-100" />
                        Đã trả lời
                    </span>
                    <span className="flex items-center gap-1.5">
                        <i className="h-4 w-4 shrink-0 rounded-md border border-amber-300 bg-amber-100" />
                        Xem lại
                    </span>
                </div>
            </section>

            {/* Keyframe animation inline — không cần framer-motion */}
            <style>{`
                @keyframes mockPaletteSlideIn {
                    from { opacity: 0; transform: translateY(24px); }
                    to   { opacity: 1; transform: translateY(0); }
                }
                @media (max-width: 639px) {
                    @keyframes mockPaletteSlideIn {
                        from { opacity: 0.8; transform: translateY(100%); }
                        to   { opacity: 1;   transform: translateY(0); }
                    }
                }
            `}</style>
        </div>
    );
};

export default MockExamQuestionPalette;
