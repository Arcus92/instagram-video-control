import { VideoPlayer } from './videoPlayer';

const seekSeconds = 5;
const fillClass = 'ivc-fill';

// The player which currently fills the browser window.
const filledElement = () =>
    document.querySelector<HTMLElement>(`.${fillClass}`);

// Fills the window without changing the browser window itself. The top layer ignores Instagram's layout.
function fillWindow(element: HTMLElement) {
    element.setAttribute('popover', 'manual');
    element.classList.add(fillClass);
    element.showPopover?.();
}

function leaveWindow(element: HTMLElement) {
    element.hidePopover?.();
    element.removeAttribute('popover');
    element.classList.remove(fillClass);
}

// Scrolls the feed to the next or previous post, including posts without video.
function scrollPost(direction: 1 | -1): boolean {
    const posts = [...document.querySelectorAll('article')];
    const offset = (post: Element) => post.getBoundingClientRect().top;
    const next =
        direction > 0
            ? posts.find((post) => offset(post) > 10)
            : posts.reverse().find((post) => offset(post) < -10);
    next?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    return !!next;
}

// Don't take keys away from comment and message fields, or from focused buttons.
function isTyping(event: KeyboardEvent): boolean {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return false;
    if (target.isContentEditable) return true;
    const selector = 'input, textarea, select, [contenteditable="true"]';
    if (target.closest(selector)) return true;
    return event.key === ' ' && !!target.closest('button, [role="button"]');
}

// How many pixels of the player are on screen.
function visibleArea(element: HTMLElement): number {
    const rect = element.getBoundingClientRect();
    const width =
        Math.min(rect.right, window.innerWidth) - Math.max(rect.left, 0);
    const height =
        Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0);
    return Math.max(width, 0) * Math.max(height, 0);
}

const rootOf = (player: VideoPlayer) => player.videoRootElementRef?.deref();
const videoOf = (player: VideoPlayer) => player.videoElementRef?.deref();

// The video the keys act on: the enlarged one, else the visible one, preferring a playing video.
function findActivePlayer(players: VideoPlayer[]): VideoPlayer | undefined {
    const enlarged = document.fullscreenElement ?? filledElement();
    if (enlarged) {
        return players.find((player) => rootOf(player) === enlarged);
    }

    const score = (player: VideoPlayer) => {
        const root = rootOf(player);
        const video = videoOf(player);
        if (!root || !video) return 0;
        return visibleArea(root) * (video.paused ? 1 : 1000);
    };
    const best = [...players].sort((a, b) => score(b) - score(a))[0];
    return best && score(best) > 0 ? best : undefined;
}

// The list which scrolls the videos. The feed stays in the page behind the viewer and must be skipped.
function scrollParent(element: HTMLElement): HTMLElement | undefined {
    for (let node = element.parentElement; node; node = node.parentElement) {
        const overflow = getComputedStyle(node).overflowY;
        if (overflow === 'auto' || overflow === 'scroll') return node;
    }
}

async function showNeighbour(
    players: VideoPlayer[],
    current: VideoPlayer,
    direction: 1 | -1
) {
    const root = rootOf(current);
    if (!root) return;
    const list = scrollParent(root);

    const ordered = players
        .filter((player) => {
            const other = rootOf(player);
            return other?.isConnected && (!list || list.contains(other));
        })
        .sort((a, b) =>
            rootOf(a)!.compareDocumentPosition(rootOf(b)!) &
            Node.DOCUMENT_POSITION_FOLLOWING
                ? -1
                : 1
        );
    const next = ordered[ordered.indexOf(current) + direction];
    if (!next) return;
    const nextRoot = rootOf(next)!;

    // Only one element is shown enlarged, so we have to move that to the next video.
    const wasFilled = root === filledElement();
    if (wasFilled) leaveWindow(root);
    const wasFullscreen = !!document.fullscreenElement;
    if (wasFullscreen) await document.exitFullscreen();

    nextRoot.scrollIntoView({ block: 'center' });
    videoOf(current)?.pause();
    next.setUserInteractedWithVideo();
    videoOf(next)
        ?.play()
        ?.catch(() => {});

    if (wasFullscreen) await nextRoot.requestFullscreen();
    if (wasFilled) fillWindow(nextRoot);
}

function handleKey(players: VideoPlayer[], key: string): boolean {
    const filled = filledElement();
    if (key === 'escape') {
        if (filled) leaveWindow(filled);
        return !!filled;
    }

    // One video at a time: full screen, filled window or the reels pages.
    const oneAtATime =
        !!filled ||
        !!document.fullscreenElement ||
        location.pathname.startsWith('/reels/');
    const direction = key === 'j' || key === 'arrowdown' ? 1 : -1;
    const isNavigation = ['j', 'k', 'arrowdown', 'arrowup'].includes(key);

    // In the feed, the arrows keep scrolling the page and J / K jump between posts.
    if (isNavigation && !oneAtATime) {
        return (key === 'j' || key === 'k') && scrollPost(direction);
    }

    const player = findActivePlayer(players);
    const video = player && videoOf(player);
    if (!player || !video) return false;

    if (isNavigation) {
        showNeighbour(players, player, direction);
        return true;
    }

    switch (key) {
        case ' ':
            player.setUserInteractedWithVideo();
            if (video.paused) video.play()?.catch(() => {});
            else video.pause();
            return true;
        case ',':
            video.currentTime = Math.max(video.currentTime - seekSeconds, 0);
            return true;
        case '.':
            video.currentTime += seekSeconds;
            return true;
        case 'm':
            player.setUserChangedAudio();
            video.muted = !video.muted;
            return true;
        case 'f': {
            const root = rootOf(player);
            if (document.fullscreenElement) document.exitFullscreen();
            else if (filled) leaveWindow(filled);
            else if (root) fillWindow(root);
            return true;
        }
        default:
            return false;
    }
}

export function enableKeyboardShortcuts(getPlayers: () => VideoPlayer[]) {
    document.addEventListener(
        'keydown',
        (event) => {
            if (event.ctrlKey || event.metaKey || event.altKey) return;
            if (isTyping(event)) return;
            if (!handleKey(getPlayers(), event.key.toLowerCase())) return;

            // Instagram must not react to the same key.
            event.preventDefault();
            event.stopImmediatePropagation();
        },
        true
    );
}
