/**
 * @jest-environment jsdom
 */
import { beforeAll, describe, expect, jest, test } from '@jest/globals';
import { enableKeyboardShortcuts } from '../src/ts/instagram/keyboardShortcuts';
import { VideoDetector } from '../src/ts/instagram/videoDetector';
import { VideoPlayer } from '../src/ts/instagram/videoPlayer';

function createPlayer(top: number) {
    const root = document.createElement('div');
    const video = document.createElement('video');
    root.appendChild(video);
    document.body.appendChild(root);
    root.getBoundingClientRect = () =>
        ({ left: 0, right: 400, top, bottom: top + 700 }) as DOMRect;
    root.scrollIntoView = jest.fn();
    video.play = jest.fn(() => Promise.resolve());
    video.pause = jest.fn();

    const player = new VideoPlayer(new VideoDetector());
    player.videoElementRef = new WeakRef(video);
    player.videoRootElementRef = new WeakRef(root);
    return { player, root, video };
}

const press = (key: string, target: Element = document.body) =>
    target.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    );

describe('keyboard shortcuts', () => {
    let first: ReturnType<typeof createPlayer>;
    let second: ReturnType<typeof createPlayer>;

    beforeAll(() => {
        first = createPlayer(0);
        second = createPlayer(800);
        enableKeyboardShortcuts(() => [second.player, first.player]);
    });

    test('mute and seek act on the visible video', () => {
        press('m');
        expect(first.video.muted).toBe(true);
        expect(first.player.isAudioChangedByUser()).toBe(true);
        press('.');
        expect(first.video.currentTime).toBe(5);
        press(',');
        expect(first.video.currentTime).toBe(0);
        expect(second.video.muted).toBe(false);
    });

    test('keys are left alone while typing', () => {
        const input = document.createElement('input');
        document.body.appendChild(input);
        expect(press('m', input)).toBe(true);
        expect(first.video.muted).toBe(true);
    });

    test('arrows scroll normally in the feed', () => {
        history.replaceState(null, '', '/');
        expect(press('ArrowDown')).toBe(true);
        expect(second.root.scrollIntoView).not.toHaveBeenCalled();
    });

    test('arrow down shows the next reel', () => {
        history.replaceState(null, '', '/reels/abc/');
        expect(press('ArrowDown')).toBe(false);
        expect(second.root.scrollIntoView).toHaveBeenCalled();
        expect(second.video.play).toHaveBeenCalled();
    });

    test('J and K jump between posts in the feed', () => {
        history.replaceState(null, '', '/');
        const posts = [-500, 0, 600].map((top) => {
            const post = document.createElement('article');
            post.getBoundingClientRect = () => ({ top }) as DOMRect;
            post.scrollIntoView = jest.fn();
            document.body.appendChild(post);
            return post;
        });
        press('j');
        expect(posts[2].scrollIntoView).toHaveBeenCalled();
        press('k');
        expect(posts[0].scrollIntoView).toHaveBeenCalled();
    });

    test('F fills the window and Escape leaves it', () => {
        press('f');
        expect(document.querySelector('.ivc-fill')).toBe(first.root);
        press('Escape');
        expect(document.querySelector('.ivc-fill')).toBeNull();
    });

    test('arrows move the filled window to the next video and back', async () => {
        history.replaceState(null, '', '/');
        const filled = () => document.querySelector('.ivc-fill');
        const settle = () => new Promise((resolve) => setTimeout(resolve));
        press('f');
        expect(filled()).toBe(first.root);

        press('ArrowDown');
        await settle();
        expect(filled()).toBe(second.root);
        expect(first.root.hasAttribute('popover')).toBe(false);

        press('ArrowUp');
        await settle();
        expect(filled()).toBe(first.root);

        press('Escape');
    });
});
