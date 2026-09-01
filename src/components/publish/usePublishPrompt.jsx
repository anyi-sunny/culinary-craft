import React, { useCallback, useState } from "react";
import { recipeTitle } from "../../lib/recipeUtils";
import PublishContextModal from "./PublishContextModal";

/**
 * Wraps useRecipes().togglePublish with the optional-context prompt:
 * publishing opens the modal (prefilled with any existing context, so
 * republishing is also how the context gets updated); hiding passes
 * straight through and keeps the stored context.
 *
 *   const { requestTogglePublish, publishPrompt } = usePublishPrompt(togglePublish);
 *   ...pass requestTogglePublish wherever onTogglePublish went, and
 *   render {publishPrompt} once in the page.
 */
export function usePublishPrompt(togglePublish) {
    const [pending, setPending] = useState(null);
    const [busy, setBusy] = useState(false);

    const requestTogglePublish = useCallback(
        (recipe, published) => {
            if (!published) {
                // Hiding a recipe also hides every published menu it's on
                // (the backend cascades) — warn before that happens.
                const menuCount = recipe.mealIds?.length || 0;
                if (menuCount > 0) {
                    const noun = menuCount === 1 ? "menu" : "menus";
                    const ok = window.confirm(
                        `This recipe appears on ${menuCount} multi-course ${noun}. ` +
                            `Hiding it will also hide ${menuCount === 1 ? "that menu" : "those menus"} ` +
                            `from Explore (other menus stay published). Hide anyway?`
                    );
                    if (!ok) return;
                }
                return togglePublish(recipe, false);
            }
            setPending(recipe);
        },
        [togglePublish]
    );

    const publishPrompt = pending ? (
        <PublishContextModal
            title={recipeTitle(pending)}
            kind="recipe"
            initialContext={pending.context || ""}
            busy={busy}
            onClose={() => !busy && setPending(null)}
            onConfirm={async (context) => {
                setBusy(true);
                const ok = await togglePublish(pending, true, context);
                setBusy(false);
                if (ok) setPending(null);
            }}
        />
    ) : null;

    return { requestTogglePublish, publishPrompt };
}
