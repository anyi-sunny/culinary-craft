import React, { useState } from "react";
import { Globe } from "lucide-react";
import "./PublishContextModal.css";

/**
 * The optional context prompt shown when publishing a recipe or meal:
 * a short description/story from the creator, prefilled with whatever
 * context already exists so publishing again is also how it's updated.
 * Publishing proceeds with or without text; hiding never opens this.
 */
export default function PublishContextModal({
    title,
    kind = "recipe", // "recipe" | "meal"
    initialContext = "",
    busy = false,
    onConfirm, // (context: string) => void
    onClose,
}) {
    const [context, setContext] = useState(initialContext);

    return (
        <div className="modal-overlay publish-context-overlay" onClick={onClose}>
            <div
                className="modal-content publish-context-modal"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="publish-context-body">
                    <span className="publish-context-icon">
                        <Globe size={22} strokeWidth={1.9} />
                    </span>
                    <h2>Publish {title ? `"${title}"` : `this ${kind}`}</h2>
                    <p className="publish-context-hint">
                        Add a little context — the story, the occasion, what
                        makes it yours. Optional, and shown alongside the{" "}
                        {kind} on Explore.
                        {kind === "meal" &&
                            " Any private recipes on this menu are published with it."}
                    </p>
                    <textarea
                        rows={4}
                        value={context}
                        autoFocus
                        placeholder={
                            kind === "meal"
                                ? "A menu I put together for..."
                                : "This recipe started as..."
                        }
                        onChange={(e) => setContext(e.target.value)}
                    />
                    <div className="publish-context-actions">
                        <button
                            className="btn btn-secondary"
                            onClick={onClose}
                            disabled={busy}
                        >
                            Cancel
                        </button>
                        <button
                            className="btn btn-success"
                            onClick={() => onConfirm(context.trim())}
                            disabled={busy}
                        >
                            {busy ? "Publishing..." : "Publish"}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
