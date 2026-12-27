/**
 * @jest-environment jsdom
 */
import { describe, expect, jest, test } from '@jest/globals';
import { VideoDetector } from '../src/ts/instagram/videoDetector';
import { VideoPlayer } from '../src/ts/instagram/videoPlayer';
import { ReactHelper } from '../src/ts/react/reactHelper';
import { ReactFiber } from '../src/ts/react/reactFiber';

describe('moved videos', () => {
    test('controls follow the video into the viewer and back', () => {
        const video = document.createElement('video');
        const feed = document.createElement('div');
        const viewer = document.createElement('div');
        let location: HTMLElement = feed;

        jest.spyOn(ReactHelper, 'getFiberFromNode').mockReturnValue(undefined);
        jest.spyOn(ReactHelper, 'getParentByName').mockReturnValue(
            {} as ReactFiber
        );
        jest.spyOn(ReactHelper, 'getNodeFromFiber').mockImplementation(
            () => location
        );

        const attached: HTMLElement[] = [];
        const detector = new VideoDetector();
        jest.spyOn(detector, 'tryDetectVideoPlayer').mockImplementation(() => {
            const player = new VideoPlayer(detector);
            const root = location;
            player.videoElementRef = new WeakRef(video);
            player.videoRootElementRef = new WeakRef(root);
            player.attach = () => attached.push(root);
            player.detach = () => attached.splice(attached.indexOf(root), 1);
            return player;
        });

        document.body.append(feed, viewer);
        feed.appendChild(video);

        // The React hooks create the first player.
        detector['tryAttachPolarisVideo']({} as ReactFiber, video);

        for (const next of [viewer, viewer, feed, viewer]) {
            location = next;
            next.appendChild(video);
            detector.reattachMovedVideos();
            expect(attached).toEqual([next]);
        }
    });
});
