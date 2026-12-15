import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import './PausedNotice.css';

// Temporary site-wide notice while the AI features are paused for lack of
// Claude credits. Shown once per browser session, and never on the blog
// itself (that's where it sends people). Delete this component (and its
// mount in App.jsx) when the project resumes.
const DISMISS_KEY = 'paused-notice-dismissed';

const wasDismissed = () => {
    try { return sessionStorage.getItem(DISMISS_KEY) === '1'; } catch { return false; }
};

function PausedNotice() {
    const { pathname } = useLocation();
    const [open, setOpen] = useState(() => !wasDismissed());
    const onBlog = pathname === '/blog' || pathname.startsWith('/blog/');

    const dismiss = () => {
        setOpen(false);
        try { sessionStorage.setItem(DISMISS_KEY, '1'); } catch { /* ignore */ }
    };

    useEffect(() => {
        if (!open || onBlog) return undefined;
        const onKey = (e) => { if (e.key === 'Escape') dismiss(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, onBlog]);

    if (!open || onBlog) return null;

    return (
        <div className="modal-overlay paused-notice-overlay" onClick={dismiss}>
            <div
                className="modal-content paused-notice"
                role="dialog"
                aria-modal="true"
                aria-labelledby="paused-notice-title"
                onClick={(e) => e.stopPropagation()}
            >
                <h2 id="paused-notice-title" className="paused-notice-title">
                    This project is currently paused
                </h2>
                <p className="paused-notice-message">
                    I need to save money for more AI credits, but check out my blog!
                </p>
                <div className="paused-notice-actions">
                    <Link to="/blog" className="btn btn-primary" onClick={dismiss}>
                        Read the blog
                    </Link>
                    <button type="button" className="btn btn-ghost" onClick={dismiss}>
                        Keep browsing
                    </button>
                </div>
            </div>
        </div>
    );
}

export default PausedNotice;
