import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import ReactMarkdown from "react-markdown";
import {
    ArrowLeft,
    Bookmark,
    Check,
    ChefHat,
    ChevronDown,
    EyeOff,
    Globe,
    Pencil,
    Plus,
    Send,
    Trash2,
    Undo2,
    X,
} from "lucide-react";
import { useAuthenticator } from "@aws-amplify/ui-react";
import {
    saveMeal,
    setMealPublished,
    setMealHeart,
    deleteMeal,
} from "../../lib/mealsApiClient";
import { useAuthModal } from "../auth/authModalContext";
import { isHearted, heartedByList } from "../../lib/recipeUtils";
import { saveRecipe } from "../../lib/db";
import { invokeAgent } from "../../lib/agentApiClient";
import {
    swapContextPrefix,
    swapChatGreeting,
    additionPrompt,
} from "../../lib/mealPlanPrompts";
import AddToMenuPanel from "./AddToMenuPanel";
import { recipePath, formatCookTime, stepTimesTotal } from "../../lib/recipeUtils";
import MealCookMode from "../cook/MealCookMode";
import { ICON_BG_COLORS } from "../../lib/profileIcons";
import PublishContextModal from "../publish/PublishContextModal";
import RecipeViewPanel from "./RecipeViewPanel";
import ThinkingVerb from "../ThinkingVerb";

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
    context: meal.context || "",
});

// The cover palette: the profile avatar colors (no plain/white option —
// every meal carries a real color, defaulting to the creator's profile
// background at creation).
const COVER_COLORS = ICON_BG_COLORS;

