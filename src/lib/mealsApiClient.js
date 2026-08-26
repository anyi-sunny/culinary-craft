import { getCurrentUser } from "aws-amplify/auth";

const API_ENDPOINT = import.meta.env.VITE_API_ENDPOINT;

async function getAuthToken() {
    try {
        const user = await getCurrentUser();
        return user?.userId || null;
    } catch {
        return null;
    }
}

async function apiCall(method, path, body = null) {
    const token = await getAuthToken();
    const options = {
        method,
        headers: { "Content-Type": "application/json" },
    };
    if (token) options.headers["Authorization"] = `Bearer ${token}`;
    if (body) options.body = JSON.stringify(body);

    const response = await fetch(`${API_ENDPOINT}${path}`, options);
    if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.error || `API error: ${response.status}`);
    }
    return response.json();
}

/**
 * Multi-course meals: {mealId, title, servings, recipeIds, ownerId,
 * creatorUsername, published, createdAt, updatedAt}. Courses are recipe
 * references only — resolve them against the recipe list (useRecipes),
 * the same data the recipe detail page reads.
 */
export async function fetchMeals() {
    const result = await apiCall("GET", "/meals");
    return result.meals || [];
}

/** Create (no mealId) or update (with mealId) a meal. Returns the saved record. */
export async function saveMeal(meal) {
    const result = await apiCall("POST", "/meals", meal);
    return result.meal;
}

export async function deleteMeal(mealId) {
    await apiCall("DELETE", `/meals/${mealId}`);
}
