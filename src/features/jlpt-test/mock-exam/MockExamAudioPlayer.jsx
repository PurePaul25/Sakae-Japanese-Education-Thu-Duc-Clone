import React, { useState } from 'react';
import { getSafeMediaUrl } from '../../../utils/mediaUrlUtil';

const MockExamAudioPlayer = ({ audioUrl }) => {
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(false);
    const allowLocalHttp = typeof window !== 'undefined' &&
        (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
    const safeUrl = getSafeMediaUrl(audioUrl, { allowLocalHttp });

    if (!safeUrl) {
        return (
            <div className="rounded-xl border border-slate-200 bg-white p-3" role="alert">
                <p className="text-sm font-semibold text-red-600">URL âm thanh không hợp lệ hoặc không được hỗ trợ.</p>
            </div>
        );
    }

    return (
        <div className="rounded-xl border border-slate-200 bg-white p-3">
            <p className="mb-2 text-sm font-bold text-slate-700">Âm thanh</p>
            <audio
                controls
                preload="none"
                src={safeUrl}
                className="w-full"
                onPlay={() => {
                    setLoading(true);
                    setError(false);
                }}
                onCanPlay={() => setLoading(false)}
                onPlaying={() => setLoading(false)}
                onWaiting={() => setLoading(true)}
                onError={() => {
                    setLoading(false);
                    setError(true);
                }}
            >
                Trình duyệt không hỗ trợ phát âm thanh.
            </audio>
            {loading && <p className="mt-2 text-xs font-medium text-slate-500">Đang tải âm thanh...</p>}
            {error && (
                <p className="mt-2 text-xs font-semibold text-red-600" role="alert">
                    Không thể tải âm thanh. Vui lòng thử lại sau.
                </p>
            )}
        </div>
    );
};

export default MockExamAudioPlayer;
