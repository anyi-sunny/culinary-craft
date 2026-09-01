import React, { useState, useEffect, useMemo, useRef, useCallback, useSyncExternalStore } from "react";
import { ChevronLeft, ChevronRight, X, Play, Pause, BellOff, Plus, Minus, Check, RotateCcw } from "lucide-react";
import { buildTracks, formatClock } from "../../lib/cookModeUtils";
import { lockPageScroll, unlockPageScroll } from "../../lib/lenis";
import "./CookMode.css";

/**
 * Full-screen step-by-step cooking slideshow, styled like an open book:
 * slide text sits flat on the background, and on wide screens a multi-part
 * recipe shows two phases side by side separated by a single spine line.
 *
 * Multi-part recipes get one track per phase ("Cupcake Batter", "Vanilla
 * Icing"), named by a persistent About/Blog-style tab strip (narrow screens
 * use it to switch pages; wide screens to focus, and — with 3+ phases — to
 * swap a hidden phase in). Clicking a page focuses it; the unfocused page
 * dims a hint. Each page carries its own top nav row: back/forward arrows
 * flanking the "Step x of y" label and progress dots.
 *
 * Forward: click the right half of the (focused) page, ArrowRight, or Enter.
 * Back: click the left half, ArrowLeft, or the on-page back arrow.
 * Timed steps get a timer (start/pause/reset, ±1 min, click the clock to
 * type a new time) that rings until dismissed, counting up how long it has
 * been ringing. Timers keep running on tracks you're not looking at; a
 * ringing hidden track pulses its tab.
 */

function useMediaQuery(query) {
    const subscribe = useCallback(
        (onChange) => {
            const mq = window.matchMedia(query);
            mq.addEventListener("change", onChange);
            return () => mq.removeEventListener("change", onChange);
        },
        [query]
    );
    return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}

/**
 * Turn what the user typed into the clock into seconds, or null if it
 * doesn't parse. A bare number means minutes; "m:ss" and "h:mm:ss" work
 * like the clock displays them.
 */
function parseClockInput(raw) {
    const parts = raw.trim().split(":");
    if (parts.length > 3 || parts.some((p) => !/^\d+$/.test(p))) return null;
    const nums = parts.map(Number);
    const secs =
        parts.length === 1
            ? nums[0] * 60
            : parts.length === 2
              ? nums[0] * 60 + nums[1]
              : nums[0] * 3600 + nums[1] * 60 + nums[2];
    return Math.min(secs, 99 * 3600);
}

/**
 * The timer clock — click it to type a new time (which pauses the timer),
 * Enter or clicking away commits, Escape cancels.
 */
function TimerClock({ timer, onEditStart, onCommit }) {
    const [editing, setEditing] = useState(false);
    const [value, setValue] = useState("");

    if (timer.ringing) {
        return <div className="cook-timer-clock ringing">+{formatClock(timer.over)}</div>;
    }

    if (editing) {
        const commit = () => {
            const secs = parseClockInput(value);
            if (secs != null) onCommit(secs);
            setEditing(false);
        };
        return (
            <input
                className="cook-timer-clock cook-timer-clock-input"
                value={value}
                autoFocus
                inputMode="numeric"
                onFocus={(e) => e.target.select()}
                onChange={(e) => setValue(e.target.value)}
                onBlur={commit}
                onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Enter") e.currentTarget.blur();
                    if (e.key === "Escape") {
                        setValue("");
                        e.currentTarget.blur();
                    }
                }}
                aria-label="Edit timer — minutes, or minutes:seconds"
            />
        );
    }

    return (
        <button
            className="cook-timer-clock cook-timer-clock-btn"
            onClick={() => {
                onEditStart();
                setValue(formatClock(timer.remaining));
                setEditing(true);
            }}
            title="Click to edit"
            aria-label={`Timer at ${formatClock(timer.remaining)} — click to edit`}
        >
            {formatClock(timer.remaining)}
        </button>
    );
}

/** The last-slide action: "Complete Phase" while other phases remain,
    "Finish Cooking" when this is the only incomplete one, or an inert
    done chip once the phase has been completed. */
