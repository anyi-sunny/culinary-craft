import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowLeft, Check, ChevronDown, Search, Undo2, X } from "lucide-react";
import { saveMeal } from "../../lib/mealsApiClient";
import { creatorName } from "../../lib/recipeUtils";
import { ICON_BG_COLORS } from "../../lib/profileIcons";

/**
 * An opened menu: title, serving size, then the courses — each course a
 * named heading (Appetizer, Main, ...) over its dishes, each dish row a
 * recipe title with a leader line out to a chevron. The chevron drops
 * down the slot's options (build with AI / find existing / remove),
 * styled like dish descriptions on a real menu.
 *
 * Every change saves automatically; before each save the previous state
 * is pushed onto an in-memory undo stack, so any change made while the
 * menu is open can be undone. The stack lives only as long as the menu
 * is open (the component remounts per open) — no persistent cache.
 */

// What undo restores: exactly the user-editable fields the save sends.
// coverBg is always a string ("" = the default cream cover) so clearing
// the color round-trips and undoes like any other change.
const snapshotOf = (meal) => ({
    title: meal.title,
    servings: meal.servings,
    courses: meal.courses || [],
    coverBg: meal.coverBg || "",
});

// The cover palette: default cream first, then the profile avatar colors.
const COVER_COLORS = ["", ...ICON_BG_COLORS];

