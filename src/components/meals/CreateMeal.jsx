import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import {
    motion,
    AnimatePresence,
    Reorder,
    useDragControls,
} from "framer-motion";
import {
    ArrowLeft,
    ArrowRight,
    Check,
    ChevronDown,
    GripVertical,
    Lock,
    Minus,
    Pencil,
    Plus,
    Search,
    X,
} from "lucide-react";
import SplashTransition from "../SplashTransition";
import TopNav from "../nav/TopNav";
import ThinkingVerb from "../ThinkingVerb";
import { useAuthenticator } from "@aws-amplify/ui-react";
import { useProfile } from "../profile/profileContext";
import { useAuthModal } from "../auth/authModalContext";
import { usePageMeta } from "../../lib/usePageMeta";
import { useRecipes } from "../../lib/useRecipes";
import { creatorName } from "../../lib/recipeUtils";
import { saveMeal } from "../../lib/mealsApiClient";
import { saveRecipe } from "../../lib/db";
import { planMeal, invokeAgent } from "../../lib/agentApiClient";
import { dishPrompt } from "../../lib/mealPlanPrompts";
import RecipeViewPanel from "./RecipeViewPanel";
import { ICON_BG_COLORS } from "../../lib/profileIcons";
// The final menu card reuses the menu-paper classes from the meals view.
import "./MultiCourseMeal.css";
import "./CreateMeal.css";

/**
 * Multi-Course Meal builder — a slide-by-slide form collecting everything
 * the course-planning agent will need, ending on a full-page menu card in
 * the same format as the meals view. The agent isn't wired up yet: Create
 * runs the loading animation, then renders the menu scaffold plus the
 * collected payload so the data shape can be reviewed.
 */

// Preset allergens / tastes / restrictions for the avoid slide.
const RESTRICTIONS = [
    "No seafood",
    "No shellfish",
    "No nuts",
    "No dairy",
    "Gluten-free",
    "No eggs",
    "Not spicy",
    "Vegetarian",
    "Vegan",
    "No pork",
    "No alcohol",
    "Kid-friendly",
];

// The course-type slide starts with these; appetizer + mains default to 1
// (nonzero, below the divider), the rest to 0 (above it). Max 10 each.
// Beverages are a course here but render as their own distinct section on
// the finished menu, so they carry a flag and sit outside course order.
const DEFAULT_COURSE_TYPES = [
    { key: "snacks", name: "Snacks", count: 0 },
    { key: "appetizer", name: "Appetizer", count: 1 },
    { key: "mains", name: "Mains", count: 1 },
    { key: "desserts", name: "Desserts", count: 0 },
    { key: "beverages", name: "Beverages", count: 0, beverage: true },
];
const MAX_PER_COURSE = 10;

const slideVariants = {
    enter: (dir) => ({ opacity: 0, x: dir > 0 ? 48 : -48 }),
    center: { opacity: 1, x: 0 },
    exit: (dir) => ({ opacity: 0, x: dir > 0 ? -48 : 48 }),
};

