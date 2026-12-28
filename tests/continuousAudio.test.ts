/**
 * @jest-environment jsdom
 */
import { beforeAll, describe, expect, jest, test } from '@jest/globals';
import { enableContinuousAudio } from '../src/ts/instagram/continuousAudio';

const nativePause = jest.fn();
let visibility = 'visible';

function video(paused: boolean, muted: boolean): HTMLVideoElement {
    const element = document.createElement('video');
    Object.defineProperty(element, 'paused', { value: paused });
    element.muted = muted;
    return element;
}

describe('continuous audio', () => {
    beforeAll(() => {
        HTMLMediaElement.prototype.pause = nativePause;
        Object.defineProperty(document, 'visibilityState', {
            get: () => visibility,
        });
        enableContinuousAudio();
    });

    test.each([
        ['visible', false, 1],
        ['hidden', false, 0],
        ['hidden', true, 1],
    ])('page %s, muted %s', (state, muted, calls) => {
        visibility = state as string;
        nativePause.mockClear();
        video(false, muted as boolean).pause();
        expect(nativePause).toHaveBeenCalledTimes(calls as number);
    });

    test('page listeners do not see visibility or window blur', () => {
        const listener = jest.fn();
        document.addEventListener('visibilitychange', listener);
        window.addEventListener('blur', listener);
        document.dispatchEvent(
            new Event('visibilitychange', { bubbles: true })
        );
        window.dispatchEvent(new Event('blur'));
        expect(listener).not.toHaveBeenCalled();
    });

    test('elements still receive blur', () => {
        const input = document.createElement('input');
        document.body.appendChild(input);
        const listener = jest.fn();
        input.addEventListener('blur', listener);
        input.focus();
        input.blur();
        expect(listener).toHaveBeenCalledTimes(1);
    });
});
