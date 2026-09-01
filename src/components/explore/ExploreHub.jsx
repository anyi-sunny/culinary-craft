import React, { useEffect, useMemo, useState } from "react";
import { useAuthenticator } from "@aws-amplify/ui-react";
import SplashTransition from "../SplashTransition";
import TopNav from "../nav/TopNav";
import RecipeCarousel from "./RecipeCarousel";
import RecipeModal from "./modal/RecipeModal";
import MealCover from "../meals/MealCover";
import MealMenu from "../meals/MealMenu";
import { useRecipes } from "../../lib/useRecipes";
import { fetchMeals } from "../../lib/mealsApiClient";
import { useAuthModal } from "../auth/authModalContext";
import { isOwner, isHearted, heartedByList, isPublished } from "../../lib/recipeUtils";
import { usePageMeta } from "../../lib/usePageMeta";
import { usePublishPrompt } from "../publish/usePublishPrompt";
import "./Explore.css";

/**
 * Explore Recipes hub: carousel rows that preview each collection.
 * Featured surfaces the most-saved recipes; Meals shows published
 * multi-course meals as menu covers; Saved and My Recipes preview
 * their full pages for logged-in users.
 */
function ExploreHub() {
    usePageMeta({
        title: "Explore Recipes",
        description:
            "Browse featured recipes and multi-course meals created by the Culinary Craft community.",
    });
    const { user } = useAuthenticator((ctx) => [ctx.user]);
    const userId = user?.userId || null;
    const { requireLogin } = useAuthModal();
    const { recipes, loading, refresh, toggleHeart, togglePublish, removeRecipe } =
        useRecipes();
    // Publishing prompts for optional context; hiding passes straight through.
    const { requestTogglePublish, publishPrompt } = usePublishPrompt(togglePublish);

    // Card clicks open the recipe modal (like the Explore grid) instead of
    // jumping straight to the full page. Kept as an id so the modal always
    // renders the live copy of the recipe (hearts update in place).
    const [selectedId, setSelectedId] = useState(null);
    const selected = selectedId
        ? recipes.find((r) => r.recipeId === selectedId)
        : null;

    // Multi-course meals for the Meals row: published ones (plus the
    // viewer's own, filtered below to published-only for the public row).
    const [meals, setMeals] = useState([]);
    const [mealsLoading, setMealsLoading] = useState(true);
    const [openMealId, setOpenMealId] = useState(null);
    const openMeal = meals.find((m) => m.mealId === openMealId);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const loaded = await fetchMeals();
                if (!cancelled) setMeals(loaded);
            } catch (err) {
                console.error("Error loading meals:", err);
            } finally {
                if (!cancelled) setMealsLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, []);

    const publishedMeals = useMemo(
        () => meals.filter((m) => m.published !== false),
        [meals]
    );

    // Featured and All Recipes are public rows: they show published recipes
    // only, even though the fetch includes the viewer's own private ones.
    const publicRecipes = useMemo(() => recipes.filter(isPublished), [recipes]);

    const featured = useMemo(
        () =>
            [...publicRecipes].sort(
                (a, b) => heartedByList(b).length - heartedByList(a).length
            ),
        [publicRecipes]
    );
    const saved = useMemo(
        () => recipes.filter((r) => isHearted(r, userId)),
        [recipes, userId]
    );
    const mine = useMemo(
        () => recipes.filter((r) => isOwner(r, userId)),
        [recipes, userId]
    );

    const handleHeart = (recipe) => {
        if (!userId) {
            requireLogin();
            return;
        }
        toggleHeart(recipe, userId);
    };

    return (
        <SplashTransition>
            <div className="page explore-hub-page">
                <TopNav />
                <div className="page-head">
                    <h1>Explore Recipes</h1>
                    <p className="page-sub">
                        A taste of everything — dive into any collection for the full spread.
                    </p>
                </div>

                <RecipeCarousel
                    title="Featured"
                    recipes={featured}
                    loading={loading}
                    viewMorePath="/explore/all"
                    userId={userId}
                    onCardClick={(r) => setSelectedId(r.recipeId)}
                    onToggleHeart={handleHeart}
                />
                <RecipeCarousel
                    title="Meals"
                    recipes={publishedMeals}
                    loading={mealsLoading}
                    userId={userId}
                    renderCard={(meal) => (
                        <MealCover
                            meal={meal}
                            onClick={() => setOpenMealId(meal.mealId)}
                        />
                    )}
                />
                {userId && (
                    <>
                        <RecipeCarousel
                            title="Saved"
                            recipes={saved}
                            viewMorePath="/favorites"
                            userId={userId}
                            onCardClick={(r) => setSelectedId(r.recipeId)}
                            onToggleHeart={handleHeart}
                        />
                        <RecipeCarousel
                            title="My Recipes"
                            recipes={mine}
                            viewMorePath="/my-recipes"
                            userId={userId}
                            onCardClick={(r) => setSelectedId(r.recipeId)}
                            onToggleHeart={handleHeart}
                            onTogglePublish={requestTogglePublish}
                        />
                    </>
                )}

                {selected && (
                    <RecipeModal
                        recipe={selected}
                        userId={userId}
                        onRequireLogin={requireLogin}
                        onToggleHeart={handleHeart}
                        onTogglePublish={requestTogglePublish}
                        onDelete={(r, uid) => removeRecipe(r, uid)}
                        onClose={() => setSelectedId(null)}
                        onRefresh={() => {
                            refresh();
                            setSelectedId(null);
                        }}
                    />
                )}

                {openMeal && (
                    <MealMenu
                        key={openMeal.mealId}
                        meal={openMeal}
                        recipes={recipes}
                        readOnly={openMeal.ownerId !== userId}
                        onClose={() => setOpenMealId(null)}
                        onRecipeCreated={refresh}
                        onUpdated={(saved) =>
                            setMeals((prev) =>
                                prev.map((m) =>
                                    m.mealId === saved.mealId ? saved : m
                                )
                            )
                        }
                        onDeleted={(id) => {
                            setMeals((prev) =>
                                prev.filter((m) => m.mealId !== id)
                            );
                            setOpenMealId(null);
                        }}
                    />
                )}

                {publishPrompt}
            </div>
        </SplashTransition>
    );
}

export default ExploreHub;