export default function MealMenu({ meal: initialMeal, recipes, onClose, onUpdated }) {
    const [meal, setMeal] = useState(initialMeal);
    // "ci-si" key of the dish row whose options are dropped down, if any.
    const [openSlot, setOpenSlot] = useState(null);
    // {ci, si} of the dish being replaced via the recipe picker, if any.
    const [picking, setPicking] = useState(null);
    const [search, setSearch] = useState("");
    const [saveError, setSaveError] = useState("");
    const undoStackRef = useRef([]);
    const [undoDepth, setUndoDepth] = useState(0);

    useEffect(() => {
        const onKey = (e) => {
            if (e.key === "Escape") onClose();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [onClose]);

    const titleOf = (recipeId) =>
        recipes.find((r) => r.recipeId === recipeId)?.title ||
        "A recipe no longer available";

    const pickerRecipes = useMemo(() => {
        const q = search.trim().toLowerCase();
        const list = q
            ? recipes.filter((r) => (r.title || "").toLowerCase().includes(q))
            : recipes;
        return list.slice(0, 60);
    }, [recipes, search]);

    // Auto-save: apply optimistically, keep the previous state for undo,
    // revert (and drop the undo entry) if the save fails.
    const commit = async (next) => {
        const prev = meal;
        setMeal(next);
        setSaveError("");
        undoStackRef.current.push(snapshotOf(prev));
        setUndoDepth(undoStackRef.current.length);
        try {
            const saved = await saveMeal({
                mealId: next.mealId,
                ...snapshotOf(next),
            });
            onUpdated(saved);
        } catch (err) {
            console.error("Error saving meal:", err);
            undoStackRef.current.pop();
            setUndoDepth(undoStackRef.current.length);
            setMeal(prev);
            setSaveError("That change didn't save — please try again.");
        }
    };

    const undo = async () => {
        const snapshot = undoStackRef.current.pop();
        if (!snapshot) return;
        setUndoDepth(undoStackRef.current.length);
        const prev = meal;
        const next = { ...meal, ...snapshot };
        setMeal(next);
        setSaveError("");
        setOpenSlot(null);
        setPicking(null);
        try {
            const saved = await saveMeal({
                mealId: next.mealId,
                ...snapshotOf(next),
            });
            onUpdated(saved);
        } catch (err) {
            console.error("Error undoing meal change:", err);
            undoStackRef.current.push(snapshot);
            setUndoDepth(undoStackRef.current.length);
            setMeal(prev);
            setSaveError("Couldn't undo just now — please try again.");
        }
    };

    const courses = meal.courses || [];

    const removeDish = (ci, si) => {
        setOpenSlot(null);
        commit({
            ...meal,
            courses: courses.map((course, i) =>
                i === ci
                    ? {
                          ...course,
                          recipeIds: course.recipeIds.filter(
                              (_, j) => j !== si
                          ),
                      }
                    : course
            ),
        });
    };

    const replaceDish = (ci, si, recipeId) => {
        setPicking(null);
        setOpenSlot(null);
        commit({
            ...meal,
            courses: courses.map((course, i) =>
                i === ci
                    ? {
                          ...course,
                          recipeIds: course.recipeIds.map((rid, j) =>
                              j === si ? recipeId : rid
                          ),
                      }
                    : course
            ),
        });
    };

    return (
        <div className="modal-overlay" onClick={onClose}>
            <div
                className="modal-content menu-modal"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="menu-toolbar">
                    {undoDepth > 0 ? (
                        <button className="menu-undo" onClick={undo}>
                            <Undo2 size={14} strokeWidth={2} />
                            Undo
                        </button>
                    ) : (
                        <span />
                    )}
                    <button
                        className="menu-close"
                        aria-label="Close menu"
                        onClick={onClose}
                    >
                        <X size={16} />
                    </button>
                </div>

                <div className="menu-paper">
                    <header className="menu-head">
                        <h2 className="menu-title">{meal.title}</h2>
                        {meal.servings ? (
                            <p className="menu-servings">
                                Serves {meal.servings}
                            </p>
                        ) : null}
                        <span className="menu-rule" aria-hidden="true" />
                    </header>

                    {saveError && (
                        <p className="menu-save-error">{saveError}</p>
                    )}

                    {picking !== null ? (
                        <div className="menu-picker">
                            <div className="menu-picker-head">
                                <button
                                    className="menu-picker-back"
                                    onClick={() => setPicking(null)}
                                >
                                    <ArrowLeft size={14} strokeWidth={2} />
                                    Back to the menu
                                </button>
                                <div className="menu-picker-search">
                                    <Search size={14} strokeWidth={2} />
                                    <input
                                        type="text"
                                        placeholder="Search recipes"
                                        value={search}
                                        onChange={(e) => setSearch(e.target.value)}
                                        autoFocus
                                    />
                                </div>
                            </div>
                            <div className="menu-picker-list">
                                {pickerRecipes.length === 0 ? (
                                    <p className="menu-picker-empty">
                                        No recipes match that search.
                                    </p>
                                ) : (
                                    pickerRecipes.map((recipe) => (
                                        <button
                                            key={recipe.recipeId}
                                            className="menu-picker-item"
                                            onClick={() =>
                                                replaceDish(
                                                    picking.ci,
                                                    picking.si,
                                                    recipe.recipeId
                                                )
                                            }
                                        >
                                            <span className="menu-picker-title">
                                                {recipe.title}
                                            </span>
                                            {creatorName(recipe) && (
                                                <span className="menu-picker-byline">
                                                    by {creatorName(recipe)}
                                                </span>
                                            )}
                                        </button>
                                    ))
                                )}
                            </div>
                        </div>
                    ) : (
                        <>
                        <div className="menu-courses">
                            {courses.every(
                                (c) => (c.recipeIds || []).length === 0
                            ) && (
                                <p className="menu-empty">
                                    This menu has no dishes yet.
                                </p>
                            )}
                            {courses.map((course, ci) => (
                                <section
                                    key={`${course.name}-${ci}`}
                                    className="menu-course-group"
                                >
                                    {course.name && (
                                        <h3 className="menu-course-heading">
                                            {course.name}
                                        </h3>
                                    )}
                                    {(course.recipeIds || []).map(
                                        (recipeId, si) => {
                                            const slotKey = `${ci}-${si}`;
                                            const isOpen = openSlot === slotKey;
                                            return (
                                                <div
                                                    key={`${recipeId}-${slotKey}`}
                                                    className="menu-course"
                                                >
                                                    <button
                                                        className="menu-course-row"
                                                        aria-expanded={isOpen}
                                                        onClick={() =>
                                                            setOpenSlot(
                                                                isOpen
                                                                    ? null
                                                                    : slotKey
                                                            )
                                                        }
                                                    >
                                                        <span className="menu-course-title">
                                                            {titleOf(recipeId)}
                                                        </span>
                                                        <span
                                                            className="menu-course-leader"
                                                            aria-hidden="true"
                                                        />
                                                        <ChevronDown
                                                            size={16}
                                                            strokeWidth={2}
                                                            className={`menu-course-chevron${isOpen ? " open" : ""}`}
                                                        />
                                                    </button>
                                                    <AnimatePresence initial={false}>
                                                        {isOpen && (
                                                            <motion.div
                                                                className="menu-course-actions"
                                                                initial={{ height: 0, opacity: 0 }}
                                                                animate={{ height: "auto", opacity: 1 }}
                                                                exit={{ height: 0, opacity: 0 }}
                                                                transition={{
                                                                    duration: 0.26,
                                                                    ease: [0.22, 1, 0.36, 1],
                                                                }}
                                                            >
                                                                <div className="menu-course-actions-row">
                                                                    <button
                                                                        className="menu-action menu-action-soon"
                                                                        aria-disabled="true"
                                                                        title="Coming soon"
                                                                    >
                                                                        Build a new recipe with AI
                                                                    </button>
                                                                    <button
                                                                        className="menu-action"
                                                                        onClick={() => {
                                                                            setSearch("");
                                                                            setPicking({ ci, si });
                                                                        }}
                                                                    >
                                                                        Find an existing recipe
                                                                    </button>
                                                                    <button
                                                                        className="menu-action"
                                                                        onClick={() =>
                                                                            removeDish(ci, si)
                                                                        }
                                                                    >
                                                                        Remove this dish
                                                                    </button>
                                                                </div>
                                                            </motion.div>
                                                        )}
                                                    </AnimatePresence>
                                                </div>
                                            );
                                        }
                                    )}
                                </section>
                            ))}
                        </div>

                        <div className="menu-cover-colors">
                            <span className="menu-cover-colors-label">
                                Cover color
                            </span>
                            <div className="menu-cover-swatches">
                                {COVER_COLORS.map((color) => {
                                    const selected =
                                        (meal.coverBg || "") === color;
                                    return (
                                        <button
                                            key={color || "default"}
                                            className={`menu-cover-swatch${selected ? " selected" : ""}${color ? "" : " default"}`}
                                            style={
                                                color
                                                    ? { background: color }
                                                    : undefined
                                            }
                                            onClick={() =>
                                                !selected &&
                                                commit({
                                                    ...meal,
                                                    coverBg: color,
                                                })
                                            }
                                            aria-label={
                                                color
                                                    ? `Cover color ${color}`
                                                    : "Default cream cover"
                                            }
                                        >
                                            {selected && (
                                                <Check
                                                    size={12}
                                                    strokeWidth={3}
                                                />
                                            )}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}
