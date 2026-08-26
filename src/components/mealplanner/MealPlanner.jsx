import React from "react";
import { CalendarDays, Lock } from "lucide-react";
import SplashTransition from "../SplashTransition";
import TopNav from "../nav/TopNav";
import { useProfile } from "../profile/profileContext";
import { usePageMeta } from "../../lib/usePageMeta";
import "./MealPlanner.css";

/**
 * Meal Planner — plan several meals ahead from the recipe book. (Composing
 * one meal out of multiple courses moved to its own page under the Create
 * dropdown: /multi-course-meal.)
 *
 * Being built out in production little by little. The nav link is
 * admin-locked, but the route is reachable by URL, so the page gates
 * itself the same way: `profile.isAdmin` is the server-derived flag
 * (UI hint only — any future backend calls re-check admin server-side).
 */
export default function MealPlanner() {
    const { profile, profileLoading } = useProfile();
    const isAdmin = Boolean(profile?.isAdmin);

    usePageMeta({ title: "Meal Planner" });

    return (
        <SplashTransition>
            <div className="page mealplanner-page">
                <TopNav />

                <header className="page-head">
                    <h1>Meal Planner</h1>
                    <p className="page-sub">
                        Plan several meals ahead from your recipe book
                    </p>
                </header>

                <div className="mealplanner-body">
                    {profileLoading ? null : isAdmin ? (
                        <div className="mealplanner-card">
                            <span className="mealplanner-card-icon">
                                <CalendarDays size={26} strokeWidth={1.8} />
                            </span>
                            <h2>Under construction</h2>
                            <p>
                                Multi-meal planning is on the workbench. Soon
                                you'll line up a few dinners or a whole week of
                                cooking here.
                            </p>
                            <p className="mealplanner-admin-note">
                                Live in production, visible only to you while
                                this takes shape.
                            </p>
                        </div>
                    ) : (
                        <div className="mealplanner-card">
                            <span className="mealplanner-card-icon">
                                <Lock size={24} strokeWidth={1.8} />
                            </span>
                            <h2>Coming soon</h2>
                            <p>
                                The meal planner is still in the kitchen. Check
                                back soon.
                            </p>
                        </div>
                    )}
                </div>
            </div>
        </SplashTransition>
    );
}
