import React, { useMemo, useState } from "react";
import { ArrowLeft, Check, Minus, Plus, Search, X } from "lucide-react";
import { creatorName } from "../../lib/recipeUtils";

/**
 * The Add flow's side panel (third page slot, like the recipe view and
 * chat): a mini version of the meal builder's slides, scoped to one
 * addition. Steps: what (name a new course / pick an existing one) →
 * recipes (attach existing recipes and/or request generated ones, with
 * context for the chef) → review → confirm (the menu page shows the
 * additions tinted green; approving generates and saves).
 *
 * The meal's dietary restrictions and context are remembered server-side
 * (planContext) and injected into every generation prompt by the host.
 */
const MAX_GENERATE = 5;

export default function AddToMenuPanel({
    kind, // "course" (new course) | "recipe" (into an existing course)
    courseNames, // existing course names, in menu order
    recipes,
    titleOf,
    busy = false,
    error = "",
    onDraft, // (draft) => void — tint the menu with the pending additions
    onClearDraft,
    onApprove,
    onClose,
}) {
    const [step, setStep] = useState("what"); // what -> recipes -> review -> confirm
    const [courseName, setCourseName] = useState(
        kind === "recipe" && courseNames.length === 1 ? courseNames[0] : ""
    );
    const [existingIds, setExistingIds] = useState([]);
    const [generateCount, setGenerateCount] = useState(0);
    const [context, setContext] = useState("");
    const [search, setSearch] = useState("");

    const results = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return [];
        return recipes
            .filter(
                (r) =>
                    (r.title || "").toLowerCase().includes(q) &&
                    !existingIds.includes(r.recipeId)
            )
            .slice(0, 8);
    }, [recipes, search, existingIds]);

    const totalAdding = existingIds.length + generateCount;
    const draft = {
        kind,
        courseName: courseName.trim(),
        existingIds,
        generateCount,
        context: context.trim(),
    };

    const heading = kind === "course" ? "Add a course" : "Add a recipe";

    return (
        <>
            <div className="menu-chat-head">
                <button
                    className="menu-page-back"
                    aria-label="Back to the menu"
                    onClick={onClose}
                >
                    <ArrowLeft size={16} strokeWidth={2} />
                </button>
                <h3 className="menu-view-title">{heading}</h3>
            </div>

            {step === "what" && (
                <div className="menu-add-step">
                    {kind === "course" ? (
                        <>
                            <p className="menu-add-hint">
                                Name the new course — it joins the menu below
                                the existing ones.
                            </p>
                            <input
                                type="text"
                                className="menu-add-input"
                                placeholder="e.g. Palate Cleanser, Cheese Course"
                                value={courseName}
                                autoFocus
                                onChange={(e) => setCourseName(e.target.value)}
                            />
                        </>
                    ) : (
                        <>
                            <p className="menu-add-hint">
                                Which course is this recipe joining?
                            </p>
                            <div className="menu-add-course-list">
                                {courseNames.map((name) => (
                                    <button
                                        key={name}
                                        className={`menu-add-course-option${courseName === name ? " selected" : ""}`}
                                        onClick={() => setCourseName(name)}
                                    >
                                        {name}
                                        {courseName === name && (
                                            <Check size={14} strokeWidth={2.5} />
                                        )}
                                    </button>
                                ))}
                            </div>
                        </>
                    )}
                    <div className="menu-add-nav">
                        <span />
                        <button
                            className="btn btn-primary"
                            disabled={!courseName.trim()}
                            onClick={() => setStep("recipes")}
                        >
                            Next
                        </button>
                    </div>
                </div>
            )}

            {step === "recipes" && (
                <div className="menu-add-step">
                    <p className="menu-add-hint">
                        Pick recipes from the book, have new ones written for
                        this menu, or both.
                    </p>
                    <div className="menu-picker-search">
                        <Search size={14} strokeWidth={2} />
                        <input
                            type="text"
                            placeholder="Find existing recipes"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                        />
                    </div>
                    {results.length > 0 && (
                        <div className="menu-add-results">
                            {results.map((r) => (
                                <button
                                    key={r.recipeId}
                                    className="menu-picker-item"
                                    onClick={() => {
                                        setExistingIds((prev) => [
                                            ...prev,
                                            r.recipeId,
                                        ]);
                                        setSearch("");
                                    }}
                                >
                                    <span className="menu-picker-title">
                                        {r.title}
                                    </span>
                                    {creatorName(r) && (
                                        <span className="menu-picker-byline">
                                            by {creatorName(r)}
                                        </span>
                                    )}
                                </button>
                            ))}
                        </div>
                    )}
                    {existingIds.length > 0 && (
                        <div className="cm-tags">
                            {existingIds.map((rid) => (
                                <span key={rid} className="cm-tag">
                                    {titleOf(rid)}
                                    <button
                                        className="cm-tag-x"
                                        aria-label={`Remove ${titleOf(rid)}`}
                                        onClick={() =>
                                            setExistingIds((prev) =>
                                                prev.filter((id) => id !== rid)
                                            )
                                        }
                                    >
                                        <X size={12} strokeWidth={2.4} />
                                    </button>
                                </span>
                            ))}
                        </div>
                    )}

                    <div className="menu-add-generate">
                        <span className="menu-add-generate-label">
                            New recipes to write
                        </span>
                        <div className="cm-stepper">
                            <button
                                className="cm-step-btn"
                                aria-label="Fewer new recipes"
                                disabled={generateCount === 0}
                                onClick={() =>
                                    setGenerateCount((n) => Math.max(0, n - 1))
                                }
                            >
                                <Minus size={14} strokeWidth={2.2} />
                            </button>
                            <span className="cm-step-count">{generateCount}</span>
                            <button
                                className="cm-step-btn"
                                aria-label="More new recipes"
                                disabled={generateCount === MAX_GENERATE}
                                onClick={() =>
                                    setGenerateCount((n) =>
                                        Math.min(MAX_GENERATE, n + 1)
                                    )
                                }
                            >
                                <Plus size={14} strokeWidth={2.2} />
                            </button>
                        </div>
                    </div>

                    {generateCount > 0 && (
                        <>
                            <p className="menu-add-hint">
                                Why this addition? The chef writes the new{" "}
                                {generateCount === 1 ? "recipe" : "recipes"} from
                                this — the menu's restrictions are already
                                remembered.
                            </p>
                            <textarea
                                className="menu-context-input"
                                rows={3}
                                placeholder="Something bright between the mains, my aunt is joining and loves..."
                                value={context}
                                onChange={(e) => setContext(e.target.value)}
                            />
                        </>
                    )}

                    <div className="menu-add-nav">
                        <button
                            className="btn btn-secondary"
                            onClick={() => setStep("what")}
                        >
                            Back
                        </button>
                        <button
                            className="btn btn-primary"
                            disabled={totalAdding === 0}
                            onClick={() => setStep("review")}
                        >
                            Next
                        </button>
                    </div>
                </div>
            )}

            {step === "review" && (
                <div className="menu-add-step">
                    <dl className="menu-add-review">
                        <div>
                            <dt>Course</dt>
                            <dd>
                                {draft.courseName}
                                {kind === "course" && " (new)"}
                            </dd>
                        </div>
                        <div>
                            <dt>Adding</dt>
                            <dd>
                                {[
                                    ...existingIds.map(titleOf),
                                    ...(generateCount > 0
                                        ? [
                                              `${generateCount} new ${generateCount === 1 ? "recipe" : "recipes"} written for this menu`,
                                          ]
                                        : []),
                                ].join(", ")}
                            </dd>
                        </div>
                        {draft.context && (
                            <div>
                                <dt>Direction</dt>
                                <dd>{draft.context}</dd>
                            </div>
                        )}
                    </dl>
                    <div className="menu-add-nav">
                        <button
                            className="btn btn-secondary"
                            onClick={() => setStep("recipes")}
                        >
                            Back
                        </button>
                        <button
                            className="btn btn-primary"
                            onClick={() => {
                                onDraft(draft);
                                setStep("confirm");
                            }}
                        >
                            Preview on the menu
                        </button>
                    </div>
                </div>
            )}

            {step === "confirm" && (
                <div className="menu-add-step">
                    <p className="menu-add-hint">
                        The additions are drafted in green on the menu. Approve
                        to {generateCount > 0 ? "write the new recipes and " : ""}
                        save them to this meal.
                    </p>
                    {error && <p className="menu-chat-error">{error}</p>}
                    <div className="menu-add-nav">
                        <button
                            className="btn btn-secondary"
                            disabled={busy}
                            onClick={() => {
                                onClearDraft();
                                setStep("review");
                            }}
                        >
                            Back
                        </button>
                        <button
                            className="btn btn-success"
                            disabled={busy}
                            onClick={onApprove}
                        >
                            {busy
                                ? generateCount > 0
                                    ? "Writing recipes..."
                                    : "Saving..."
                                : "Approve changes"}
                        </button>
                    </div>
                </div>
            )}
        </>
    );
}
