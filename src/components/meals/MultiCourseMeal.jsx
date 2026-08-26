import React, { useCallback, useEffect, useState } from "react";
import { Lock, Plus } from "lucide-react";
import SplashTransition from "../SplashTransition";
import TopNav from "../nav/TopNav";
import { useProfile } from "../profile/profileContext";
import { usePageMeta } from "../../lib/usePageMeta";
import { fetchMeals } from "../../lib/mealsApiClient";
import { useRecipes } from "../../lib/useRecipes";
import MealMenu from "./MealMenu";
import "./MultiCourseMeal.css";

/**
 * Multi-Course Meal — compose one meal out of several courses, each course
 * a recipe. Reached from the Create dropdown (admin-locked mid-rollout, so
 * the page gates itself on `profile.isAdmin` too — UI hint only, the
 * backend re-checks ownership on every write).
 *
 * Meals are {title, servings, recipeIds, creator} — courses are recipe
 * references resolved against the same list the recipe pages read.
 * Saved meals render as small menu-cover rectangles showing the title;
 * opening one shows the menu (MealMenu) where edits auto-save with undo.
 */
export default function MultiCourseMeal() {
    const { profile, profileLoading } = useProfile();
    const isAdmin = Boolean(profile?.isAdmin);

    const [meals, setMeals] = useState([]);
    const [mealsLoading, setMealsLoading] = useState(true);
    const [openMealId, setOpenMealId] = useState(null);
    const { recipes } = useRecipes();

    usePageMeta({ title: "Multi-Course Meal" });

    useEffect(() => {
        if (!isAdmin) return;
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
    }, [isAdmin]);

    // MealMenu hands back the server echo after every auto-save.
    const handleUpdated = useCallback((saved) => {
        setMeals((prev) =>
            prev.map((m) => (m.mealId === saved.mealId ? saved : m))
        );
    }, []);

    const openMeal = meals.find((m) => m.mealId === openMealId);

    return (
        <SplashTransition>
            <div className="page mcm-page">
                <TopNav />

                <header className="page-head">
                    <h1>Multi-Course Meal</h1>
                    <p className="page-sub">
                        Compose a full menu — course by course, recipe by recipe
                    </p>
                </header>

                {profileLoading ? null : isAdmin ? (
                    <div className="mcm-content">
                        <div className="mcm-covers">
                            {mealsLoading
                                ? Array.from({ length: 2 }).map((_, i) => (
                                      <div
                                          className="mcm-cover mcm-cover-skeleton"
                                          key={`skeleton-${i}`}
                                      />
                                  ))
                                : meals.map((meal) => (
                                      <button
                                          key={meal.mealId}
                                          className={`mcm-cover mcm-cover-meal${meal.coverBg ? " colored" : ""}`}
                                          style={
                                              meal.coverBg
                                                  ? { background: meal.coverBg }
                                                  : undefined
                                          }
                                          onClick={() => setOpenMealId(meal.mealId)}
                                      >
                                          <span
                                              className="mcm-cover-frame"
                                              aria-hidden="true"
                                          />
                                          <span className="mcm-cover-title">
                                              {meal.title}
                                          </span>
                                      </button>
                                  ))}
                            <button
                                className="mcm-cover mcm-cover-new"
                                aria-disabled="true"
                            >
                                <Plus size={22} strokeWidth={1.8} />
                                <span className="mcm-cover-title">New Meal</span>
                                <span className="mcm-cover-hint">
                                    Creation flow coming soon
                                </span>
                            </button>
                        </div>
                        <p className="mcm-note">
                            Live in production, visible only to you while this
                            takes shape.
                        </p>

                        {openMeal && (
                            <MealMenu
                                key={openMeal.mealId}
                                meal={openMeal}
                                recipes={recipes}
                                onClose={() => setOpenMealId(null)}
                                onUpdated={handleUpdated}
                            />
                        )}
                    </div>
                ) : (
                    <div className="mcm-content">
                        <div className="mcm-locked-card">
                            <span className="mcm-locked-icon">
                                <Lock size={24} strokeWidth={1.8} />
                            </span>
                            <h2>Coming soon</h2>
                            <p>
                                Multi-course meals are still in the kitchen.
                                Check back soon.
                            </p>
                        </div>
                    </div>
                )}
            </div>
        </SplashTransition>
    );
}
