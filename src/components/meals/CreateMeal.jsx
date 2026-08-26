import React, { useEffect, useMemo, useState } from "react";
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
import { useProfile } from "../profile/profileContext";
import { usePageMeta } from "../../lib/usePageMeta";
import { useRecipes } from "../../lib/useRecipes";
import { creatorName } from "../../lib/recipeUtils";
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

const SLIDE_COUNT = 6;

const slideVariants = {
    enter: (dir) => ({ opacity: 0, x: dir > 0 ? 48 : -48 }),
    center: { opacity: 1, x: 0 },
    exit: (dir) => ({ opacity: 0, x: dir > 0 ? -48 : 48 }),
};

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
    const { profile, profileLoading } = useProfile();
    const isAdmin = Boolean(profile?.isAdmin);
    const { recipes } = useRecipes();

    usePageMeta({ title: "Create a Multi-Course Meal" });

    // "form" -> "loading" -> "menu"
    const [phase, setPhase] = useState("form");
    const [slide, setSlide] = useState(0);
    const [direction, setDirection] = useState(1);

    // Slide 1 — how many servings.
    const [servingsCount, setServingsCount] = useState("2");
    // Slide 2 — recipe source (+ existing recipes pinned for generation).
    const [source, setSource] = useState(null); // "existing" | "generate"
    const [includedIds, setIncludedIds] = useState([]);
    const [search, setSearch] = useState("");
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
    // Final menu card.
    const [menuTitle, setMenuTitle] = useState("Untitled Menu");
    const [editingTitle, setEditingTitle] = useState(false);
    const [titleDraft, setTitleDraft] = useState("");

    // Simulated agent run — replaced by the real call later.
    useEffect(() => {
        if (phase !== "loading") return;
        const timer = setTimeout(() => setPhase("menu"), 3600);
        return () => clearTimeout(timer);
    }, [phase]);

    const totalDishes = courseTypes.reduce((sum, c) => sum + c.count, 0);

    const canAdvance = (() => {
        if (slide === 0)
            return Number(servingsCount) >= 1 && Number(servingsCount) <= 99;
        if (slide === 1) return source !== null;
        if (slide === 3) return surpriseMe || totalDishes >= 2;
        return true;
    })();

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

    const go = (dir) => {
        setDirection(dir);
        setSlide((s) => Math.min(SLIDE_COUNT - 1, Math.max(0, s + dir)));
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
        recipes.find((r) => r.recipeId === recipeId)?.title || recipeId;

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

    // The payload the course-planning agent will receive. Beverages are a
    // distinct section on the menu, so they sit outside the ordered
    // courses in the data too. With surpriseMe the course selection is
    // waived: courses empty, beverage reduced to the opt-in flag.
    const collectedData = {
        servings: Number(servingsCount) || null,
        recipeSource: source,
        includeRecipeIds: includedIds,
        avoid: restrictions,
        avoidIngredients: avoidItems,
        surpriseMe,
        courses: surpriseMe
            ? []
            : orderedCourses.map((c) => ({ name: c.name, count: c.count })),
        beverages: surpriseMe ? (surpriseBeverage ? 1 : 0) : beverageCount,
        notes: context.trim(),
    };

    // Menu scaffold: pinned existing recipes fill dish slots in order; the
    // rest wait for the agent. Cheap enough to derive on every render.
    const slotPool = [...includedIds];
    const menuCourses = orderedCourses.map((c) => ({
        name: c.name,
        slots: Array.from({ length: c.count }, () => slotPool.shift() || null),
    }));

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
        </div>,

        // 4 — context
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
                                .map(titleOf)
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
            <button
                className="btn btn-primary cm-create-btn"
                onClick={() => setPhase("loading")}
            >
                Create
            </button>
        </div>,
    ];

    if (profileLoading) {
        return (
            <SplashTransition>
                <div className="page cm-page">
                    <TopNav />
                </div>
            </SplashTransition>
        );
    }

    if (!isAdmin) {
        return (
            <SplashTransition>
                <div className="page cm-page">
                    <TopNav />
                    <header className="page-head">
                        <h1>Multi-Course Meal</h1>
                    </header>
                    <div className="cm-locked">
                        <span className="cm-locked-icon">
                            <Lock size={24} strokeWidth={1.8} />
                        </span>
                        <h2>Coming soon</h2>
                        <p>
                            Multi-course meals are still in the kitchen. Check
                            back soon.
                        </p>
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
                            <div className="cm-dots" aria-hidden="true">
                                {Array.from({ length: SLIDE_COUNT }).map(
                                    (_, i) => (
                                        <span
                                            key={i}
                                            className={`cm-dot${i === slide ? " active" : ""}${i < slide ? " done" : ""}`}
                                        />
                                    )
                                )}
                            </div>

                            <div className="cm-slide-frame">
                                <AnimatePresence
                                    mode="wait"
                                    custom={direction}
                                    initial={false}
                                >
                                    <motion.div
                                        key={slide}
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
                                        {slides[slide]}
                                    </motion.div>
                                </AnimatePresence>
                            </div>

                            <div className="cm-nav">
                                <button
                                    className="cm-nav-btn"
                                    disabled={slide === 0}
                                    onClick={() => go(-1)}
                                >
                                    <ArrowLeft size={15} strokeWidth={2} />
                                    Back
                                </button>
                                {slide < SLIDE_COUNT - 1 && (
                                    <button
                                        className="cm-nav-btn cm-nav-next"
                                        disabled={!canAdvance}
                                        onClick={() => go(1)}
                                    >
                                        Next
                                        <ArrowRight size={15} strokeWidth={2} />
                                    </button>
                                )}
                            </div>
                        </div>
                    </>
                )}

                {phase === "loading" && (
                    <div className="cm-loading">
                        <img
                            src="/logo.png"
                            alt=""
                            className="cm-loading-logo"
                        />
                        <ThinkingVerb />
                        <p className="cm-loading-sub">
                            Composing your menu
                        </p>
                    </div>
                )}

                {phase === "menu" && (
                    <div className="cm-result">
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

                            {surpriseMe && (
                                <p className="cm-menu-surprise">
                                    Courses at the chef's discretion — to be
                                    composed
                                </p>
                            )}

                            {!surpriseMe && menuCourses.map((course, ci) => (
                                <section
                                    key={`${course.name}-${ci}`}
                                    className="menu-course-group"
                                >
                                    <h3 className="menu-course-heading">
                                        {course.name}
                                    </h3>
                                    {course.slots.map((rid, si) => (
                                        <div
                                            key={si}
                                            className="cm-menu-row"
                                        >
                                            <span
                                                className={`cm-menu-dish${rid ? "" : " pending"}`}
                                            >
                                                {rid
                                                    ? titleOf(rid)
                                                    : "To be composed"}
                                            </span>
                                            <span
                                                className="menu-course-leader"
                                                aria-hidden="true"
                                            />
                                        </div>
                                    ))}
                                </section>
                            ))}

                            {(surpriseMe
                                ? surpriseBeverage
                                    ? 1
                                    : 0
                                : beverageCount) > 0 && (
                                <section className="menu-course-group cm-menu-beverages">
                                    <h3 className="menu-course-heading">
                                        Beverages
                                    </h3>
                                    {Array.from({
                                        length: surpriseMe ? 1 : beverageCount,
                                    }).map(
                                        (_, i) => (
                                            <div
                                                key={i}
                                                className="cm-menu-row"
                                            >
                                                <span className="cm-menu-dish pending">
                                                    To be composed
                                                </span>
                                                <span
                                                    className="menu-course-leader"
                                                    aria-hidden="true"
                                                />
                                            </div>
                                        )
                                    )}
                                </section>
                            )}
                        </div>

                        <details className="cm-data">
                            <summary>Collected data (for the agent)</summary>
                            <pre>{JSON.stringify(collectedData, null, 2)}</pre>
                        </details>
                    </div>
                )}
            </div>
        </SplashTransition>
    );
}
