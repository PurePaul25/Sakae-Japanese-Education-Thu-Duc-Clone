import { useCallback, useEffect, useRef, useState } from 'react';

const useMockExamCountdown = (running) => {
    const baselineRef = useRef(null);
    const [remainingSeconds, setRemainingSeconds] = useState(null);

    const synchronize = useCallback((serverRemainingSeconds) => {
        if (!Number.isFinite(serverRemainingSeconds)) {
            baselineRef.current = null;
            setRemainingSeconds(null);
            return;
        }

        const seconds = Math.max(0, Math.ceil(serverRemainingSeconds));
        baselineRef.current = {
            remainingSeconds: seconds,
            synchronizedAt: performance.now(),
        };
        setRemainingSeconds(seconds);
    }, []);

    useEffect(() => {
        if (!running) return undefined;

        const updateRemaining = () => {
            const baseline = baselineRef.current;
            if (!baseline) return;

            const elapsedSeconds = Math.max(0, performance.now() - baseline.synchronizedAt) / 1000;
            const nextRemainingSeconds = Math.max(0, Math.ceil(baseline.remainingSeconds - elapsedSeconds));
            setRemainingSeconds((current) =>
                current === nextRemainingSeconds ? current : nextRemainingSeconds,
            );
        };

        updateRemaining();
        const intervalId = window.setInterval(updateRemaining, 250);
        return () => window.clearInterval(intervalId);
    }, [running]);

    return { remainingSeconds, synchronize };
};

export default useMockExamCountdown;