function FinishAction({ finish }) {
    if (!finish) return null;
    if (finish.done) {
        return (
            <span className="cook-finish-btn cook-finish-done">
                <Check size={18} strokeWidth={2.4} /> Phase complete
            </span>
        );
    }
    return (
        <button className="cook-finish-btn" onClick={finish.onClick}>
            <Check size={18} strokeWidth={2.4} /> {finish.label}
        </button>
    );
}

/** The slide content itself — one step (or the ingredients overview). */
function SlideCard({ slide, timer, finish, onSetTimer, onAddMinutes, onSubtractMinutes }) {
    if (slide.type === "ingredients") {
        return (
            <div className="cook-card">
                <h1>Gather your ingredients</h1>
                <ul className="cook-ingredients">
                    {slide.items.map((item, i) => (
                        <li key={i}>{item}</li>
                    ))}
                </ul>
                <FinishAction finish={finish} />
            </div>
        );
    }
    return (
        <div className="cook-card">
            <p className="cook-step-label">Step {slide.stepNumber}</p>
            <h1 className="cook-step-text">{slide.text}</h1>

            {slide.ingredientRefs?.length > 0 && (
                <div className="cook-step-ings">
                    <p className="cook-step-ings-label">In this step</p>
                    <ul>
                        {slide.ingredientRefs.map((line, i) => (
                            <li key={i}>{line}</li>
                        ))}
                    </ul>
                </div>
            )}

            {slide.timerSeconds && timer && (
                <div className="cook-timer">
                    <div className="cook-timer-row">
                        <button
                            className="cook-timer-adjust"
                            onClick={() => onSubtractMinutes(1)}
                            disabled={timer.ringing || timer.remaining === 0}
                            aria-label="Subtract one minute"
                        >
                            <Minus size={13} strokeWidth={2.4} />
                            1 min
                        </button>
                        <TimerClock
                            timer={timer}
                            onEditStart={() => onSetTimer({ running: false })}
                            onCommit={(secs) => onSetTimer({ remaining: secs, ringing: false, over: 0 })}
                        />
                        <button
                            className="cook-timer-adjust"
                            onClick={() => onAddMinutes(1)}
                            aria-label="Add one minute"
                        >
                            <Plus size={13} strokeWidth={2.4} />
                            1 min
                        </button>
                    </div>
                    <div className="cook-timer-actions">
                        {timer.ringing ? (
                            <button
                                className="cook-timer-btn cook-timer-btn--dismiss"
                                onClick={() => onSetTimer({ ringing: false, over: 0 })}
                            >
                                <BellOff size={15} strokeWidth={2.2} /> Dismiss
                            </button>
                        ) : (
                            <button
                                className="cook-timer-btn cook-timer-btn--primary"
                                onClick={() => onSetTimer({ running: !timer.running })}
                                disabled={timer.remaining === 0}
                            >
                                {timer.running ? (
                                    <>
                                        <Pause size={15} strokeWidth={2.2} /> Pause
                                    </>
                                ) : (
                                    <>
                                        <Play size={15} strokeWidth={2.2} /> Start
                                    </>
                                )}
                            </button>
                        )}
                        <button
                            className="cook-timer-btn"
                            onClick={() =>
                                onSetTimer({
                                    remaining: slide.timerSeconds,
                                    running: false,
                                    ringing: false,
                                    over: 0,
                                })
                            }
                            disabled={
                                !timer.running &&
                                !timer.ringing &&
                                timer.remaining === slide.timerSeconds
                            }
                            aria-label="Reset timer"
                        >
                            <RotateCcw size={15} strokeWidth={2.2} /> Reset
                        </button>
                    </div>
                </div>
            )}

            <FinishAction finish={finish} />
        </div>
    );
}

function progressLabel(track, idx) {
    const slide = track.slides[idx];
    return slide.type === "ingredients" ? "Ingredients" : `Step ${slide.stepNumber} of ${track.stepCount}`;
}

/**
 * embedded/active/onStatus exist for MealCookMode, which mounts one
 * CookMode per recipe of a menu (hidden ones keep their timers ticking):
 * - embedded: skip the fullscreen chrome (topbar) and the page-scroll
 *   locks — the host owns the screen.
 * - active: only the visible instance listens to the keyboard.
 * - onStatus: reports {remainingMinutes, runningSeconds, timerOver5m,
 *   ringing} upward for the host's tab headers.
 */