export default function MealMenu({
    meal: initialMeal,
    recipes,
    onClose,
    onUpdated,
    // Called after a successful delete so the parent drops the meal and
    // closes the modal.
    onDeleted,
    // Called when the swap chat saves a new recipe, so the parent can
    // refresh its recipe catalog — extraRecipes only lives as long as this
    // modal, and without a refetch the new dish would read "no longer
    // available" on reopen.
    onRecipeCreated,
    // readOnly: a non-owner viewing a published meal (from Explore) — no
    // editing, no publish controls; dish rows navigate to the recipe.
    readOnly = false,
}) {
    const navigate = useNavigate();
    const [meal, setMeal] = useState(initialMeal);
    // "ci-si" key of the dish row whose options are dropped down, if any.
    const [openSlot, setOpenSlot] = useState(null);
    const [saveError, setSaveError] = useState("");
    const undoStackRef = useRef([]);
    const [undoDepth, setUndoDepth] = useState(0);
    // Inline title editing (owners only, via the pencil next to the title).
    const [editingTitle, setEditingTitle] = useState(false);
    const [titleDraft, setTitleDraft] = useState("");
    // Context page (the book's left page) editing + publish state.
    const [editingContext, setEditingContext] = useState(false);
    const [contextDraft, setContextDraft] = useState("");
    const [showPublishPrompt, setShowPublishPrompt] = useState(false);
    const [publishing, setPublishing] = useState(false);
    // Delete flow: confirm first — this cannot be undone.
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [deleteError, setDeleteError] = useState("");
    // The Add flow: the foot dropdown, the pending (green-tinted) draft
    // addition, and its approve state.
    // Saving (hearting) a meal — works for any logged-in viewer, exactly
    // like recipe bookmarks; guests get the login prompt.
    const { user } = useAuthenticator((ctx) => [ctx.user]);
    const viewerId = user?.userId || null;
    const { requireLogin } = useAuthModal();
    const hearted = isHearted(meal, viewerId);
    const toggleMealHeart = async () => {
        if (!viewerId) {
            requireLogin();
            return;
        }
        const on = !hearted;
        const set = new Set(heartedByList(meal));
        if (on) set.add(viewerId);
        else set.delete(viewerId);
        const next = { ...meal, heartedBy: [...set] };
        setMeal(next);
        onUpdated?.(next);
        try {
            await setMealHeart(meal.mealId, on);
        } catch (err) {
            console.error("Meal heart toggle failed:", err);
            setMeal(meal);
            onUpdated?.(meal);
        }
    };

    const [showMealCook, setShowMealCook] = useState(false);
    const [addDropOpen, setAddDropOpen] = useState(false);
    const addDropRef = useRef(null);
    const [draftAddition, setDraftAddition] = useState(null);
    const [addBusy, setAddBusy] = useState(false);
    const [addError, setAddError] = useState("");

    useEffect(() => {
        if (!addDropOpen) return;
        const onClick = (e) => {
            if (addDropRef.current && !addDropRef.current.contains(e.target)) {
                setAddDropOpen(false);
            }
        };
        document.addEventListener("mousedown", onClick);
        return () => document.removeEventListener("mousedown", onClick);
    }, [addDropOpen]);

    // The dish panel (third page slot, right of the menu; the context page
    // slides away while it's open). mode "view" shows the recipe with the
    // Swap / AI buttons; mode "chat" is the swap-a-dish mini chat (same
    // recipe-chef agent as the main chat, opened with this menu's context).
    const [panel, setPanel] = useState(null); // {mode, ci, si, courseName, dishTitle}
    const [chatMsgs, setChatMsgs] = useState([]);
    const apiHistoryRef = useRef([]);
    const [chatInput, setChatInput] = useState("");
    const [chatBusy, setChatBusy] = useState(false);
    const [chatError, setChatError] = useState("");
    const [candidate, setCandidate] = useState(null);
    const [applyingRecipe, setApplyingRecipe] = useState(false);
    // Recipes created through the chat, so their titles resolve instantly.
    const [extraRecipes, setExtraRecipes] = useState({});

    const published = meal.published !== false;
    // The book spread: context on the left page, menu on the right. Owners
    // always get the left page (to write context); guests only when there
    // is context to read.
    const bookMode = !readOnly || Boolean(meal.context);

    // Escape peels one layer at a time: never close the whole menu out
    // from under the publish/delete dialogs (typed context would be lost)
    // or an open side panel — close the topmost surface instead.
    useEffect(() => {
        const onKey = (e) => {
            if (e.key !== "Escape") return;
            if (showPublishPrompt || confirmDelete) return;
            // Cook Mode / Consult Inventory portal outside this tree but
            // live inside the panel — never yank the modal out from under
            // a running cook session or inventory check.
            if (
                document.querySelector(
                    ".cook-mode, .meal-cook, .consult-inventory-modal"
                )
            ) {
                return;
            }
            if (panel) {
                setPanel(null);
                setDraftAddition(null);
                setAddError("");
                return;
            }
            onClose();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [onClose, showPublishPrompt, confirmDelete, panel]);

    const titleOf = (recipeId) =>
        extraRecipes[recipeId]?.title ||
        recipes.find((r) => r.recipeId === recipeId)?.title ||
        "A recipe no longer available";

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
        setPanel(null);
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

    // Publish/hide, mirroring recipes: publishing prompts for optional
    // context, hiding keeps whatever context is stored.
    const confirmPublish = async (context) => {
        setPublishing(true);
        setSaveError("");
        try {
            const saved = await setMealPublished(meal.mealId, true, context);
            setMeal((prev) => ({ ...prev, ...saved }));
            onUpdated?.(saved);
            setShowPublishPrompt(false);
        } catch (err) {
            console.error("Error publishing meal:", err);
            setSaveError("Couldn't publish this meal — please try again.");
        } finally {
            setPublishing(false);
        }
    };

    const handleDelete = async () => {
        if (deleting) return;
        setDeleting(true);
        setDeleteError("");
        try {
            await deleteMeal(meal.mealId);
            onDeleted?.(meal.mealId);
        } catch (err) {
            console.error("Error deleting meal:", err);
            setDeleteError("Couldn't delete this meal — please try again.");
            setDeleting(false);
        }
    };

    const hideMeal = async () => {
        setSaveError("");
        try {
            const saved = await setMealPublished(meal.mealId, false);
            setMeal((prev) => ({ ...prev, ...saved }));
            onUpdated?.(saved);
        } catch (err) {
            console.error("Error hiding meal:", err);
            setSaveError("Couldn't hide this meal — please try again.");
        }
    };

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
        setPanel(null);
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

    const openAiSwap = (ci, si, courseName, dishTitle) => {
        const greeting = swapChatGreeting(dishTitle, courseName);
        apiHistoryRef.current = [
            {
                role: "user",
                content: swapContextPrefix(meal, titleOf, courseName, dishTitle),
            },
            { role: "assistant", content: greeting },
        ];
        setChatMsgs([{ role: "assistant", content: greeting }]);
        setCandidate(null);
        setChatError("");
        setChatInput("");
        setPanel({ mode: "chat", ci, si, courseName, dishTitle });
        setOpenSlot(null);
        setEditingContext(false);
    };

    // The View/Change Recipe panel: the dish's recipe in the third page
    // slot, carrying the Swap and AI-chat actions.
    const openView = (ci, si, courseName, recipeId) => {
        setPanel({
            mode: "view",
            ci,
            si,
            courseName,
            dishTitle: titleOf(recipeId),
            recipeId,
        });
        setOpenSlot(null);
        setEditingContext(false);
    };

    const sendChat = async () => {
        const text = chatInput.trim();
        if (!text || chatBusy) return;
        setChatMsgs((prev) => [...prev, { role: "user", content: text }]);
        setChatInput("");
        setChatBusy(true);
        setChatError("");
        const history = [
            ...apiHistoryRef.current,
            { role: "user", content: text },
        ];
        try {
            const res = await invokeAgent(history);
            apiHistoryRef.current = [
                ...history,
                { role: "assistant", content: res.output || "..." },
            ];
            setChatMsgs((prev) => [
                ...prev,
                { role: "assistant", content: res.output || "..." },
            ]);
            if (res.recipe) setCandidate(res.recipe);
        } catch (err) {
            console.error("Swap chat failed:", err);
            // Roll the unanswered turn back so a resend doesn't duplicate.
            setChatMsgs((prev) => prev.slice(0, -1));
            setChatInput(text);
            setChatError(err.message || "That didn't go through — try again.");
        } finally {
            setChatBusy(false);
        }
    };

    // Every dish on the menu, resolved and deduped — what "Cook this
    // Meal" cooks, and where the menu's headline time comes from (the
    // longest dish: courses cook in parallel).
    const cookDishes = (() => {
        const seen = new Set();
        const out = [];
        for (const course of courses) {
            for (const rid of course.recipeIds || []) {
                if (seen.has(rid)) continue;
                seen.add(rid);
                const r =
                    extraRecipes[rid] ||
                    recipes.find((x) => x.recipeId === rid);
                if (r) out.push(r);
            }
        }
        return out;
    })();
    const mealMinutes = cookDishes.reduce(
        (max, r) => Math.max(max, stepTimesTotal(r) || 0),
        0
    );

    // Green-tinted preview rows for a drafted addition. When the target
    // course already exists on the menu they append inside its section;
    // otherwise the whole new course renders as a green section.
    const draftCourseIndex = draftAddition
        ? courses.findIndex(
              (c) =>
                  (c.name || "").toLowerCase() ===
                  draftAddition.courseName.toLowerCase()
          )
        : -1;

    const renderDraftRows = () =>
        draftAddition && (
            <>
                {draftAddition.existingIds.map((rid) => (
                    <div key={`draft-${rid}`} className="menu-course">
                        <div className="menu-course-line">
                            <div className="menu-course-row menu-draft-row">
                                <span className="menu-course-title added">
                                    {titleOf(rid)}
                                </span>
                                <span
                                    className="menu-course-leader added"
                                    aria-hidden="true"
                                />
                            </div>
                        </div>
                    </div>
                ))}
                {Array.from({ length: draftAddition.generateCount }).map(
                    (_, i) => (
                        <div key={`draft-new-${i}`} className="menu-course">
                            <div className="menu-course-line">
                                <div className="menu-course-row menu-draft-row">
                                    <span className="menu-course-title added pending">
                                        New recipe — to be composed
                                    </span>
                                    <span
                                        className="menu-course-leader added"
                                        aria-hidden="true"
                                    />
                                </div>
                            </div>
                        </div>
                    )
                )}
            </>
        );

    const openAdd = (kind) => {
        setAddDropOpen(false);
        setDraftAddition(null);
        setAddError("");
        setPanel({ mode: "add", kind });
        setOpenSlot(null);
        setEditingContext(false);
    };

    const closeAddPanel = () => {
        setPanel(null);
        setDraftAddition(null);
        setAddError("");
    };

    // Approve the drafted addition: write any requested new recipes (with
    // the meal's remembered restrictions/context), then save the expanded
    // courses — and the updated planContext — onto the meal.
    const approveAddition = async () => {
        if (!draftAddition || addBusy) return;
        setAddBusy(true);
        setAddError("");
        const { courseName, existingIds, generateCount, context } =
            draftAddition;
        try {
            const ids = [...existingIds];
            for (let k = 0; k < generateCount; k++) {
                const prompt = additionPrompt(
                    meal,
                    titleOf,
                    courseName,
                    context,
                    k + 1,
                    generateCount
                );
                let res = await invokeAgent([
                    { role: "user", content: prompt },
                ]);
                if (!res?.recipe) {
                    res = await invokeAgent([
                        { role: "user", content: prompt },
                        { role: "assistant", content: res?.output || "..." },
                        {
                            role: "user",
                            content:
                                "Produce the complete recipe now, in this turn.",
                        },
                    ]);
                }
                if (!res?.recipe) {
                    throw new Error(
                        "A new recipe didn't come together — please try again."
                    );
                }
                const savedRecipe = await saveRecipe(res.recipe);
                setExtraRecipes((prev) => ({
                    ...prev,
                    [savedRecipe.recipeId]: savedRecipe,
                }));
                onRecipeCreated?.(savedRecipe);
                ids.push(savedRecipe.recipeId);
            }

            const lower = courseName.toLowerCase();
            const idx = courses.findIndex(
                (c) => (c.name || "").toLowerCase() === lower
            );
            const nextCourses =
                idx >= 0
                    ? courses.map((c, i) =>
                          i === idx
                              ? {
                                    ...c,
                                    recipeIds: [
                                        ...(c.recipeIds || []),
                                        ...ids,
                                    ],
                                }
                              : c
                      )
                    : [...courses, { name: courseName, recipeIds: ids }];
            const next = { ...meal, courses: nextCourses };

            // Keep planContext's course counts in step so future AI edits
            // see the menu as it now stands.
            let planContext;
            if (meal.planContext) {
                const pc = meal.planContext;
                if (lower === "beverages") {
                    planContext = {
                        ...pc,
                        beverages: (Number(pc.beverages) || 0) + ids.length,
                    };
                } else {
                    const pcCourses = Array.isArray(pc.courses)
                        ? pc.courses
                        : [];
                    const has = pcCourses.some(
                        (c) => (c.name || "").toLowerCase() === lower
                    );
                    planContext = {
                        ...pc,
                        courses: has
                            ? pcCourses.map((c) =>
                                  (c.name || "").toLowerCase() === lower
                                      ? {
                                            ...c,
                                            count:
                                                (Number(c.count) || 0) +
                                                ids.length,
                                        }
                                      : c
                              )
                            : [...pcCourses, { name: courseName, count: ids.length }],
                    };
                }
            }

            undoStackRef.current.push(snapshotOf(meal));
            setUndoDepth(undoStackRef.current.length);
            setMeal(next);
            try {
                const saved = await saveMeal({
                    mealId: next.mealId,
                    ...snapshotOf(next),
                    ...(planContext && { planContext }),
                });
                onUpdated(saved);
            } catch (err) {
                undoStackRef.current.pop();
                setUndoDepth(undoStackRef.current.length);
                setMeal(meal);
                throw err;
            }
            closeAddPanel();
        } catch (err) {
            console.error("Error adding to the menu:", err);
            setAddError(
                err.message || "Couldn't add to the menu — please try again."
            );
        } finally {
            setAddBusy(false);
        }
    };

    const applyCandidate = async () => {
        if (!candidate || applyingRecipe || !panel) return;
        setApplyingRecipe(true);
        setChatError("");
        try {
            const saved = await saveRecipe(candidate);
            setExtraRecipes((prev) => ({ ...prev, [saved.recipeId]: saved }));
            onRecipeCreated?.(saved);
            replaceDish(panel.ci, panel.si, saved.recipeId);
        } catch (err) {
            console.error("Couldn't apply the new recipe:", err);
            setChatError("Couldn't save the new recipe — please try again.");
        } finally {
            setApplyingRecipe(false);
        }
    };

    return (
        <>
        <div
            className="modal-overlay menu-modal-overlay"
            onClick={onClose}
            data-lenis-prevent
        >
            <div
                className={`modal-content menu-modal${bookMode ? " menu-modal--book" : ""}`}
                onClick={(e) => e.stopPropagation()}
            >
                <div className="menu-toolbar">
                    <div className="menu-toolbar-left">
                        {!readOnly && undoDepth > 0 && (
                            <button className="menu-undo" onClick={undo}>
                                <Undo2 size={14} strokeWidth={2} />
                                Undo
                            </button>
                        )}
                        {!readOnly &&
                            (published ? (
                                <button className="menu-undo" onClick={hideMeal}>
                                    <EyeOff size={14} strokeWidth={2} />
                                    Hide from Explore
                                </button>
                            ) : (
                                <button
                                    className="menu-undo menu-publish"
                                    onClick={() => setShowPublishPrompt(true)}
                                >
                                    <Globe size={14} strokeWidth={2} />
                                    Publish
                                </button>
                            ))}
                        {!readOnly && (
                            <button
                                className="menu-undo menu-delete"
                                onClick={() => {
                                    setDeleteError("");
                                    setConfirmDelete(true);
                                }}
                            >
                                <Trash2 size={14} strokeWidth={2} />
                                Delete
                            </button>
                        )}
                        <button
                            className={`menu-undo menu-heart${hearted ? " hearted" : ""}`}
                            title={hearted ? "Remove from saved" : "Save this meal"}
                            onClick={toggleMealHeart}
                        >
                            <Bookmark
                                size={14}
                                strokeWidth={2}
                                fill={hearted ? "currentColor" : "none"}
                            />
                            {hearted ? "Saved" : "Save"}
                        </button>
                    </div>
                    <button
                        className="menu-close"
                        aria-label="Close menu"
                        onClick={onClose}
                    >
                        <X size={16} />
                    </button>
                </div>

                <div
                    className={
                        bookMode
                            ? `menu-book${panel ? " chat-open" : ""}${draftAddition ? " draft-preview" : ""}`
                            : ""
                    }
                >
                <AnimatePresence initial={false} mode="popLayout">
                {bookMode && !panel && (
                    <motion.aside
                        key="context-page"
                        className={`menu-page menu-context-page${meal.coverBg ? " colored" : ""}`}
                        style={
                            meal.coverBg
                                ? { background: meal.coverBg }
                                : undefined
                        }
                        initial={{ x: -60, opacity: 0 }}
                        animate={{ x: 0, opacity: 1 }}
                        exit={{ x: -60, opacity: 0 }}
                        transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                    >
                        <h3 className="menu-course-heading">
                            About this menu
                        </h3>
                        {editingContext ? (
                            <>
                                <textarea
                                    className="menu-context-input"
                                    rows={8}
                                    value={contextDraft}
                                    autoFocus
                                    placeholder="The occasion, the story, what ties these courses together..."
                                    onChange={(e) =>
                                        setContextDraft(e.target.value)
                                    }
                                />
                                <div className="menu-context-actions">
                                    <button
                                        className="btn btn-secondary"
                                        onClick={() => setEditingContext(false)}
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        className="btn btn-primary"
                                        onClick={() => {
                                            commit({
                                                ...meal,
                                                context: contextDraft.trim(),
                                            });
                                            setEditingContext(false);
                                        }}
                                    >
                                        Save
                                    </button>
                                </div>
                            </>
                        ) : (
                            <>
                                <p
                                    className={`menu-context-text${meal.context ? "" : " empty"}`}
                                >
                                    {meal.context ||
                                        "A few words about this menu — the occasion, the story. Shown alongside the meal when it's shared."}
                                </p>
                                {!readOnly && (
                                    <button
                                        className="menu-context-edit"
                                        onClick={() => {
                                            setContextDraft(meal.context || "");
                                            setEditingContext(true);
                                        }}
                                    >
                                        <Pencil size={13} strokeWidth={2} />
                                        {meal.context ? "Edit" : "Add context"}
                                    </button>
                                )}
                            </>
                        )}

                        {!readOnly && (
                            <div className="menu-cover-colors">
                                <span className="menu-cover-colors-label">
                                    Cover color
                                </span>
                                <div className="menu-cover-swatches">
                                    {COVER_COLORS.map((color) => {
                                        const selected = meal.coverBg === color;
                                        return (
                                            <button
                                                key={color}
                                                className={`menu-cover-swatch${selected ? " selected" : ""}`}
                                                style={{ background: color }}
                                                onClick={() =>
                                                    !selected &&
                                                    commit({
                                                        ...meal,
                                                        coverBg: color,
                                                    })
                                                }
                                                aria-label={`Cover color ${color}`}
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
                        )}
                    </motion.aside>
                )}
                </AnimatePresence>

                <div className={`menu-paper${bookMode ? " menu-page" : ""}`}>
                    <header className="menu-head">
                        {editingTitle && !readOnly ? (
                            <input
                                className="menu-title-input"
                                value={titleDraft}
                                autoFocus
                                onChange={(e) => setTitleDraft(e.target.value)}
                                onBlur={() => {
                                    setEditingTitle(false);
                                    const next = titleDraft.trim();
                                    if (next && next !== meal.title) {
                                        commit({ ...meal, title: next });
                                    }
                                }}
                                onKeyDown={(e) =>
                                    e.key === "Enter" && e.currentTarget.blur()
                                }
                            />
                        ) : (
                            <h2 className="menu-title">
                                {meal.title}
                                {!readOnly && (
                                    <button
                                        className="menu-title-edit"
                                        aria-label="Edit title"
                                        onClick={() => {
                                            setTitleDraft(meal.title || "");
                                            setEditingTitle(true);
                                        }}
                                    >
                                        <Pencil size={14} strokeWidth={2} />
                                    </button>
                                )}
                            </h2>
                        )}
                        {meal.servings ? (
                            <p className="menu-servings">
                                Serves {meal.servings}
                            </p>
                        ) : null}
                        {formatCookTime(mealMinutes) && (
                            <p className="menu-servings">
                                About {formatCookTime(mealMinutes)} to cook
                            </p>
                        )}
                        <span className="menu-rule" aria-hidden="true" />
                    </header>

                    {saveError && (
                        <p className="menu-save-error">{saveError}</p>
                    )}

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
                                            // Read-only rows link to the dish
                                            // itself instead of editing it.
                                            if (readOnly) {
                                                const dish = recipes.find(
                                                    (r) =>
                                                        r.recipeId === recipeId
                                                );
                                                return (
                                                    <div
                                                        key={`${recipeId}-${slotKey}`}
                                                        className="menu-course"
                                                    >
                                                        <button
                                                            className="menu-course-row"
                                                            disabled={!dish}
                                                            title={
                                                                dish
                                                                    ? "View this recipe"
                                                                    : undefined
                                                            }
                                                            onClick={() => {
                                                                if (!dish) return;
                                                                onClose();
                                                                navigate(
                                                                    recipePath(dish)
                                                                );
                                                            }}
                                                        >
                                                            <span className="menu-course-title">
                                                                {titleOf(recipeId)}
                                                            </span>
                                                            <span
                                                                className="menu-course-leader"
                                                                aria-hidden="true"
                                                            />
                                                        </button>
                                                    </div>
                                                );
                                            }
                                            return (
                                                <div
                                                    key={`${recipeId}-${slotKey}`}
                                                    className="menu-course"
                                                >
                                                    <div className="menu-course-line">
                                                        <button
                                                            className="menu-course-row"
                                                            title="View this recipe"
                                                            onClick={() =>
                                                                openView(
                                                                    ci,
                                                                    si,
                                                                    course.name ||
                                                                        "the menu",
                                                                    recipeId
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
                                                        </button>
                                                        <button
                                                            className="menu-course-toggle"
                                                            aria-expanded={isOpen}
                                                            aria-label="Dish options"
                                                            onClick={() =>
                                                                setOpenSlot(
                                                                    isOpen
                                                                        ? null
                                                                        : slotKey
                                                                )
                                                            }
                                                        >
                                                            <ChevronDown
                                                                size={16}
                                                                strokeWidth={2}
                                                                className={`menu-course-chevron${isOpen ? " open" : ""}`}
                                                            />
                                                        </button>
                                                    </div>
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
                                                                        className="menu-action"
                                                                        onClick={() =>
                                                                            removeDish(ci, si)
                                                                        }
                                                                    >
                                                                        Remove this recipe
                                                                    </button>
                                                                </div>
                                                            </motion.div>
                                                        )}
                                                    </AnimatePresence>
                                                </div>
                                            );
                                        }
                                    )}
                                    {draftCourseIndex === ci &&
                                        renderDraftRows()}
                                </section>
                            ))}

                            {draftAddition && draftCourseIndex === -1 && (
                                <section className="menu-course-group">
                                    <h3 className="menu-course-heading added">
                                        {draftAddition.courseName}
                                    </h3>
                                    {renderDraftRows()}
                                </section>
                            )}
                        </div>

                        <div className="menu-cook-meal">
                            {!readOnly && (
                                <div className="menu-add-drop" ref={addDropRef}>
                                    <button
                                        className="btn btn-secondary menu-add-btn"
                                        aria-haspopup="menu"
                                        aria-expanded={addDropOpen}
                                        onClick={() =>
                                            setAddDropOpen((v) => !v)
                                        }
                                    >
                                        <Plus size={16} strokeWidth={2.2} />
                                        Add
                                    </button>
                                    {addDropOpen && (
                                        <div
                                            className="menu-view-menu menu-add-menu"
                                            role="menu"
                                        >
                                            <button
                                                role="menuitem"
                                                className="menu-view-option"
                                                onClick={() => openAdd("course")}
                                            >
                                                Add a course
                                            </button>
                                            <button
                                                role="menuitem"
                                                className="menu-view-option"
                                                onClick={() => openAdd("recipe")}
                                            >
                                                Add a recipe to a course
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}
                            <button
                                className="btn btn-primary"
                                disabled={cookDishes.length === 0}
                                title={
                                    cookDishes.length === 0
                                        ? "No cookable dishes on this menu yet"
                                        : "Cook every course, side by side"
                                }
                                onClick={() => setShowMealCook(true)}
                            >
                                <ChefHat size={16} strokeWidth={2.2} />
                                Cook this Meal
                            </button>
                        </div>
                </div>

                <AnimatePresence initial={false} mode="popLayout">
                {panel && panel.mode === "view" && (
                    <motion.aside
                        key="view-page"
                        className="menu-page menu-chat-page menu-view-page"
                        initial={{ x: 60, opacity: 0 }}
                        animate={{ x: 0, opacity: 1 }}
                        exit={{ x: 60, opacity: 0 }}
                        transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                    >
                        <RecipeViewPanel
                            key={`${panel.ci}-${panel.si}-${panel.recipeId}`}
                            dishTitle={panel.dishTitle}
                            recipe={
                                extraRecipes[panel.recipeId] ||
                                recipes.find(
                                    (r) => r.recipeId === panel.recipeId
                                ) ||
                                null
                            }
                            recipes={recipes}
                            onClose={() => setPanel(null)}
                            onSwapPick={(rid) =>
                                replaceDish(panel.ci, panel.si, rid)
                            }
                            onOpenChat={() =>
                                openAiSwap(
                                    panel.ci,
                                    panel.si,
                                    panel.courseName,
                                    panel.dishTitle
                                )
                            }
                        />
                    </motion.aside>
                )}

                {panel && panel.mode === "chat" && (
                    <motion.aside
                        key="chat-page"
                        className="menu-page menu-chat-page"
                        initial={{ x: 60, opacity: 0 }}
                        animate={{ x: 0, opacity: 1 }}
                        exit={{ x: 60, opacity: 0 }}
                        transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                    >
                        <div className="menu-chat-head">
                            <button
                                className="menu-page-back"
                                aria-label="Back to the menu"
                                onClick={() => setPanel(null)}
                            >
                                <ArrowLeft size={16} strokeWidth={2} />
                            </button>
                            <h3 className="menu-course-heading">
                                Rework a dish
                            </h3>
                        </div>
                        <p className="menu-chat-note">
                            Same chef as the recipe chat — and it already
                            knows this menu's servings, restrictions, and
                            other courses.
                        </p>
                        <div className="menu-chat-msgs">
                            {chatMsgs.map((m, i) => (
                                <div
                                    key={i}
                                    className={`menu-chat-msg ${m.role}`}
                                >
                                    {m.role === "assistant" ? (
                                        <ReactMarkdown>
                                            {m.content}
                                        </ReactMarkdown>
                                    ) : (
                                        m.content
                                    )}
                                </div>
                            ))}
                            {chatBusy && (
                                <div className="menu-chat-msg assistant">
                                    <ThinkingVerb />
                                </div>
                            )}
                        </div>
                        {candidate && !chatBusy && (
                            <button
                                className="btn btn-success menu-chat-use"
                                disabled={applyingRecipe}
                                onClick={applyCandidate}
                            >
                                {applyingRecipe
                                    ? "Adding to the menu..."
                                    : `Use "${candidate.title}"`}
                            </button>
                        )}
                        {chatError && (
                            <p className="menu-chat-error">{chatError}</p>
                        )}
                        <div className="menu-chat-input">
                            <input
                                type="text"
                                placeholder="Describe the new dish..."
                                value={chatInput}
                                disabled={chatBusy}
                                onChange={(e) => setChatInput(e.target.value)}
                                onKeyDown={(e) =>
                                    e.key === "Enter" && sendChat()
                                }
                            />
                            <button
                                className="menu-chat-send"
                                aria-label="Send"
                                disabled={chatBusy || !chatInput.trim()}
                                onClick={sendChat}
                            >
                                <Send size={15} strokeWidth={2} />
                            </button>
                        </div>
                    </motion.aside>
                )}

                {panel && panel.mode === "add" && (
                    <motion.aside
                        key="add-page"
                        className="menu-page menu-chat-page menu-add-page"
                        initial={{ x: 60, opacity: 0 }}
                        animate={{ x: 0, opacity: 1 }}
                        exit={{ x: 60, opacity: 0 }}
                        transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                    >
                        <AddToMenuPanel
                            key={panel.kind}
                            kind={panel.kind}
                            courseNames={courses
                                .map((c) => c.name)
                                .filter(Boolean)}
                            recipes={recipes}
                            titleOf={titleOf}
                            busy={addBusy}
                            error={addError}
                            onDraft={setDraftAddition}
                            onClearDraft={() => setDraftAddition(null)}
                            onApprove={approveAddition}
                            onClose={closeAddPanel}
                        />
                    </motion.aside>
                )}
                </AnimatePresence>
                </div>
            </div>
        </div>
        {showPublishPrompt && (
            <PublishContextModal
                title={meal.title}
                kind="meal"
                initialContext={meal.context || ""}
                busy={publishing}
                onClose={() => !publishing && setShowPublishPrompt(false)}
                onConfirm={confirmPublish}
            />
        )}
        {showMealCook &&
            createPortal(
                <MealCookMode
                    meal={meal}
                    dishes={cookDishes}
                    onExit={() => setShowMealCook(false)}
                />,
                document.body
            )}
        {confirmDelete && (
            <div
                className="modal-overlay publish-context-overlay"
                onClick={() => !deleting && setConfirmDelete(false)}
            >
                <div
                    className="modal-content menu-delete-modal"
                    onClick={(e) => e.stopPropagation()}
                >
                    <span className="menu-delete-icon">
                        <Trash2 size={22} strokeWidth={1.9} />
                    </span>
                    <h2>Delete "{meal.title}"?</h2>
                    <p>
                        This permanently deletes the meal — the recipes on
                        its menu stay in your recipe book. This action
                        cannot be undone.
                    </p>
                    {deleteError && (
                        <p className="menu-delete-error">{deleteError}</p>
                    )}
                    <div className="menu-delete-actions">
                        <button
                            className="btn btn-secondary"
                            disabled={deleting}
                            onClick={() => setConfirmDelete(false)}
                        >
                            Cancel
                        </button>
                        <button
                            className="btn btn-danger"
                            disabled={deleting}
                            onClick={handleDelete}
                        >
                            {deleting ? "Deleting..." : "Delete Meal"}
                        </button>
                    </div>
                </div>
            </div>
        )}
        </>
    );
}
