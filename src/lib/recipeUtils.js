// Pure helpers shared across the recipe UI.

/** Display title, tolerating legacy records that used `recipe_name`. */
export function recipeTitle(recipe) {
    return recipe?.title || recipe?.recipe_name || "Untitled Recipe";
}

/**
 * Who to credit on a recipe. The backend resolves `creatorUsername` from the
 * author's profile on every read, so a rename shows up everywhere at once;
 * authors with no profile (anonymous saves) fall back to a generic label.
 * Returns null when there is nothing to credit at all.
 */
export function creatorName(recipe) {
    if (recipe?.creatorUsername) return recipe.creatorUsername;
    return recipe?.ownerId ? "Anonymous chef" : null;
}

/**
 * Normalize `heartedBy` to a plain array of userIds. DynamoDB string sets come
 * back from lib-dynamodb as a JS Set, but older/edited items may be arrays.
 */
export function heartedByList(recipe) {
    const h = recipe?.heartedBy;
    if (!h) return [];
    if (Array.isArray(h)) return h;
    if (h instanceof Set) return [...h];
    if (typeof h.values === "function") return [...h.values()]; // SetLike
    return [];
}

/** Has this user hearted this recipe? */
export function isHearted(recipe, userId) {
    if (!userId) return false;
    return heartedByList(recipe).includes(userId);
}

/**
 * Can this user manually edit/delete the recipe?
 * Legacy recipes (no ownerId) stay editable by anyone; owned recipes are
 * restricted to their owner.
 */
export function canEdit(recipe, userId) {
    if (!recipe?.ownerId) return true;
    return recipe.ownerId === userId;
}

/** Does this user own the recipe (false for legacy/owner-less recipes)? */
export function isOwner(recipe, userId) {
    return Boolean(recipe?.ownerId) && recipe.ownerId === userId;
}

/**
 * Is this recipe visible on Explore? New recipes start private until their
 * owner publishes them; recipes predating the flag are public.
 * The backend applies the same rule when it decides what to return.
 */
export function isPublished(recipe) {
    return recipe?.published !== false;
}

/**
 * The recipe's public path. New records carry a server-generated `slug`
 * (the dish name — what search engines and humans want in the URL); records
 * from before slugs fall back to the raw recipeId, which the route and the
 * backend page renderer both still resolve.
 */
export function recipePath(recipe) {
    return `/recipe/${recipe?.slug || recipe?.recipeId}`;
}

/**
 * "45 min" / "1 hr" / "1 hr 30 min" from a cookMinutes number, or null
 * when the record has no estimate (older records until backfilled).
 */
export function formatCookTime(minutes) {
    const mins = Number(minutes);
    if (!Number.isFinite(mins) || mins <= 0) return null;
    const h = Math.floor(mins / 60);
    const m = Math.round(mins % 60);
    if (h === 0) return `${m} min`;
    if (m === 0) return `${h} hr`;
    return `${h} hr ${m} min`;
}

/**
 * Total estimated minutes for a recipe: the sum of its server-derived
 * per-step times (stepTimes: [{name, gather, steps: [minutes...]}]),
 * falling back to a legacy stored cookMinutes. Null when unknown.
 */
export function stepTimesTotal(recipe) {
    const phases = recipe?.stepTimes;
    if (Array.isArray(phases) && phases.length) {
        let total = 0;
        for (const phase of phases) {
            total += Number(phase?.gather) || 0;
            for (const s of phase?.steps || []) total += Number(s) || 0;
        }
        if (total > 0) return total;
    }
    const legacy = Number(recipe?.cookMinutes);
    return Number.isFinite(legacy) && legacy > 0 ? legacy : null;
}