export default function CookMode({
    recipe,
    onExit,
    onFinish,
    embedded = false,
    active = true,
    onStatus,
}) {
    // Cook Mode owns the screen: the page behind must not scroll — only
    // the slideshow's own ingredient/direction scrollers (which carry
    // data-lenis-prevent via the root) stay live.
    useEffect(() => {
        if (embedded) return undefined;
        lockPageScroll();
        return unlockPageScroll;
    }, [embedded]);

    const tracks = useMemo(() => buildTracks(recipe), [recipe]);
    const multi = tracks.length > 1;
    const isWide = useMediaQuery("(min-width: 960px)");
    // A track with no steps at all (rare) still needs Finish reachable.
    const anySteps = tracks.some((t) => t.stepCount > 0);

    // One slide position per track; keys "track:slide" for the timers.
    const [idxs, setIdxs] = useState(() => tracks.map(() => 0));
    const [activeTrack, setActiveTrack] = useState(0);
    // Phase completion: "Complete Phase" on a track's last slide marks it
    // done without ending the cook; only the final incomplete phase's last
    // slide offers "Finish Cooking".
    const [phasesDone, setPhasesDone] = useState(() => tracks.map(() => false));
    // The other visible track in the wide two-page layout (last active).
    const [coTrack, setCoTrack] = useState(multi ? 1 : null);
    const [timers, setTimers] = useState(() => {
        const initial = {};
        tracks.forEach((t, ti) =>
            t.slides.forEach((s, si) => {
                if (s.timerSeconds) {
                    initial[`${ti}:${si}`] = { remaining: s.timerSeconds, running: false, ringing: false, over: 0 };
                }
            })
        );
        return initial;
    });

    const alarmRef = useRef(null);

    // Browsers only allow audio that traces back to a user gesture — so
    // the alarm element is created and primed (a muted play/pause) from
    // the timer's own click handlers, which unlocks it for when a timer
    // rings later.
    const ensureAudio = useCallback(() => {
        if (alarmRef.current) return;
        try {
            const alarm = new Audio("/timer-alarm.mp3");
            alarm.loop = true;
            alarmRef.current = alarm;
            alarm.muted = true;
            alarm
                .play()
                .then(() => {
                    alarm.pause();
                    alarm.currentTime = 0;
                    alarm.muted = false;
                })
                .catch(() => {
                    alarm.muted = false;
                });
        } catch {
            // Audio unavailable — the ringing state still shows visually.
        }
    }, []);

    // The page behind cook mode: jump to the very top (so the navbar sits
    // exactly in the 64px strip we leave for it) and freeze its scrolling
    // while cook mode is open. Inner slides still scroll on their own.
    useEffect(() => {
        if (embedded) return undefined;
        window.scrollTo(0, 0);
        const prevBody = document.body.style.overflow;
        const prevHtml = document.documentElement.style.overflowY;
        document.body.style.overflow = "hidden";
        document.documentElement.style.overflowY = "hidden";
        return () => {
            document.body.style.overflow = prevBody;
            document.documentElement.style.overflowY = prevHtml;
        };
    }, [embedded]);

    const setTrackIdx = useCallback((ti, fn) => {
        setIdxs((prev) => prev.map((v, i) => (i === ti ? fn(v) : v)));
    }, []);
    const advance = useCallback(
        (ti) => setTrackIdx(ti, (i) => Math.min(i + 1, tracks[ti].slides.length - 1)),
        [setTrackIdx, tracks]
    );
    const goBack = useCallback((ti) => setTrackIdx(ti, (i) => Math.max(i - 1, 0)), [setTrackIdx]);

    // Focus a track: on the wide layout the previously focused page stays
    // visible as the dimmed one, so picking a hidden phase swaps out the
    // least-recently-used page.
    const selectTrack = useCallback(
        (ti) => {
            if (ti === activeTrack) return;
            setCoTrack(activeTrack);
            setActiveTrack(ti);
        },
        [activeTrack]
    );

    const incompleteCount = phasesDone.filter((d) => !d).length;
    const completePhase = useCallback(
        (ti) => {
            const nextDone = phasesDone.map((d, i) => (i === ti ? true : d));
            setPhasesDone(nextDone);
            // Hand focus to the next phase still in progress.
            const next = nextDone.findIndex((d) => !d);
            if (next >= 0) selectTrack(next);
        },
        [phasesDone, selectTrack]
    );

    // Completing a phase while its timer is still running deserves a
    // pause: the warning offers Cancel or End Timer. Neither completes
    // the phase — with the timer ended, the next Complete Phase click
    // sails through; keeping it running just re-raises the warning.
    const [timerWarn, setTimerWarn] = useState(null); // track index, or null
    const phaseRunningTimers = (ti) =>
        Object.entries(timers).filter(
            ([k, tm]) => k.startsWith(`${ti}:`) && (tm.running || tm.ringing)
        );
    const attemptCompletePhase = (ti) => {
        if (phaseRunningTimers(ti).length > 0) {
            setTimerWarn(ti);
            return;
        }
        completePhase(ti);
    };
    const endPhaseTimers = (ti) => {
        setTimers((prev) => {
            const next = { ...prev };
            for (const k of Object.keys(next)) {
                if (
                    k.startsWith(`${ti}:`) &&
                    (next[k].running || next[k].ringing)
                ) {
                    next[k] = {
                        ...next[k],
                        running: false,
                        ringing: false,
                        over: 0,
                    };
                }
            }
            return next;
        });
    };

    // What the last slide of a track offers, if anything.
    const finishFor = (ti, isLast, slide) => {
        if (!isLast || !(slide.type === "step" || !anySteps)) return null;
        if (!multi) return { label: "Finish Cooking", onClick: onFinish };
        if (phasesDone[ti]) return { done: true };
        if (incompleteCount > 1) {
            return {
                label: "Complete Phase",
                onClick: () => attemptCompletePhase(ti),
            };
        }
        return { label: "Finish Cooking", onClick: onFinish };
    };

    // Keyboard navigation drives the focused track (of the active
    // instance only, when several are mounted by meal cook mode).
    useEffect(() => {
        if (!active) return undefined;
        const onKey = (e) => {
            // Typing in the timer's clock input never drives the slideshow.
            if (e.target.closest?.("input, textarea")) return;
            if (e.key === "ArrowRight" || e.key === "Enter") {
                e.preventDefault();
                advance(activeTrack);
            } else if (e.key === "ArrowLeft") {
                e.preventDefault();
                goBack(activeTrack);
            } else if (e.key === "Escape") {
                onExit();
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [advance, goBack, onExit, activeTrack, active]);

    // Report progress upward for meal cook mode's tab headers: minutes
    // left (slides not yet completed), the soonest-finishing running
    // timer, whether any running timer exceeds five minutes, and ringing.
    useEffect(() => {
        if (!onStatus) return;
        let remainingMinutes = 0;
        tracks.forEach((t, ti) => {
            if (phasesDone[ti]) return; // completed phases count for zero
            t.slides.forEach((s, si) => {
                if (si >= idxs[ti]) remainingMinutes += s.minutes || 0;
            });
        });
        let runningSeconds = null;
        let timerOver5m = false;
        let ringing = false;
        for (const tm of Object.values(timers)) {
            if (tm.ringing) ringing = true;
            if (tm.running && tm.remaining > 0) {
                if (runningSeconds == null || tm.remaining < runningSeconds) {
                    runningSeconds = tm.remaining;
                }
                if (tm.remaining > 300) timerOver5m = true;
            }
        }
        onStatus({ remainingMinutes, runningSeconds, timerOver5m, ringing });
    }, [onStatus, tracks, idxs, timers, phasesDone]);

    // One global 1s tick drives every timer (they keep running across
    // slides and across tracks you're not looking at).
    useEffect(() => {
        const t = setInterval(() => {
            setTimers((prev) => {
                let changed = false;
                const next = { ...prev };
                for (const k of Object.keys(next)) {
                    const tm = next[k];
                    if (tm.running && tm.remaining > 0) {
                        const remaining = tm.remaining - 1;
                        next[k] =
                            remaining === 0
                                ? { ...tm, remaining: 0, running: false, ringing: true }
                                : { ...tm, remaining };
                        changed = true;
                    } else if (tm.ringing) {
                        next[k] = { ...tm, over: tm.over + 1 };
                        changed = true;
                    }
                }
                return changed ? next : prev;
            });
        }, 1000);
        return () => clearInterval(t);
    }, []);

    // Alarm: loop the alarm sound while any timer is ringing, until
    // dismissed (the cleanup also silences it if cook mode unmounts).
    const anyRinging = Object.values(timers).some((t) => t.ringing);
    useEffect(() => {
        const alarm = alarmRef.current;
        if (!anyRinging || !alarm) return;
        alarm.currentTime = 0;
        alarm.play().catch(() => {
            // Audio blocked/unavailable — timer still shows the ringing state.
        });
        return () => {
            alarm.pause();
            alarm.currentTime = 0;
        };
    }, [anyRinging]);

    const setTimer = (key, patch) => {
        ensureAudio();
        setTimers((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));
    };

    const addMinutes = (key, mins) => {
        ensureAudio();
        setTimers((prev) => {
            const tm = prev[key];
            return {
                ...prev,
                [key]: {
                    ...tm,
                    remaining: tm.remaining + mins * 60,
                    // Adding time while ringing silences the alarm and resumes.
                    ringing: false,
                    over: 0,
                    running: tm.ringing ? true : tm.running,
                },
            };
        });
    };

    const subtractMinutes = (key, mins) => {
        ensureAudio();
        setTimers((prev) => {
            const tm = prev[key];
            const remaining = Math.max(0, tm.remaining - mins * 60);
            return {
                ...prev,
                [key]: {
                    ...tm,
                    remaining,
                    // Subtracting down to zero just stops — no alarm.
                    running: remaining === 0 ? false : tm.running,
                },
            };
        });
    };

    // A ringing timer on a track that isn't on screen pulses its tab.
    const trackRinging = (ti) =>
        Object.entries(timers).some(([k, tm]) => tm.ringing && k.startsWith(`${ti}:`));

    if (!tracks.length) return null;

    const visible = multi
        ? isWide
            ? [activeTrack, coTrack].filter((ti) => ti != null).sort((a, b) => a - b)
            : [activeTrack]
        : [0];
    const trackName = (ti) => tracks[ti].name || `Phase ${ti + 1}`;
    const isLastActive = idxs[activeTrack] === tracks[activeTrack].slides.length - 1;

    const renderTab = (ti) => (
        <button
            key={ti}
            role="tab"
            aria-selected={activeTrack === ti}
            className={`cook-tab${activeTrack === ti ? " active" : ""}`}
            onClick={() => selectTrack(ti)}
        >
            {trackName(ti)}
            {phasesDone[ti] && (
                <Check
                    size={12}
                    strokeWidth={2.8}
                    className="cook-tab-check"
                    aria-label="Phase complete"
                />
            )}
            {trackRinging(ti) && !visible.includes(ti) && (
                <span className="cook-tab-ring" aria-label="Timer ringing" />
            )}
        </button>
    );
    // Wide spread: each visible page's tab sits left-aligned over its own
    // page column; any hidden phases (3+ parts) queue up behind a thin
    // separator at the end of the strip.
    const hiddenTracks = tracks.map((_, ti) => ti).filter((ti) => !visible.includes(ti));

    const hint = multi
        ? isWide
            ? "Click a page to focus it — then its right half advances, its left half goes back"
            : "Switch phases with the tabs above — tap right to continue, left to go back"
        : isLastActive
          ? "That's the last step — click the left half to go back"
          : "Click the right half or press Enter to continue — left half goes back";

    return (
        <div className="cook-mode" data-lenis-prevent>
            {!embedded && (
                <div className="cook-topbar">
                    <span className="cook-progress">{recipe?.title || "Cook Mode"}</span>
                    <button className="cook-exit" onClick={onExit}>
                        <X size={15} strokeWidth={2.2} />
                        Exit Cook Mode
                    </button>
                </div>
            )}

            {/* Phase names live only here — the tab strip stays on screen in
                both the wide and single-page views. */}
            {multi &&
                (isWide ? (
                    <div className="cook-tabs cook-tabs--split" role="tablist">
                        {visible.map((ti, col) => (
                            <div className={`cook-tabs-col${ti === activeTrack ? "" : " dim"}`} key={ti}>
                                {renderTab(ti)}
                                {col === visible.length - 1 && hiddenTracks.length > 0 && (
                                    <div className="cook-tabs-rest">{hiddenTracks.map((hi) => renderTab(hi))}</div>
                                )}
                            </div>
                        ))}
                    </div>
                ) : (
                    <div className="cook-tabs" role="tablist">
                        {tracks.map((_, ti) => renderTab(ti))}
                    </div>
                ))}

            <div className={`cook-stage cook-stage--pages${multi && isWide ? " cook-stage--split" : ""}`}>
                {visible.map((ti) => {
                    const track = tracks[ti];
                    const idx = idxs[ti];
                    const active = ti === activeTrack;
                    const key = `${ti}:${idx}`;
                    const isLast = idx === track.slides.length - 1;
                    const slide = track.slides[idx];
                    return (
                        <section
                            key={ti}
                            className={`cook-page${active ? " active" : ""}`}
                            onClick={(e) => {
                                if (e.target.closest("button, a, input")) return;
                                if (!active) {
                                    // First click focuses; it never doubles as navigation.
                                    selectTrack(ti);
                                    return;
                                }
                                // Left half of the page steps back, right half advances.
                                const rect = e.currentTarget.getBoundingClientRect();
                                if (e.clientX - rect.left < rect.width / 2) goBack(ti);
                                else advance(ti);
                            }}
                        >
                            <div className="cook-pagenav">
                                <span className="cook-pagenav-label">{progressLabel(track, idx)}</span>
                                <div className="cook-pagenav-row">
                                    <button
                                        className="cook-arrow"
                                        onClick={() => {
                                            selectTrack(ti);
                                            goBack(ti);
                                        }}
                                        disabled={idx === 0}
                                        aria-label={multi ? `Previous step of ${trackName(ti)}` : "Previous step"}
                                    >
                                        <ChevronLeft size={18} strokeWidth={2.4} />
                                    </button>
                                    <div className="cook-dots">
                                        {track.slides.map((_, i) => (
                                            <span key={i} className={`cook-dot${i === idx ? " active" : ""}`} />
                                        ))}
                                    </div>
                                    <button
                                        className="cook-arrow"
                                        onClick={() => {
                                            selectTrack(ti);
                                            advance(ti);
                                        }}
                                        disabled={isLast}
                                        aria-label={multi ? `Next step of ${trackName(ti)}` : "Next step"}
                                    >
                                        <ChevronRight size={18} strokeWidth={2.4} />
                                    </button>
                                </div>
                            </div>
                            <div className="cook-page-body">
                                <SlideCard
                                    slide={slide}
                                    timer={timers[key]}
                                    finish={finishFor(ti, isLast, slide)}
                                    onSetTimer={(patch) => setTimer(key, patch)}
                                    onAddMinutes={(m) => addMinutes(key, m)}
                                    onSubtractMinutes={(m) => subtractMinutes(key, m)}
                                />
                            </div>
                        </section>
                    );
                })}
            </div>

            <div className="cook-bottombar">
                <span className="cook-hint">{hint}</span>
            </div>

            {timerWarn != null && (
                <div
                    className="cook-warn-overlay"
                    onClick={() => setTimerWarn(null)}
                >
                    <div
                        className="cook-warn"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <h2>
                            {phaseRunningTimers(timerWarn).length === 1
                                ? "A timer is still running"
                                : "Timers are still running"}
                        </h2>
                        <p>
                            {trackName(timerWarn)} still has{" "}
                            {phaseRunningTimers(timerWarn).length === 1
                                ? "a timer going"
                                : "timers going"}
                            . End {phaseRunningTimers(timerWarn).length === 1 ? "it" : "them"}{" "}
                            here, or keep cooking with{" "}
                            {phaseRunningTimers(timerWarn).length === 1 ? "it" : "them"}{" "}
                            running.
                        </p>
                        <div className="cook-warn-actions">
                            <button
                                className="btn btn-secondary"
                                onClick={() => setTimerWarn(null)}
                            >
                                Cancel
                            </button>
                            <button
                                className="btn btn-primary"
                                onClick={() => {
                                    endPhaseTimers(timerWarn);
                                    setTimerWarn(null);
                                }}
                            >
                                End Timer
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
