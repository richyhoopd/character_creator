import '@testing-library/jest-dom/vitest';
import { beforeEach } from 'vitest';

// jsdom has the element but not how it opens.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
Element.prototype.scrollIntoView ??= () => {};
window.scrollTo = () => {};

/** Screens are tested at phone size; `wideScreen(true)` before rendering gives the two-column layout. */
let wide = false;
export const wideScreen = (on: boolean) => { wide = on; };
window.matchMedia = (query: string) => Object.assign(new EventTarget(), {
  matches: wide && query.includes('min-width'), media: query, onchange: null, addListener: () => {}, removeListener: () => {},
}) as MediaQueryList;

beforeEach(() => {
  wide = false;
  localStorage.clear();
  sessionStorage.clear();
  location.hash = '';
});
