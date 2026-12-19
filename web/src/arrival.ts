let here = false;

/** Somebody signed in a moment ago, with a tap where the next screen has buttons of its own. */
export const arrived = (): void => { here = true; };

/** True once after signing in. */
export const justArrived = (): boolean => { const was = here; here = false; return was; };
