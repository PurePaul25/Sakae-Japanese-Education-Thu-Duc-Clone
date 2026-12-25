import React, { useEffect, useState } from 'react';
import { getSafeMediaUrl } from '../../utils/mediaUrlUtil';

const ReadingImage = ({ src, alt = 'Ảnh minh họa bài đọc', className = '' }) => {
    const [failed, setFailed] = useState(false);
    const allowLocalHttp = typeof window !== 'undefined' &&
        (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
    const safeSrc = getSafeMediaUrl(src, { allowLocalHttp });

    useEffect(() => setFailed(false), [safeSrc]);

    if (!safeSrc) {
        return (
            <div className={`flex items-center justify-center rounded-xl bg-slate-100 px-4 py-6 text-sm text-slate-500 ${className}`} role="status">
                Không thể tải ảnh minh họa.
            </div>
        );
    }
    if (failed) {
        return (
            <div className={`flex items-center justify-center rounded-xl bg-slate-100 px-4 py-6 text-sm text-slate-500 ${className}`} role="status">
                Không thể tải ảnh minh họa.
            </div>
        );
    }

    return (
        <img
            src={safeSrc}
            alt={alt}
            loading="lazy"
            className={`max-w-full object-contain ${className}`}
            onError={() => setFailed(true)}
        />
    );
};

export default ReadingImage;
