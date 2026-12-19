// The entry that was just saved, for the notice on its page. In memory on purpose: a reload or a later visit does not repeat it.
let last: string | null = null;

export const markSaved = (id: string) => { last = id; };
export const wasSaved = (id: string) => last === id;
export const forgetSaved = () => { last = null; };
