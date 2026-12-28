/**
 * @jest-environment jsdom
 */
import { describe, expect, jest, test } from '@jest/globals';
import { VideoDetector } from '../src/ts/instagram/videoDetector';
import { VideoPlayer } from '../src/ts/instagram/videoPlayer';
import { Settings } from '../src/ts/shared/settings';
import { VideoAutoplayMode } from '../src/ts/shared/videoAutoplayMode';

describe('audio state', () => {
    test('page changes are reverted, user changes are stored', () => {
        const detector = new VideoDetector();
        const video = document.createElement('video');
        const player = new VideoPlayer(detector);
        player.videoElementRef = new WeakRef(video);
        detector['videoPlayers'].push(player);

        player.setUserChangedAudio();
        video.volume = 0.5;
        video.muted = false;
        detector.notifyVideoVolumeChange(player);
        expect(Settings.shared.lastPlaybackMuted).toBe(false);

        // Instagram mutes without a click on our controls.
        player['userChangedAudioAt'] = 0;
        video.muted = true;
        detector.notifyVideoVolumeChange(player);
        expect(video.muted).toBe(false);
        expect(Settings.shared.lastPlaybackMuted).toBe(false);

        player.setUserChangedAudio();
        video.muted = true;
        detector.notifyVideoVolumeChange(player);
        expect(Settings.shared.lastPlaybackMuted).toBe(true);
    });

    test.each([
        [true, VideoAutoplayMode.unmuted, 0],
        [false, VideoAutoplayMode.muted, 1],
        [null, VideoAutoplayMode.unmuted, 1],
        [null, VideoAutoplayMode.muted, 0],
    ])('saved mute %s with autoplay %s', (muted, mode, checks) => {
        const detector = new VideoDetector();
        const check = jest.fn();
        detector['checkAndEnableAutoplayWithAudio'] = check;
        Settings.shared.lastPlaybackMuted = muted;
        Settings.shared.autoplayMode = mode;

        detector['restoreAudioState']();

        expect(check).toHaveBeenCalledTimes(checks);
    });

    test('blocked autoplay turns audio on with the first click', () => {
        jest.useFakeTimers();
        const detector = new VideoDetector();
        const video = document.createElement('video');
        video.muted = true;
        const player = new VideoPlayer(detector);
        player.videoElementRef = new WeakRef(video);
        detector['videoPlayers'].push(player);
        detector['checkForAutoplay'] = (callback) => callback(false);
        Settings.shared.lastPlaybackMuted = false;

        detector['checkAndEnableAutoplayWithAudio']();
        expect(video.muted).toBe(true);

        window.dispatchEvent(new MouseEvent('click'));
        jest.advanceTimersByTime(50);
        expect(video.muted).toBe(false);
        jest.useRealTimers();
    });
});
