import React, {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import { Check, ChevronLeft, ChevronRight, X } from "lucide-react";
import CookMode from "./CookMode";
import { formatCookTime, stepTimesTotal } from "../../lib/recipeUtils";
import { formatClock } from "../../lib/cookModeUtils";
import { lockPageScroll, unlockPageScroll } from "../../lib/lenis";
import "./MealCookMode.css";

/**
 * Cook a whole menu: one Cook Mode per recipe, wrapped in a recipe tab
 * strip. Tabs are ordered longest-cook-first and always show the time
 * REMAINING (per-step estimates minus completed slides). Every recipe's
 * Cook Mode stays mounted so its timers keep ticking off-tab:
 * - an off-tab running timer shows as a ticking chip on its tab;
 * - while any running timer exceeds five minutes, the idle recipe with
 *   the most time left pulses its tab — that's the one to work on;
 * - when the strip outgrows the screen, side arrows slide it.
 */
export default function MealCookMode({ meal, dishes, onExit }) {
    // Longest total cook time first.
    const ordered = useMemo(
        () =>
            [...dishes].sort(
                (a, b) => (stepTimesTotal(b) || 0) - (stepTimesTotal(a) || 0)
            ),
        [dishes]
    );

    const [active, setActive] = useState(0);
    const [statuses, setStatuses] = useState({});
    const [finished, setFinished] = useState({});
    // Ref mirror so handleFinish can decide "what's left" without putting
    // side effects inside a state updater (StrictMode double-invokes those).
    const finishedRef = useRef({});

    // The host owns the screen (the per-recipe instances are embedded).
    useEffect(() => {
        lockPageScroll();
        window.scrollTo(0, 0);
        const prevHtml = document.documentElement.style.overflowY;
        document.documentElement.style.overflowY = "hidden";
        return () => {
            unlockPageScroll();
            document.documentElement.style.overflowY = prevHtml;
        };
    }, []);

    // Stable per-recipe status callbacks so CookMode's effect doesn't churn.
    const statusHandlers = useMemo(() => {
        const handlers = {};
        for (const r of ordered) {
            handlers[r.recipeId] = (status) =>
                setStatuses((prev) => ({ ...prev, [r.recipeId]: status }));
        }
        return handlers;
    }, [ordered]);

    const statusFor = (rid) => statuses[rid] || {};
    const remainingFor = (r) =>
        finished[r.recipeId]
            ? 0
            : (statusFor(r.recipeId).remainingMinutes ??
              stepTimesTotal(r) ??
              0);

    // While a long timer runs somewhere, nudge the idle recipe with the
    // most time left — that's the best use of the wait.
    const anyLongTimer = ordered.some(
        (r) => statusFor(r.recipeId).timerOver5m
    );
    const nudgeRid = anyLongTimer
        ? ordered
              .filter(
                  (r) =>
                      !finished[r.recipeId] &&
                      statusFor(r.recipeId).runningSeconds == null &&
                      remainingFor(r) > 0
              )
              .sort((a, b) => remainingFor(b) - remainingFor(a))[0]?.recipeId ??
          null
        : null;

    const handleFinish = useCallback(
        (rid) => {
            finishedRef.current = { ...finishedRef.current, [rid]: true };
            setFinished(finishedRef.current);
            const stillCooking = ordered.filter(
                (r) => !finishedRef.current[r.recipeId]
            );
            if (stillCooking.length === 0) {
                onExit();
            } else {
                setActive(
                    ordered.findIndex(
                        (r) => r.recipeId === stillCooking[0].recipeId
                    )
                );
            }
        },
        [ordered, onExit]
    );

    // Tab strip overflow: side arrows slide the carousel when the strip
    // is wider than the screen.
    const stripRef = useRef(null);
    const [overflowing, setOverflowing] = useState(false);
    useEffect(() => {
        const strip = stripRef.current;
        if (!strip) return undefined;
        const check = () =>
            setOverflowing(strip.scrollWidth > strip.clientWidth + 4);
        check();
        const observer = new ResizeObserver(check);
        observer.observe(strip);
        return () => observer.disconnect();
    }, [ordered.length]);
    const slideStrip = (dir) =>
        stripRef.current?.scrollBy({ left: dir * 260, behavior: "smooth" });

    return (
        <div className="meal-cook" data-lenis-prevent>
            <div className="cook-topbar">
                <span className="cook-progress">{meal?.title || "Cook this Meal"}</span>
                <button className="cook-exit" onClick={onExit}>
                    <X size={15} strokeWidth={2.2} />
                    Exit Cook Mode
                </button>
            </div>

            <div className="meal-cook-tabsrow">
                {overflowing && (
                    <button
                        className="meal-cook-slide"
                        aria-label="Scroll recipes left"
                        onClick={() => slideStrip(-1)}
                    >
                        <ChevronLeft size={18} strokeWidth={2.4} />
                    </button>
                )}
                <div className="meal-cook-tabs" ref={stripRef} role="tablist">
                    {ordered.map((r, i) => {
                        const st = statusFor(r.recipeId);
                        const done = Boolean(finished[r.recipeId]);
                        const remaining = remainingFor(r);
                        return (
                            <button
                                key={r.recipeId}
                                role="tab"
                                aria-selected={i === active}
                                className={[
                                    "meal-cook-tab",
                                    i === active ? "active" : "",
                                    r.recipeId === nudgeRid ? "nudge" : "",
                                    st.ringing ? "ringing" : "",
                                    done ? "done" : "",
                                ]
                                    .filter(Boolean)
                                    .join(" ")}
                                onClick={() => setActive(i)}
                            >
                                <span className="meal-cook-tab-title">
                                    {r.title}
                                </span>
                                <span className="meal-cook-tab-time">
                                    {done ? (
                                        <>
                                            <Check size={12} strokeWidth={2.6} />
                                            Done
                                        </>
                                    ) : (
                                        `${formatCookTime(remaining) || "0 min"} left`
                                    )}
                                </span>
                                {i !== active &&
                                    !done &&
                                    st.runningSeconds != null && (
                                        <span className="meal-cook-tab-timer">
                                            {formatClock(st.runningSeconds)}
                                        </span>
                                    )}
                            </button>
                        );
                    })}
                </div>
                {overflowing && (
                    <button
                        className="meal-cook-slide"
                        aria-label="Scroll recipes right"
                        onClick={() => slideStrip(1)}
                    >
                        <ChevronRight size={18} strokeWidth={2.4} />
                    </button>
                )}
            </div>

            <div className="meal-cook-body">
                {ordered.map((r, i) => (
                    <div
                        key={r.recipeId}
                        className={`meal-cook-pane${i === active ? " active" : ""}`}
                    >
                        <CookMode
                            recipe={r}
                            embedded
                            active={i === active}
                            onExit={onExit}
                            onFinish={() => handleFinish(r.recipeId)}
                            onStatus={statusHandlers[r.recipeId]}
                        />
                    </div>
                ))}
            </div>
        </div>
    );
}
