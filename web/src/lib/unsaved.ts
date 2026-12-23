import { useEffect } from "react";
import { useBlocker } from "react-router-dom";

const QUESTION = "You have changes that aren't saved. Leave without saving them?";

/** How many screens currently hold unsaved work. Lets plain buttons (not links) ask first too. */
let unsaved = 0;
export const okToLeave = () => unsaved === 0 || window.confirm(QUESTION);

/** While `dirty`, asks before the user follows a link, goes back, or closes the tab. */
export function useUnsaved(dirty: boolean) {
  const blocker = useBlocker(
    ({ currentLocation: a, nextLocation: b }) => dirty && (a.pathname !== b.pathname || a.search !== b.search),
  );
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (window.confirm(QUESTION)) blocker.proceed();
    else blocker.reset();
  }, [blocker]);
  useEffect(() => {
    if (!dirty) return;
    unsaved++;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => {
      unsaved--;
      window.removeEventListener("beforeunload", warn);
    };
  }, [dirty]);
}
