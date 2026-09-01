import React from "react";
import "./MultiCourseMeal.css";

/**
 * A meal's menu cover: the small card-stock rectangle showing the meal
 * title on its chosen color. Fills the recipe-card role wherever meals
 * are browsed (the Multi-Course Meals page, the Explore carousel).
 */
export default function MealCover({ meal, onClick }) {
    return (
        <button
            className={`mcm-cover mcm-cover-meal${meal.coverBg ? " colored" : ""}`}
            style={meal.coverBg ? { background: meal.coverBg } : undefined}
            onClick={onClick}
        >
            <span className="mcm-cover-frame" aria-hidden="true" />
            <span className="mcm-cover-title">{meal.title}</span>
        </button>
    );
}
