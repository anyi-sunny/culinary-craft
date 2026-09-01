import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAuthenticator } from "@aws-amplify/ui-react";
import { ArrowLeft, ArrowRight, ChevronDown, Clock, Search } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { creatorName, formatCookTime, recipePath, stepTimesTotal } from "../../lib/recipeUtils";
import { recipeParts } from "../../lib/recipeParts";
import RecipeParts from "../recipes/RecipeParts";
import FadeImage from "../FadeImage";
import ConsultInventoryModal from "../explore/modal/ConsultInventoryModal";
import CookMode from "../cook/CookMode";

/**
 * The View/Change Recipe panel content: the dish's recipe plus its
 * actions — swap (inline search), build-with-AI (when the host offers a
 * chat), and consult inventory (same ConsultInventoryModal + logic as the
 * recipe detail page). Rendered inside a third-page aside by MealMenu and
 * by the creation wizard's reveal card.
 */
export default function RecipeViewPanel({
    dishTitle,
    recipe, // resolved recipe object, or null when the slot is empty/broken
    recipes, // the catalog to swap from
    onClose,
    onSwapPick, // (recipeId) => void
    onOpenChat, // optional; the AI button renders only when provided
}) {
    const navigate = useNavigate();
    const { user } = useAuthenticator((ctx) => [ctx.user]);
    const userId = user?.userId || null;

    const [swapOpen, setSwapOpen] = useState(false);
    const [search, setSearch] = useState("");
    const [showConsult, setShowConsult] = useState(false);
    const [showCook, setShowCook] = useState(false);
    // The "Change Recipe" dropdown (swap / build with AI).
    const [changeOpen, setChangeOpen] = useState(false);
    const changeRef = useRef(null);

    useEffect(() => {
        if (!changeOpen) return;
        const onClick = (e) => {
            if (changeRef.current && !changeRef.current.contains(e.target)) {
                setChangeOpen(false);
            }
        };
        document.addEventListener("mousedown", onClick);
        return () => document.removeEventListener("mousedown", onClick);
    }, [changeOpen]);

    const results = useMemo(() => {
        const q = search.trim().toLowerCase();
        const list = q
            ? recipes.filter((r) => (r.title || "").toLowerCase().includes(q))
            : recipes;
        return list.slice(0, 40);
    }, [recipes, search]);

    // The recipe object only changes on an actual swap — don't re-parse
    // the flat text on every keystroke of the search box.
    const parts = useMemo(
        () => (recipe ? recipeParts(recipe) : null),
        [recipe]
    );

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
                <h3 className="menu-view-title">{dishTitle}</h3>
            </div>

            <div className="menu-view-actions">
                <div className="menu-view-dropdown" ref={changeRef}>
                    <button
                        className={`menu-view-btn${changeOpen ? " open" : ""}`}
                        aria-haspopup="menu"
                        aria-expanded={changeOpen}
                        onClick={() => setChangeOpen((v) => !v)}
                    >
                        Change Recipe
                        <ChevronDown
                            size={13}
                            strokeWidth={2.2}
                            className={`menu-view-chevron${changeOpen ? " open" : ""}`}
                        />
                    </button>
                    {changeOpen && (
                        <div className="menu-view-menu" role="menu">
                            <button
                                role="menuitem"
                                className="menu-view-option"
                                onClick={() => {
                                    setChangeOpen(false);
                                    setSwapOpen((v) => !v);
                                    setSearch("");
                                }}
                            >
                                Swap for another recipe
                            </button>
                            {onOpenChat && (
                                <button
                                    role="menuitem"
                                    className="menu-view-option"
                                    onClick={() => {
                                        setChangeOpen(false);
                                        onOpenChat();
                                    }}
                                >
                                    Build a different recipe with AI
                                </button>
                            )}
                        </div>
                    )}
                </div>
                {recipe && (
                    <button
                        className="menu-view-btn consult"
                        disabled={!userId}
                        title={
                            userId
                                ? "Check this recipe against your inventory"
                                : "Log in to consult your inventory"
                        }
                        onClick={() => setShowConsult(true)}
                    >
                        Consult Inventory
                    </button>
                )}
                {recipe && (
                    <button
                        className="menu-view-btn cook"
                        title="Cook this recipe step by step"
                        onClick={() => setShowCook(true)}
                    >
                        Cook
                    </button>
                )}
            </div>

            {recipe && (
                <button
                    className="menu-view-goto"
                    onClick={() => navigate(recipePath(recipe))}
                >
                    Go to recipe page
                    <ArrowRight size={15} strokeWidth={2} />
                </button>
            )}

            {swapOpen ? (
                <div className="menu-view-swap">
                    <div className="menu-picker-search">
                        <Search size={14} strokeWidth={2} />
                        <input
                            type="text"
                            placeholder="Search recipes"
                            value={search}
                            autoFocus
                            onChange={(e) => setSearch(e.target.value)}
                        />
                    </div>
                    <div className="menu-view-swap-list" data-lenis-prevent>
                        {results.length === 0 ? (
                            <p className="menu-picker-empty">
                                No recipes match that search.
                            </p>
                        ) : (
                            results.map((r) => (
                                <button
                                    key={r.recipeId}
                                    className="menu-picker-item"
                                    onClick={() => onSwapPick(r.recipeId)}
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
                            ))
                        )}
                    </div>
                </div>
            ) : (
                <div className="menu-view-body" data-lenis-prevent>
                    {recipe ? (
                        <>
                            {recipe.recipeImage && (
                                <div className="menu-view-image">
                                    <FadeImage
                                        src={recipe.recipeImage}
                                        alt={recipe.title}
                                    />
                                </div>
                            )}
                            {recipe.servings && (
                                <p className="menu-view-serves">
                                    Serves {recipe.servings}
                                </p>
                            )}
                            {formatCookTime(stepTimesTotal(recipe)) && (
                                <p className="recipe-cook-time">
                                    <Clock size={14} strokeWidth={2} /> About{" "}
                                    {formatCookTime(stepTimesTotal(recipe))}
                                </p>
                            )}
                            <h4>Ingredients</h4>
                            <RecipeParts
                                groups={parts.ingredients}
                                emptyText="No ingredients listed"
                            />
                            <h4>Instructions</h4>
                            <RecipeParts
                                groups={parts.steps}
                                ordered
                                emptyText="No instructions listed"
                            />
                        </>
                    ) : (
                        <p className="menu-picker-empty">
                            Nothing here yet — swap in a recipe to fill this
                            spot.
                        </p>
                    )}
                </div>
            )}

            {/* Fullscreen surfaces render through a portal: this panel is a
                transformed (framer-motion) ancestor, which would otherwise
                become the containing block for their position: fixed and
                trap them inside the panel's box and padding. */}
            {showConsult &&
                recipe &&
                createPortal(
                    <ConsultInventoryModal
                        recipe={recipe}
                        userId={userId}
                        onClose={() => setShowConsult(false)}
                    />,
                    document.body
                )}
            {showCook &&
                recipe &&
                createPortal(
                    // cook-elevated lifts Cook Mode above the meal modal's
                    // overlay (z 1999) — its default z-index (90, tuned for
                    // the recipe detail page) would leave it hidden behind.
                    <div className="cook-elevated">
                        <CookMode
                            recipe={recipe}
                            onExit={() => setShowCook(false)}
                            onFinish={() => setShowCook(false)}
                        />
                    </div>,
                    document.body
                )}
        </>
    );
}
