import React from 'react';

const STATUS_STYLES = {
    PENDING: 'bg-slate-50 text-slate-600 border-slate-200',
    IN_PROGRESS: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    PAUSED: 'bg-amber-50 text-amber-700 border-amber-200',
    COMPLETED: 'bg-blue-50 text-blue-700 border-blue-200',
    EXPIRED: 'bg-slate-100 text-slate-600 border-slate-200',
};

const STATUS_LABELS = {
    PENDING: 'Chưa bắt đầu',
    IN_PROGRESS: 'Đang làm',
    PAUSED: 'Tạm dừng',
    COMPLETED: 'Hoàn thành',
    EXPIRED: 'Hết hạn',
};

const MockExamStatusBadge = ({ status }) => (
    <span
        className={`inline-flex items-center px-3 py-1 rounded-full border text-xs font-black ${STATUS_STYLES[status] ?? 'bg-slate-100 text-slate-600 border-slate-200'}`}
    >
        {STATUS_LABELS[status] ?? status}
    </span>
);

export default MockExamStatusBadge;
