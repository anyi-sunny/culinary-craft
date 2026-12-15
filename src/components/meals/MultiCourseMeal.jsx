import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuthenticator } from "@aws-amplify/ui-react";
import { BookOpen, Bookmark, Plus } from "lucide-react";
import SplashTransition from "../SplashTransition";
import TopNav from "../nav/TopNav";
import { useAuthModal } from "../auth/authModalContext";
import { usePageMeta } from "../../lib/usePageMeta";
import { fetchMeals } from "../../lib/mealsApiClient";
import { useRecipes } from "../../lib/useRecipes";
import { isHearted } from "../../lib/recipeUtils";
import MealMenu from "./MealMenu";
import MealCover from "./MealCover";
import "./MultiCourseMeal.css";

// The three meal collections, mirroring the recipe pages: All (published,
// browsable by anyone), Saved (bookmarked), My Meals (owned + editable).
const MODES = {
    all: {
        title: "All Meals",
        sub: "Every published menu from the community",
        gated: false,
        empty: "No menus published yet — be the first to share one.",
    },
    saved: {
        title: "Saved Meals",
        sub: "Every menu you've saved, in one place",
        gated: true,
        gateIcon: Bookmark,
        gateTitle: "Your saved meals",
        gateText: "Log in to save menus you love and revisit them here.",
        empty: "Nothing saved yet. Open any menu and tap Save to keep it here.",
    },
    mine: {
        title: "My Meals",
        sub: "Compose a full menu — course by course, recipe by recipe",
        gated: true,
        gateIcon: BookOpen,
        gateTitle: "Your multi-course meals",
        gateText:
            "Log in to compose full menus from your recipe book and keep them here.",
        empty: "",
    },
};

/**
 * Multi-course meal browser: menu covers for one of the three collections
 * (All / Saved / My Meals). Opening a cover shows the menu (MealMenu) —
 * editable for meals the viewer owns, read-only otherwise.
 */
export default function MultiCourseMeal({ mode = "mine" }) {
    const cfg = MODES[mode] || MODES.mine;
    const navigate = useNavigate();
    const { authStatus, user } = useAuthenticator((ctx) => [
        ctx.authStatus,
        ctx.user,
    ]);
    const userId = user?.userId || null;
    const { requireLogin } = useAuthModal();

    const [meals, setMeals] = useState([]);
    const [mealsLoading, setMealsLoading] = useState(true);
    const [openMealId, setOpenMealId] = useState(null);
    const { recipes, refresh: refreshRecipes } = useRecipes();

    usePageMeta({ title: cfg.title, description: cfg.sub });

    useEffect(() => {
        if (cfg.gated && !userId) return;
        let cancelled = false;
        (async () => {
            try {
                const loaded = await fetchMeals();
                if (!cancelled) {
                    loaded.sort((a, b) =>
                        (b.createdAt || "").localeCompare(a.createdAt || "")
                    );
                    setMeals(loaded);
                }
            } catch (err) {
                console.error("Error loading meals:", err);
            } finally {
                if (!cancelled) setMealsLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [cfg.gated, userId]);

    // Any change echoed back from MealMenu (auto-saves, hearts, publish).
    const handleUpdated = useCallback((saved) => {
        setMeals((prev) =>
            prev.map((m) => (m.mealId === saved.mealId ? saved : m))
        );
    }, []);

    // GET /meals returns published meals plus the caller's own; each
    // collection filters its slice.
    const shown = useMemo(() => {
        if (mode === "all") return meals.filter((m) => m.published !== false);
        if (mode === "saved") return meals.filter((m) => isHearted(m, userId));
        return meals.filter((m) => m.ownerId === userId);
    }, [meals, mode, userId]);

    const openMeal = shown.find((m) => m.mealId === openMealId);

    const gate = cfg.gated && authStatus !== "authenticated";
    const GateIcon = cfg.gateIcon || BookOpen;

    return (
        <SplashTransition>
            <div className="page mcm-page">
                <TopNav />

                {gate ? (
                    <div className="gate">
                        <div className="gate-icon">
                            <GateIcon size={36} strokeWidth={1.6} />
                        </div>
                        <h2>{cfg.gateTitle}</h2>
                        <p>{cfg.gateText}</p>
                        <button className="btn btn-primary" onClick={requireLogin}>
                            Log in
                        </button>
                    </div>
                ) : (
                    <>
                        <header className="page-head">
                            <h1>{cfg.title}</h1>
                            <p className="page-sub">{cfg.sub}</p>
                        </header>

                        <div className="mcm-content">
                            <div className="mcm-covers">
                                {mealsLoading
                                    ? Array.from({ length: 2 }).map((_, i) => (
                                          <div
                                              className="mcm-cover mcm-cover-skeleton"
                                              key={`skeleton-${i}`}
                                          />
                                      ))
                                    : shown.map((meal) => (
                                          <MealCover
                                              key={meal.mealId}
                                              meal={meal}
                                              onClick={() => setOpenMealId(meal.mealId)}
                                          />
                                      ))}
                                {mode === "mine" && (
                                    <button
                                        className="mcm-cover mcm-cover-new"
                                        onClick={() => navigate("/create-meal")}
                                    >
                                        <Plus size={22} strokeWidth={1.8} />
                                        <span className="mcm-cover-title">New Meal</span>
                                        <span className="mcm-cover-hint">
                                            Plan a menu with the meal builder
                                        </span>
                                    </button>
                                )}
                            </div>
                            {!mealsLoading && shown.length === 0 && cfg.empty && (
                                <p className="mcm-note">{cfg.empty}</p>
                            )}

                            {openMeal && (
                                <MealMenu
                                    key={openMeal.mealId}
                                    meal={openMeal}
                                    recipes={recipes}
                                    readOnly={openMeal.ownerId !== userId}
                                    onClose={() => setOpenMealId(null)}
                                    onUpdated={handleUpdated}
                                    onRecipeCreated={refreshRecipes}
                                    onDeleted={(id) => {
                                        setMeals((prev) =>
                                            prev.filter((m) => m.mealId !== id)
                                        );
                                        setOpenMealId(null);
                                    }}
                                />
                            )}
                        </div>
                    </>
                )}
            </div>
        </SplashTransition>
    );
}
