import React from 'react';
import { BookOpen } from 'lucide-react';
import JlptContentRenderer from '../../../components/jlpt/JlptContentRenderer';
import ReadingImage from '../../../components/jlpt/ReadingImage';
import MockExamAudioPlayer from './MockExamAudioPlayer';

const MockExamReadingPassage = ({ group }) => {
    if (!group || (!group.passage && !group.instructions && !group.imageUrl && !group.audioUrl)) return null;

    return (
        <section className="flex h-full flex-col overflow-hidden rounded-xl border border-gray-200/90 bg-white shadow-xs">
            {/* Header — đồng nhất với Practice Set reading header */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-gray-100 bg-blue-50/50 p-4">
                <div className="flex items-center gap-2 text-sm font-black text-blue-700 sm:text-base">
                    <BookOpen size={16} />
                    <span>{group.title || 'Nội dung câu hỏi'}</span>
                </div>
            </div>

            {/* Content */}
            <div className="custom-scrollbar flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
                {group.instructions && (
                    <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                        <JlptContentRenderer content={group.instructions} />
                    </div>
                )}
                {group.imageUrl && (
                    <div className="flex justify-center overflow-hidden rounded-xl border border-blue-100 bg-slate-50 p-2">
                        <ReadingImage
                            src={group.imageUrl}
                            alt={group.title || 'Hình minh họa nội dung câu hỏi'}
                            className="max-h-72 w-full rounded-lg object-contain"
                        />
                    </div>
                )}
                {group.passage && (
                    <JlptContentRenderer
                        content={group.passage}
                        className="text-base leading-loose tracking-wide text-gray-900 sm:text-lg"
                    />
                )}
                <MockExamAudioPlayer audioUrl={group.audioUrl} />
            </div>
        </section>
    );
};

export default MockExamReadingPassage;
