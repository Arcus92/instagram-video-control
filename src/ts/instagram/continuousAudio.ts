// Keeps audio playing when the user switches to another tab or window.
// This must run in the page's own context at `document_start`, so these listeners are registered before Instagram's.
export function enableContinuousAudio() {
    // Instagram pauses videos when it learns that the page is hidden or lost focus.
    window.addEventListener(
        'visibilitychange',
        (event) => event.stopImmediatePropagation(),
        true
    );
    window.addEventListener(
        'blur',
        (event) => {
            // Only the window itself. Elements must still receive their own blur events.
            if (event.target === window) event.stopImmediatePropagation();
        },
        true
    );

    // Fallback for pauses with a different trigger. The page is visible whenever the user clicks pause, so the
    // controls are not affected.
    const pause = HTMLMediaElement.prototype.pause;
    HTMLMediaElement.prototype.pause = function (this: HTMLMediaElement) {
        const audible = !this.paused && !this.muted;
        if (document.visibilityState === 'hidden' && audible) return;
        pause.call(this);
    };
}
