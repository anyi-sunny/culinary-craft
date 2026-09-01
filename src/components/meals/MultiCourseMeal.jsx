import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuthenticator } from "@aws-amplify/ui-react";
import { BookOpen, Plus } from "lucide-react";
import SplashTransition from "../SplashTransition";
import TopNav from "../nav/TopNav";
import { useAuthModal } from "../auth/authModalContext";
import { usePageMeta } from "../../lib/usePageMeta";
import { fetchMeals } from "../../lib/mealsApiClient";
import { useRecipes } from "../../lib/useRecipes";
import MealMenu from "./MealMenu";
import MealCover from "./MealCover";
import "./MultiCourseMeal.css";

/**
 * Multi-Course Meals — the user's own menus as menu-cover rectangles;
 * opening one shows the menu (MealMenu) where edits auto-save with undo.
 * Courses are recipe references resolved against the same list the recipe
 * pages read. Login-gated: this is a personal collection (published meals
 * are browsed from Explore).
 */
export default function MultiCourseMeal() {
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

    usePageMeta({ title: "Multi-Course Meals" });

    useEffect(() => {
        if (!userId) return;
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
    }, [userId]);

    // MealMenu hands back the server echo after every auto-save.
    const handleUpdated = useCallback((saved) => {
        setMeals((prev) =>
            prev.map((m) => (m.mealId === saved.mealId ? saved : m))
        );
    }, []);

    // GET /meals returns everyone's published meals too (for Explore);
    // this page is the user's own collection, so filter to what they own —
    // otherwise a stranger's published meal would show up here looking
    // editable.
    const myMeals = useMemo(
        () => meals.filter((m) => m.ownerId === userId),
        [meals, userId]
    );

    const openMeal = myMeals.find((m) => m.mealId === openMealId);

    return (
        <SplashTransition>
            <div className="page mcm-page">
                <TopNav />

                {authStatus !== "authenticated" ? (
                    <div className="gate">
                        <div className="gate-icon">
                            <BookOpen size={36} strokeWidth={1.6} />
                        </div>
                        <h2>Your multi-course meals</h2>
                        <p>
                            Log in to compose full menus from your recipe book
                            and keep them here.
                        </p>
                        <button className="btn btn-primary" onClick={requireLogin}>
                            Log in
                        </button>
                    </div>
                ) : (
                    <>
                        <header className="page-head">
                            <h1>Multi-Course Meals</h1>
                            <p className="page-sub">
                                Compose a full menu — course by course, recipe by recipe
                            </p>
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
                                    : myMeals.map((meal) => (
                                          <MealCover
                                              key={meal.mealId}
                                              meal={meal}
                                              onClick={() => setOpenMealId(meal.mealId)}
                                          />
                                      ))}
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
                            </div>

                            {openMeal && (
                                <MealMenu
                                    key={openMeal.mealId}
                                    meal={openMeal}
                                    recipes={recipes}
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