// Custom course dropdown (native <select> panels can't be styled): a pill
// trigger opening a floating option list, patterned after the Explore
// sort menu. options = the nonzero courses; "" = no preference.
function CourseSelect({ value, options, onChange }) {
    const [open, setOpen] = useState(false);
    const ref = useRef(null);

    useEffect(() => {
        if (!open) return;
        const onClick = (e) => {
            if (ref.current && !ref.current.contains(e.target)) {
                setOpen(false);
            }
        };
        document.addEventListener("mousedown", onClick);
        return () => document.removeEventListener("mousedown", onClick);
    }, [open]);

    const entries = [{ key: "", name: "No preference" }, ...options];
    const label =
        entries.find((o) => o.key === value)?.name || "No preference";

    return (
        <div className="cm-select" ref={ref}>
            <button
                className={`cm-select-btn${open ? " open" : ""}`}
                aria-haspopup="listbox"
                aria-expanded={open}
                onClick={() => setOpen((v) => !v)}
            >
                <span>{label}</span>
                <ChevronDown
                    size={14}
                    strokeWidth={2.2}
                    className={`cm-select-chevron${open ? " open" : ""}`}
                />
            </button>
            {open && (
                <div className="cm-select-menu" role="listbox">
                    {entries.map((option) => (
                        <button
                            key={option.key || "none"}
                            role="option"
                            aria-selected={option.key === value}
                            className={`cm-select-option${option.key === value ? " active" : ""}`}
                            onClick={() => {
                                onChange(option.key);
                                setOpen(false);
                            }}
                        >
                            {option.name}
                            {option.key === value && (
                                <Check size={13} strokeWidth={2.5} />
                            )}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}

// A nonzero course row: draggable by its dotted grip to set menu order.
function ReorderableCourseRow({ course, children }) {
    const controls = useDragControls();
    return (
        <Reorder.Item
            value={course.key}
            dragListener={false}
            dragControls={controls}
            className="cm-course-row cm-course-row-draggable"
            whileDrag={{
                scale: 1.02,
                backgroundColor: "#fffdf9",
                boxShadow: "0 8px 20px rgba(34, 26, 19, 0.12)",
            }}
        >
            <span
                className="cm-drag-handle"
                aria-label={`Reorder ${course.name}`}
                onPointerDown={(e) => controls.start(e)}
            >
                <GripVertical size={15} strokeWidth={2} />
            </span>
            {children}
        </Reorder.Item>
    );
}

export default function CreateMeal() {
    const { profile } = useProfile();
    const { authStatus } = useAuthenticator((ctx) => [ctx.authStatus]);
    const { requireLogin } = useAuthModal();
    const { recipes } = useRecipes();

    usePageMeta({ title: "Create a Multi-Course Meal" });

    // "form" -> "planning" -> "plan" (review) -> "generating" -> "menu"
    const [phase, setPhase] = useState("form");
    const [slide, setSlide] = useState(0);
    const [direction, setDirection] = useState(1);

    // Slide 1 — how many servings.
    const [servingsCount, setServingsCount] = useState("2");
    // Slide 2 — recipe source (+ existing recipes pinned for generation).
    const [source, setSource] = useState(null); // "existing" | "generate"
    const [includedIds, setIncludedIds] = useState([]);
    const [search, setSearch] = useState("");
    // Assignment slide — {recipeId: courseKey}; "" / missing = no preference.
    const [assignments, setAssignments] = useState({});
    // Slide 3 — restrictions + specific ingredients to avoid (tag list).
    const [restrictions, setRestrictions] = useState([]);
    const [avoidItems, setAvoidItems] = useState([]);
    const [avoidInput, setAvoidInput] = useState("");
    // Slide 4 — course types with counts; array order = menu order for the
    // nonzero, non-beverage courses (the reorderable list). "Surprise Me"
    // waives the whole selection (the list stays visible but muted) and
    // offers a beverage opt-in instead.
    const [courseTypes, setCourseTypes] = useState(DEFAULT_COURSE_TYPES);
    const [surpriseMe, setSurpriseMe] = useState(false);
    const [surpriseBeverage, setSurpriseBeverage] = useState(false);
    const [addingCourse, setAddingCourse] = useState(false);
    const [newCourseName, setNewCourseName] = useState("");
    // Slide 5 — free-form context.
    const [context, setContext] = useState("");
    // Final menu card. The scaffold is materialized into state on Create so
    // the revealed menu is editable; regenerating (Create again) rebuilds it.
    const navigate = useNavigate();
    const [menuTitle, setMenuTitle] = useState("Untitled Menu");
    const [editingTitle, setEditingTitle] = useState(false);
    const [titleDraft, setTitleDraft] = useState("");
    // {courses: [{name, slots: [recipeId|null]}], beverages: [recipeId|null]}
    const [menuState, setMenuState] = useState(null);
    // "c-<ci>-<si>" / "b-0-<si>" of the dish row with its options open.
    const [openMenuSlot, setOpenMenuSlot] = useState(null);
    // The View/Change Recipe side panel on the revealed menu: {list, ci, si, rid}.
    const [revealPanel, setRevealPanel] = useState(null);
    const [saving, setSaving] = useState(false);
    const [menuSaveError, setMenuSaveError] = useState("");
    // The Menu Director's plan + message, and per-dish generation progress.
    const [plan, setPlan] = useState(null);
    const [planMessage, setPlanMessage] = useState("");
    const [planError, setPlanError] = useState("");
    const [genProgress, setGenProgress] = useState({ done: 0, total: 0, current: "" });
    // Recipes generated this session, so titles resolve before any refetch.
    const [generatedRecipes, setGeneratedRecipes] = useState({});
    // Guards the generation loop: leaving the page mid-run must stop the
    // remaining (paid) agent calls instead of finishing them silently.
    // The effect body re-arms the ref — StrictMode's dev-only
    // mount/cleanup/remount cycle would otherwise leave it false forever.
    const aliveRef = useRef(true);
    useEffect(() => {
        aliveRef.current = true;
        return () => {
            aliveRef.current = false;
        };
    }, []);

    const totalDishes = courseTypes.reduce((sum, c) => sum + c.count, 0);

    const addAvoidItem = () => {
        const item = avoidInput.trim();
        if (!item) return;
        setAvoidItems((prev) =>
            prev.some((i) => i.toLowerCase() === item.toLowerCase())
                ? prev
                : [...prev, item]
        );
        setAvoidInput("");
    };

    const pickerRecipes = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return [];
        return recipes
            .filter(
                (r) =>
                    (r.title || "").toLowerCase().includes(q) &&
                    !includedIds.includes(r.recipeId)
            )
            .slice(0, 8);
    }, [recipes, search, includedIds]);

    const titleOf = (recipeId) =>
        generatedRecipes[recipeId]?.title ||
        recipes.find((r) => r.recipeId === recipeId)?.title ||
        recipeId;

    const toggleRestriction = (label) =>
        setRestrictions((prev) =>
            prev.includes(label)
                ? prev.filter((r) => r !== label)
                : [...prev, label]
        );

    const bumpCourse = (key, delta) =>
        setCourseTypes((prev) =>
            prev.map((c) =>
                c.key === key
                    ? {
                          ...c,
                          count: Math.min(
                              MAX_PER_COURSE,
                              Math.max(0, c.count + delta)
                          ),
                      }
                    : c
            )
        );

    const addCustomCourse = () => {
        const name = newCourseName.trim();
        if (!name) return;
        setCourseTypes((prev) => [
            ...prev,
            { key: `custom-${Date.now()}`, name, count: 1, custom: true },
        ]);
        setNewCourseName("");
        setAddingCourse(false);
    };

    // Courses assigned more recipes than they have dish slots — blocks the
    // assign slide's Next until resolved.
    const overfilledCourses = courseTypes
        .filter((c) => c.count > 0)
        .map((c) => ({
            ...c,
            assigned: includedIds.filter((rid) => assignments[rid] === c.key)
                .length,
        }))
        .filter((c) => c.assigned > c.count);

    const zeroCourses = courseTypes.filter((c) => c.count === 0);
    const nonzeroCourses = courseTypes.filter((c) => c.count > 0);
    // Beverages stand apart from course order on the finished menu.
    const orderedCourses = nonzeroCourses.filter((c) => !c.beverage);
    const beverageCount = courseTypes
        .filter((c) => c.beverage)
        .reduce((sum, c) => sum + c.count, 0);

    // Reordering only rearranges the nonzero list; keys come back in the
    // new order and are mapped onto the stored course objects.
    const reorderNonzero = (keys) =>
        setCourseTypes((prev) => {
            const byKey = Object.fromEntries(prev.map((c) => [c.key, c]));
            return [
                ...prev.filter((c) => c.count === 0),
                ...keys.map((k) => byKey[k]),
            ];
        });

    // A pinned recipe's assigned course name, or null (no preference /
    // surprise mode / assignment to a since-zeroed course). Shared by the
    // agent payload and the review summary so they can't disagree.
    const assignedCourseName = (rid) => {
        if (surpriseMe) return null;
        const course = nonzeroCourses.find((c) => c.key === assignments[rid]);
        return course ? course.name : null;
    };

    // The payload the course-planning agent will receive. Beverages are a
    // distinct section on the menu, so they sit outside the ordered
    // courses in the data too. With surpriseMe the course selection is
    // waived: courses empty, beverage reduced to the opt-in flag.
    const collectedData = {
        servings: Number(servingsCount) || null,
        recipeSource: source,
        includeRecipes: includedIds.map((rid) => ({
            recipeId: rid,
            course: assignedCourseName(rid),
        })),
        avoid: restrictions,
        avoidIngredients: avoidItems,
        surpriseMe,
        courses: surpriseMe
            ? []
            : orderedCourses.map((c) => ({ name: c.name, count: c.count })),
        beverages: surpriseMe ? (surpriseBeverage ? 1 : 0) : beverageCount,
        notes: context.trim(),
    };

    // --- The two-step agent pipeline ---
    // Step 1: the Menu Director composes the plan from the collected form.
    const runPlan = async () => {
        setPhase("planning");
        setPlanError("");
        try {
            const result = await planMeal(collectedData);
            // The backend guarantees a non-empty courses array on success,
            // but a malformed plan must never reach render (a throw there
            // would white-screen away the whole filled-out form).
            if (
                !result?.plan ||
                !Array.isArray(result.plan.courses) ||
                result.plan.courses.length === 0
            ) {
                setPlanError(
                    result?.output ||
                        "The plan didn't come together — please try again."
                );
                setPhase("form");
                return;
            }
            setPlan(result.plan);
            setPlanMessage(result.output || "");
            setMenuTitle(result.plan.title || "Untitled Menu");
            setPhase("plan");
        } catch (err) {
            console.error("Error planning meal:", err);
            setPlanError(err.message || "Couldn't plan the meal — please try again.");
            setPhase("form");
        }
    };

    // Step 2 (after the user approves the plan): existing dishes are done;
    // each new dish gets its own focused recipe-chef call, then a private
    // save, so restrictions are enforced one recipe at a time.
    const realizePlan = async () => {
        const sections = [
            ...plan.courses.map((c) => ({ name: c.name, dishes: c.dishes, beverage: false })),
            ...(plan.beverages?.length
                ? [{ name: "Beverages", dishes: plan.beverages, beverage: true }]
                : []),
        ];
        const total = sections.reduce(
            (sum, s) => sum + s.dishes.filter((d) => !d.recipeId).length,
            0
        );
        if (total > 0) {
            setPhase("generating");
            setGenProgress({ done: 0, total, current: "" });
        }
        let done = 0;
        const realized = [];
        for (const section of sections) {
            const slots = [];
            for (const dish of section.dishes) {
                if (!aliveRef.current) return;
                if (dish.recipeId) {
                    slots.push(dish.recipeId);
                    continue;
                }
                setGenProgress({ done, total, current: dish.title });
                try {
                    const prompt = dishPrompt(
                        collectedData,
                        plan,
                        section.name,
                        dish
                    );
                    let res = await invokeAgent([
                        { role: "user", content: prompt },
                    ]);
                    if (!res?.recipe) {
                        // The chef occasionally converses instead of
                        // producing the recipe — one firm retry.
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
                    if (res?.recipe) {
                        const saved = await saveRecipe(res.recipe);
                        setGeneratedRecipes((prev) => ({
                            ...prev,
                            [saved.recipeId]: saved,
                        }));
                        slots.push(saved.recipeId);
                    } else {
                        slots.push(null);
                    }
                } catch (err) {
                    console.error(`Error generating "${dish.title}":`, err);
                    slots.push(null);
                }
                done += 1;
                setGenProgress({ done, total, current: dish.title });
            }
            realized.push({ name: section.name, slots, beverage: section.beverage });
        }
        if (!aliveRef.current) return;
        setMenuState({
            courses: realized
                .filter((s) => !s.beverage)
                .map(({ name, slots }) => ({ name, slots })),
            beverages: realized.find((s) => s.beverage)?.slots || [],
        });
        setPhase("menu");
    };

    // --- Revealed-menu editing (overrides the generated structure) ---

    const replaceMenuSlot = (loc, recipeId) => {
        setRevealPanel(null);
        setOpenMenuSlot(null);
        setMenuState((prev) =>
            loc.list === "c"
                ? {
                      ...prev,
                      courses: prev.courses.map((c, i) =>
                          i === loc.ci
                              ? {
                                    ...c,
                                    slots: c.slots.map((s, j) =>
                                        j === loc.si ? recipeId : s
                                    ),
                                }
                              : c
                      ),
                  }
                : {
                      ...prev,
                      beverages: prev.beverages.map((s, j) =>
                          j === loc.si ? recipeId : s
                      ),
                  }
        );
    };

    const removeMenuSlot = (loc) => {
        setRevealPanel(null);
        setOpenMenuSlot(null);
        setMenuState((prev) => {
            if (loc.list === "b") {
                return {
                    ...prev,
                    beverages: prev.beverages.filter((_, j) => j !== loc.si),
                };
            }
            // A course emptied of dishes leaves the menu entirely.
            const courses = prev.courses
                .map((c, i) =>
                    i === loc.ci
                        ? { ...c, slots: c.slots.filter((_, j) => j !== loc.si) }
                        : c
                )
                .filter((c) => c.slots.length > 0);
            return { ...prev, courses };
        });
    };

    // One editable dish row on the revealed menu: chevron dropdown with the
    // same two slot options as the meals view — View/Change Recipe (opens
    // the side panel) and Remove.
    const renderMenuSlotRow = (rid, loc) => {
        const slotId = `${loc.list}-${loc.ci ?? 0}-${loc.si}`;
        const isOpen = openMenuSlot === slotId;
        return (
            <div key={slotId} className="menu-course">
                <div className="menu-course-line">
                    <button
                        className="menu-course-row"
                        title="View this recipe"
                        onClick={() => {
                            setRevealPanel({ ...loc, rid });
                            setOpenMenuSlot(null);
                        }}
                    >
                        <span className={`cm-menu-dish${rid ? "" : " pending"}`}>
                            {rid ? titleOf(rid) : "To be composed"}
                        </span>
                        <span className="menu-course-leader" aria-hidden="true" />
                    </button>
                    <button
                        className="menu-course-toggle"
                        aria-expanded={isOpen}
                        aria-label="Dish options"
                        onClick={() => setOpenMenuSlot(isOpen ? null : slotId)}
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
                                    onClick={() => removeMenuSlot(loc)}
                                >
                                    Remove this recipe
                                </button>
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>
        );
    };

    // One dish line on the plan-review card (used by courses and beverages).
    const renderPlanDish = (dish, di) => (
        <div key={di} className="cm-plan-dish">
            <span className="cm-menu-dish">
                {dish.recipeId ? titleOf(dish.recipeId) : dish.title}
            </span>
            <span className={`cm-plan-badge${dish.recipeId ? "" : " new"}`}>
                {dish.recipeId ? "from the recipe book" : "new recipe"}
            </span>
            {!dish.recipeId && dish.brief && (
                <p className="cm-plan-brief">{dish.brief}</p>
            )}
        </div>
    );

    const handleSaveMenu = async () => {
        if (!menuState || saving) return;
        setSaving(true);
        setMenuSaveError("");
        try {
            // Unfilled slots can't be referenced, so they drop from the save.
            const courses = [
                ...menuState.courses.map((c) => ({
                    name: c.name,
                    recipeIds: c.slots.filter(Boolean),
                })),
                ...(menuState.beverages.some(Boolean)
                    ? [
                          {
                              name: "Beverages",
                              recipeIds: menuState.beverages.filter(Boolean),
                          },
                      ]
                    : []),
            ].filter((c) => c.recipeIds.length > 0);
            await saveMeal({
                title: menuTitle,
                servings: Number(servingsCount) || undefined,
                courses,
                // New menus default to the creator's profile color.
                coverBg: profile?.iconBg || ICON_BG_COLORS[0],
                // The collected form rides along so later AI edits (swap a
                // dish via chat) remember the meal's constraints.
                planContext: collectedData,
            });
            navigate("/multi-course-meal");
        } catch (err) {
            console.error("Error saving menu:", err);
            setMenuSaveError("Couldn't save the menu — please try again.");
            setSaving(false);
        }
    };

    const renderStepper = (course) => (
        <>
            <span className="cm-course-name">{course.name}</span>
            <div className="cm-stepper">
                <button
                    className="cm-step-btn"
                    aria-label={`Fewer ${course.name}`}
                    disabled={course.count === 0}
                    onClick={() => bumpCourse(course.key, -1)}
                >
                    <Minus size={14} strokeWidth={2.2} />
                </button>
                <span className="cm-step-count">{course.count}</span>
                <button
                    className="cm-step-btn"
                    aria-label={`More ${course.name}`}
                    disabled={course.count === MAX_PER_COURSE}
                    onClick={() => bumpCourse(course.key, 1)}
                >
                    <Plus size={14} strokeWidth={2.2} />
                </button>
            </div>
        </>
    );

    const slides = [
        // 0 — servings
        <div className="cm-slide-body" key="servings">
            <h2>How many servings?</h2>
            <p className="cm-hint">
                How many people is this meal for?
            </p>
            <div className="cm-count-row">
                <input
                    type="number"
                    min="1"
                    max="99"
                    className="cm-count-input"
                    value={servingsCount}
                    onChange={(e) => setServingsCount(e.target.value)}
                />
            </div>
        </div>,

        // 1 — recipe source (single-choice radio bubbles; the search for
        // recipes to include always sits under the second option)
        <div className="cm-slide-body" key="source">
            <h2>Where should the recipes come from?</h2>
            <div className="cm-radio-group" role="radiogroup">
                <button
                    role="radio"
                    aria-checked={source === "existing"}
                    className={`cm-radio-option${source === "existing" ? " selected" : ""}`}
                    onClick={() => setSource("existing")}
                >
                    <span className="cm-radio" aria-hidden="true" />
                    <span className="cm-radio-text">
                        <span className="cm-radio-title">
                            Use existing recipes only
                        </span>
                        <span className="cm-radio-sub">
                            Compose the menu from your recipe book
                        </span>
                    </span>
                </button>

                <button
                    role="radio"
                    aria-checked={source === "generate"}
                    className={`cm-radio-option${source === "generate" ? " selected" : ""}`}
                    onClick={() => setSource("generate")}
                >
                    <span className="cm-radio" aria-hidden="true" />
                    <span className="cm-radio-text">
                        <span className="cm-radio-title">
                            Generate new recipes
                        </span>
                        <span className="cm-radio-sub">
                            Let the AI create dishes for the menu
                        </span>
                    </span>
                </button>

                <div className="cm-include">
                    <div className="cm-search">
                        <Search size={14} strokeWidth={2} />
                        <input
                            type="text"
                            placeholder="Find existing recipes to include"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                        />
                    </div>
                    {pickerRecipes.length > 0 && (
                        <div className="cm-search-results">
                            {pickerRecipes.map((r) => (
                                <button
                                    key={r.recipeId}
                                    className="cm-search-result"
                                    onClick={() => {
                                        setIncludedIds((prev) => [
                                            ...prev,
                                            r.recipeId,
                                        ]);
                                        setSearch("");
                                    }}
                                >
                                    <span>{r.title}</span>
                                    {creatorName(r) && (
                                        <span className="cm-result-byline">
                                            by {creatorName(r)}
                                        </span>
                                    )}
                                </button>
                            ))}
                        </div>
                    )}
                    {includedIds.length > 0 && (
                        <div className="cm-tags">
                            {includedIds.map((rid) => (
                                <span key={rid} className="cm-tag">
                                    {titleOf(rid)}
                                    <button
                                        className="cm-tag-x"
                                        aria-label={`Remove ${titleOf(rid)}`}
                                        onClick={() =>
                                            setIncludedIds((prev) =>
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
                </div>
            </div>
        </div>,

        // 2 — restrictions
        <div className="cm-slide-body" key="avoid">
            <h2>Anything to account for or avoid?</h2>
            <div className="cm-checks">
                {RESTRICTIONS.map((label) => (
                    <label key={label} className="cm-check">
                        <input
                            type="checkbox"
                            checked={restrictions.includes(label)}
                            onChange={() => toggleRestriction(label)}
                        />
                        <span>{label}</span>
                    </label>
                ))}
            </div>
            <div className="cm-other">
                <p className="cm-hint">
                    Other — specific ingredients to keep out of the meal:
                </p>
                <div className="cm-add-input-row">
                    <input
                        type="text"
                        className="cm-text-input"
                        placeholder="cilantro, blue cheese, ..."
                        value={avoidInput}
                        onChange={(e) => setAvoidInput(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && addAvoidItem()}
                    />
                    <button
                        className="cm-add-btn"
                        disabled={!avoidInput.trim()}
                        onClick={addAvoidItem}
                    >
                        <Plus size={14} strokeWidth={2.2} />
                        Add
                    </button>
                </div>
                {avoidItems.length > 0 && (
                    <div className="cm-tags">
                        {avoidItems.map((item) => (
                            <span key={item} className="cm-tag">
                                {item}
                                <button
                                    className="cm-tag-x"
                                    aria-label={`Remove ${item}`}
                                    onClick={() =>
                                        setAvoidItems((prev) =>
                                            prev.filter((i) => i !== item)
                                        )
                                    }
                                >
                                    <X size={12} strokeWidth={2.4} />
                                </button>
                            </span>
                        ))}
                    </div>
                )}
            </div>
        </div>,

        // 3 — course types
        <div className="cm-slide-body" key="courses">
            <h2>What kinds of courses?</h2>
            <p className="cm-hint">
                Courses below the line are part of the meal — drag to set
                their order. At least two dishes in total to continue.
            </p>

            <label className="cm-fancy-check">
                <input
                    type="checkbox"
                    checked={surpriseMe}
                    onChange={() => setSurpriseMe((v) => !v)}
                />
                <span className="cm-fancy-box" aria-hidden="true">
                    {surpriseMe && <Check size={13} strokeWidth={3} />}
                </span>
                <span className="cm-fancy-text">
                    <span className="cm-fancy-title">Surprise Me</span>
                    <span className="cm-fancy-sub">
                        No set courses in mind — let the menu decide
                    </span>
                </span>
            </label>
            <AnimatePresence initial={false}>
                {surpriseMe && (
                    <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                        className="cm-fancy-follow"
                    >
                        <label className="cm-fancy-check">
                            <input
                                type="checkbox"
                                checked={surpriseBeverage}
                                onChange={() => setSurpriseBeverage((v) => !v)}
                            />
                            <span className="cm-fancy-box" aria-hidden="true">
                                {surpriseBeverage && (
                                    <Check size={13} strokeWidth={3} />
                                )}
                            </span>
                            <span className="cm-fancy-text">
                                <span className="cm-fancy-title">
                                    Include a beverage
                                </span>
                            </span>
                        </label>
                    </motion.div>
                )}
            </AnimatePresence>

            <div
                className={`cm-course-content${surpriseMe ? " cm-muted" : ""}`}
                aria-hidden={surpriseMe}
            >
            <div className="cm-course-list">
                <div className="cm-course-list-head">
                    <span className="cm-course-list-label">
                        Recipes per course
                    </span>
                </div>
                {zeroCourses.map((course) => (
                    <div key={course.key} className="cm-course-row">
                        {renderStepper(course)}
                    </div>
                ))}
                <div className="cm-course-divider" aria-hidden="true" />
                <Reorder.Group
                    axis="y"
                    values={nonzeroCourses.map((c) => c.key)}
                    onReorder={reorderNonzero}
                    className="cm-reorder-group"
                >
                    {nonzeroCourses.map((course) => (
                        <ReorderableCourseRow key={course.key} course={course}>
                            {renderStepper(course)}
                        </ReorderableCourseRow>
                    ))}
                </Reorder.Group>
            </div>
            {addingCourse ? (
                <div className="cm-add-course-row">
                    <input
                        type="text"
                        className="cm-text-input"
                        placeholder="Name the course (e.g. Palate Cleanser)"
                        value={newCourseName}
                        autoFocus
                        onChange={(e) => setNewCourseName(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && addCustomCourse()}
                    />
                    <button className="btn btn-primary" onClick={addCustomCourse}>
                        Add
                    </button>
                    <button
                        className="cm-add-cancel"
                        onClick={() => {
                            setAddingCourse(false);
                            setNewCourseName("");
                        }}
                    >
                        Cancel
                    </button>
                </div>
            ) : (
                <button
                    className="cm-add-course"
                    onClick={() => setAddingCourse(true)}
                >
                    <Plus size={14} strokeWidth={2.2} />
                    Add course
                </button>
            )}
            </div>
            {!surpriseMe && totalDishes < includedIds.length && (
                <p className="cm-course-warning">
                    You've chosen {includedIds.length} recipes to include —
                    make room for at least that many dishes.
                </p>
            )}
        </div>,

        // 4 (conditional) — assign pinned recipes to courses
        ...(includedIds.length > 0 && !surpriseMe
            ? [
                  <div className="cm-slide-body" key="assign">
                      <h2>Where does each recipe belong?</h2>
                      <p className="cm-hint">
                          Place your chosen recipes in a course, or leave it
                          to the menu.
                      </p>
                      <div className="cm-assign-list">
                          {includedIds.map((rid) => (
                              <div key={rid} className="cm-assign-row">
                                  <span className="cm-assign-title">
                                      {titleOf(rid)}
                                  </span>
                                  <CourseSelect
                                      value={assignments[rid] || ""}
                                      options={nonzeroCourses}
                                      onChange={(key) =>
                                          setAssignments((prev) => ({
                                              ...prev,
                                              [rid]: key,
                                          }))
                                      }
                                  />
                              </div>
                          ))}
                      </div>
                      {overfilledCourses.length > 0 && (
                          <p className="cm-course-warning">
                              {overfilledCourses
                                  .map(
                                      (c) =>
                                          `You've picked too many recipes for ${c.name} — it has room for ${c.count} ${c.count === 1 ? "dish" : "dishes"} but ${c.assigned} are assigned`
                                  )
                                  .join(". ")}
                              .
                          </p>
                      )}
                  </div>,
              ]
            : []),

        // 5 — context
        <div className="cm-slide-body" key="context">
            <h2>Set the scene</h2>
            <p className="cm-hint">
                Likes, dislikes, a theme — anything you'd tell a private chef.
            </p>
            <textarea
                className="cm-textarea"
                rows={6}
                placeholder="An Italian dinner for my parents' anniversary — they love mushrooms, nothing too heavy..."
                value={context}
                onChange={(e) => setContext(e.target.value)}
            />
        </div>,

        // 5 — review
        <div className="cm-slide-body" key="review">
            <h2>Review your meal</h2>
            <dl className="cm-review">
                <div className="cm-review-row">
                    <dt>Servings</dt>
                    <dd>{servingsCount}</dd>
                </div>
                <div className="cm-review-row">
                    <dt>Courses</dt>
                    <dd>
                        {surpriseMe
                            ? "Surprise — the menu decides"
                            : orderedCourses
                                  .map((c) => `${c.name} (${c.count})`)
                                  .join(", ") || "None"}
                    </dd>
                </div>
                <div className="cm-review-row">
                    <dt>Beverages</dt>
                    <dd>
                        {surpriseMe
                            ? surpriseBeverage
                                ? "Included — the menu decides"
                                : "None"
                            : beverageCount > 0
                              ? `${beverageCount} — served as their own section`
                              : "None"}
                    </dd>
                </div>
                <div className="cm-review-row">
                    <dt>Recipes</dt>
                    <dd>
                        {source === "existing"
                            ? "Existing recipes only"
                            : "Generate new recipes"}
                        {includedIds.length > 0 &&
                            ` — including ${includedIds
                                .map((rid) => {
                                    const course = assignedCourseName(rid);
                                    return course
                                        ? `${titleOf(rid)} (${course})`
                                        : titleOf(rid);
                                })
                                .join(", ")}`}
                    </dd>
                </div>
                <div className="cm-review-row">
                    <dt>Avoiding</dt>
                    <dd>
                        {[...restrictions, ...avoidItems].join(", ") ||
                            "Nothing flagged"}
                    </dd>
                </div>
                <div className="cm-review-row">
                    <dt>Notes</dt>
                    <dd>{context.trim() || "None"}</dd>
                </div>
            </dl>
            {planError && <p className="cm-course-warning">{planError}</p>}
            <button
                className="btn btn-primary cm-create-btn"
                onClick={() => {
                    setOpenMenuSlot(null);
                    setRevealPanel(null);
                    setMenuSaveError("");
                    runPlan();
                }}
            >
                Create
            </button>
        </div>,
    ];

    // The deck is dynamic (the assign slide appears only when recipes are
    // pinned), so navigation works off the clamped index and the current
    // slide's key rather than fixed positions.
    const slideIndex = Math.min(slide, slides.length - 1);
    const currentKey = slides[slideIndex]?.key;
    const canAdvance = (() => {
        if (currentKey === "servings")
            return Number(servingsCount) >= 1 && Number(servingsCount) <= 99;
        if (currentKey === "source") return source !== null;
        if (currentKey === "courses")
            return (
                surpriseMe ||
                (totalDishes >= 2 && totalDishes >= includedIds.length)
            );
        if (currentKey === "assign") return overfilledCourses.length === 0;
        return true;
    })();
    const go = (dir) => {
        setDirection(dir);
        setSlide(Math.min(slides.length - 1, Math.max(0, slideIndex + dir)));
    };

    // The builder drives the (paid) agent endpoints, which require a
    // verified login — guests get the standard gate.
    if (authStatus !== "authenticated") {
        return (
            <SplashTransition>
                <div className="page cm-page">
                    <TopNav />
                    <div className="gate">
                        <div className="gate-icon">
                            <Lock size={36} strokeWidth={1.6} />
                        </div>
                        <h2>Plan a multi-course meal</h2>
                        <p>
                            Log in to have the AI compose a full menu — courses
                            paired, recipes written, all saved to your book.
                        </p>
                        <button className="btn btn-primary" onClick={requireLogin}>
                            Log in
                        </button>
                    </div>
                </div>
            </SplashTransition>
        );
    }

    return (
        <SplashTransition>
            <div className="page cm-page">
                <TopNav />

                {phase === "form" && (
                    <>
                        <header className="page-head">
                            <h1>Create a Multi-Course Meal</h1>
                            <p className="page-sub">
                                A few questions, then the menu writes itself
                            </p>
                        </header>

                        <div className="cm-wizard">
                            <div className="cm-slide-frame">
                                <AnimatePresence
                                    mode="wait"
                                    custom={direction}
                                    initial={false}
                                >
                                    <motion.div
                                        key={currentKey}
                                        className="cm-slide"
                                        custom={direction}
                                        variants={slideVariants}
                                        initial="enter"
                                        animate="center"
                                        exit="exit"
                                        transition={{
                                            duration: 0.3,
                                            ease: [0.22, 1, 0.36, 1],
                                        }}
                                    >
                                        {slides[slideIndex]}
                                    </motion.div>
                                </AnimatePresence>
                            </div>

                            <div className="cm-nav">
                                <button
                                    className="cm-nav-btn"
                                    disabled={slideIndex === 0}
                                    onClick={() => go(-1)}
                                >
                                    <ArrowLeft size={15} strokeWidth={2} />
                                    Back
                                </button>
                                <div className="cm-dots" aria-hidden="true">
                                    {slides.map((s, i) => (
                                        <span
                                            key={s.key}
                                            className={`cm-dot${i === slideIndex ? " active" : ""}${i < slideIndex ? " done" : ""}`}
                                        />
                                    ))}
                                </div>
                                {slideIndex < slides.length - 1 ? (
                                    <button
                                        className="cm-nav-btn cm-nav-next"
                                        disabled={!canAdvance}
                                        onClick={() => go(1)}
                                    >
                                        Next
                                        <ArrowRight size={15} strokeWidth={2} />
                                    </button>
                                ) : (
                                    <span className="cm-nav-spacer" aria-hidden="true" />
                                )}
                            </div>
                        </div>
                    </>
                )}

                {(phase === "planning" || phase === "generating") && (
                    <div className="cm-loading">
                        <img
                            src="/logo.png"
                            alt=""
                            className="cm-loading-logo"
                        />
                        <ThinkingVerb />
                        <p className="cm-loading-sub">
                            {phase === "planning"
                                ? "Planning your menu"
                                : genProgress.current
                                  ? `Composing ${genProgress.current} — ${Math.min(genProgress.done + 1, genProgress.total)} of ${genProgress.total}`
                                  : "Composing your recipes"}
                        </p>
                    </div>
                )}

                {phase === "plan" && plan && (
                    <div className="cm-result">
                        <div className="cm-plan-message">
                            <ReactMarkdown>{planMessage}</ReactMarkdown>
                        </div>

                        <div className="cm-menu-card">
                            <header className="menu-head">
                                <h2 className="menu-title">{plan.title}</h2>
                                {Number(servingsCount) > 0 && (
                                    <p className="menu-servings">
                                        Serves {servingsCount}
                                    </p>
                                )}
                                <span className="menu-rule" aria-hidden="true" />
                            </header>
                            {plan.courses.map((course, ci) => (
                                <section
                                    key={`${course.name}-${ci}`}
                                    className="menu-course-group"
                                >
                                    <h3 className="menu-course-heading">
                                        {course.name}
                                    </h3>
                                    {course.dishes.map(renderPlanDish)}
                                </section>
                            ))}
                            {plan.beverages?.length > 0 && (
                                <section className="menu-course-group cm-menu-beverages">
                                    <h3 className="menu-course-heading">
                                        Beverages
                                    </h3>
                                    {plan.beverages.map(renderPlanDish)}
                                </section>
                            )}
                        </div>

                        <div className="cm-result-actions">
                            <button
                                className="cm-nav-btn"
                                onClick={() => setPhase("form")}
                            >
                                <ArrowLeft size={15} strokeWidth={2} />
                                Adjust my answers
                            </button>
                            <button
                                className="btn btn-primary"
                                onClick={realizePlan}
                            >
                                Make this menu
                            </button>
                        </div>
                    </div>
                )}

                {phase === "menu" && menuState && (
                    <div className={`cm-result${revealPanel ? " cm-result--panel" : ""}`}>
                        <div className="cm-result-spread">
                        <div className="cm-menu-card">
                            <header className="menu-head">
                                {editingTitle ? (
                                    <input
                                        className="cm-title-input"
                                        value={titleDraft}
                                        autoFocus
                                        onChange={(e) =>
                                            setTitleDraft(e.target.value)
                                        }
                                        onBlur={() => {
                                            setMenuTitle(
                                                titleDraft.trim() || menuTitle
                                            );
                                            setEditingTitle(false);
                                        }}
                                        onKeyDown={(e) =>
                                            e.key === "Enter" &&
                                            e.currentTarget.blur()
                                        }
                                    />
                                ) : (
                                    <h2 className="menu-title">
                                        {menuTitle}
                                        <button
                                            className="cm-title-edit"
                                            aria-label="Edit title"
                                            onClick={() => {
                                                setTitleDraft(menuTitle);
                                                setEditingTitle(true);
                                            }}
                                        >
                                            <Pencil
                                                size={14}
                                                strokeWidth={2}
                                            />
                                        </button>
                                    </h2>
                                )}
                                {Number(servingsCount) > 0 && (
                                    <p className="menu-servings">
                                        Serves {servingsCount}
                                    </p>
                                )}
                                <span className="menu-rule" aria-hidden="true" />
                            </header>

                            {menuState.courses.length === 0 && (
                                <p className="cm-menu-surprise">
                                    Courses at the chef's discretion — to be
                                    composed
                                </p>
                            )}

                            {menuState.courses.map((course, ci) => (
                                <section
                                    key={`${course.name}-${ci}`}
                                    className="menu-course-group"
                                >
                                    <h3 className="menu-course-heading">
                                        {course.name}
                                    </h3>
                                    {course.slots.map((rid, si) =>
                                        renderMenuSlotRow(rid, {
                                            list: "c",
                                            ci,
                                            si,
                                        })
                                    )}
                                </section>
                            ))}

                            {menuState.beverages.length > 0 && (
                                <section className="menu-course-group cm-menu-beverages">
                                    <h3 className="menu-course-heading">
                                        Beverages
                                    </h3>
                                    {menuState.beverages.map((rid, si) =>
                                        renderMenuSlotRow(rid, {
                                            list: "b",
                                            si,
                                        })
                                    )}
                                </section>
                            )}
                        </div>

                        <AnimatePresence initial={false} mode="popLayout">
                            {revealPanel && (
                                <motion.aside
                                    key="reveal-view"
                                    className="menu-page menu-chat-page menu-view-page"
                                    initial={{ x: 60, opacity: 0 }}
                                    animate={{ x: 0, opacity: 1 }}
                                    exit={{ x: 60, opacity: 0 }}
                                    transition={{
                                        duration: 0.3,
                                        ease: [0.22, 1, 0.36, 1],
                                    }}
                                >
                                    <RecipeViewPanel
                                        key={`${revealPanel.list}-${revealPanel.ci ?? 0}-${revealPanel.si}-${revealPanel.rid}`}
                                        dishTitle={
                                            revealPanel.rid
                                                ? titleOf(revealPanel.rid)
                                                : "To be composed"
                                        }
                                        recipe={
                                            revealPanel.rid
                                                ? generatedRecipes[
                                                      revealPanel.rid
                                                  ] ||
                                                  recipes.find(
                                                      (r) =>
                                                          r.recipeId ===
                                                          revealPanel.rid
                                                  ) ||
                                                  null
                                                : null
                                        }
                                        recipes={recipes}
                                        onClose={() => setRevealPanel(null)}
                                        onSwapPick={(rid) =>
                                            replaceMenuSlot(revealPanel, rid)
                                        }
                                    />
                                </motion.aside>
                            )}
                        </AnimatePresence>
                        </div>

                        <div className="cm-result-actions">
                            <button
                                className="cm-nav-btn"
                                onClick={() => setPhase("form")}
                            >
                                <ArrowLeft size={15} strokeWidth={2} />
                                Edit responses
                            </button>
                            <button
                                className="btn btn-primary"
                                disabled={saving}
                                onClick={handleSaveMenu}
                            >
                                {saving ? "Saving..." : "Save to My Meals"}
                            </button>
                        </div>
                        {menuSaveError && (
                            <p className="cm-course-warning">
                                {menuSaveError}
                            </p>
                        )}

                    </div>
                )}
            </div>
        </SplashTransition>
    );
}
