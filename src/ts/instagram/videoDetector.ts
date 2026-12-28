import { Settings, SettingsData } from '../shared/settings';
import { VideoPlayer } from './videoPlayer';
import { enableKeyboardShortcuts } from './keyboardShortcuts';
import { PlaybackManager } from './playbackManager';
import { VideoAutoplayMode } from '../shared/videoAutoplayMode';
import { VideoControlMode } from '../shared/videoControlMode';
import { LocaleTexts, Resources, ResourceUrls } from './resources';
import { ReactHelper } from '../react/reactHelper';
import { ReactFiber } from '../react/reactFiber';
import { ReactDevTools } from '../react/reactDevTools';
import { ReactTag } from '../react/reactTag';
import { ReactFlags } from '../react/reactFlags';
import { ReactRoot } from '../react/reactRoot';
import { ReactDevToolsHook } from '../react/reactDevToolsHook';

// Detects changes of <video> tags and attaches the custom video players to the Instagram page.
export class VideoDetector implements PlaybackManager {
    // The extension settings.
    private readonly settings = Settings.shared;

    // The extension message receiver
    private source: MessageEventSource | null = null;

    // Set while setting changes sent by the extension are applied.
    private applyingExtensionChanges = false;

    // List of all video players by source element.
    private videoPlayersByElement = new WeakMap<HTMLElement, VideoPlayer>();
    private videoPlayers: VideoPlayer[] = [];

    // Initialize the video detector.
    public async init() {
        this.startMessageHandling();
    }

    //#region Messaging

    // Adding the message handler.
    private startMessageHandling() {
        window.addEventListener('message', (ev) => this.onMessageHandler(ev));
    }

    // Handling messages from the extension.
    private onMessageHandler(ev: MessageEvent) {
        if (typeof ev.data !== 'object' || !ev.data.type) return;
        switch (ev.data.type) {
            // Handle extension initialization
            case 'vci-initialized': {
                this.source = ev.source;
                const resourceUrls: ResourceUrls = ev.data.resourceUrls;
                const localeTexts: LocaleTexts = ev.data.localeTexts;
                Resources.shared.init(resourceUrls, localeTexts);

                this.onInitialized();
                break;
            }

            // Handle setting updates
            case 'vci-settings':
                this.applyingExtensionChanges = true;
                try {
                    this.settings.applyChanges(ev.data.data);
                } finally {
                    this.applyingExtensionChanges = false;
                }
                break;
        }
    }

    // The user's last choice wins. Without one, the autoplay setting decides.
    private restoreAudioState() {
        const muted = this.settings.lastPlaybackMuted;
        if (muted === true) return;

        if (this.settings.autoplayMode === VideoAutoplayMode.stopped) {
            // When autoplay is disabled, we can unmute by default. Videos only start on user-interaction so nobody
            // will be annoyed with sudden audio playback.
            this.lastPlaybackMuted = false;
        } else if (
            muted === false ||
            this.settings.autoplayMode === VideoAutoplayMode.unmuted
        ) {
            this.checkAndEnableAutoplayWithAudio();
        }
    }

    // The extension was initialized.
    private onInitialized() {
        this.restoreAudioState();

        this.registerReactHooks();
        this.watchMovedVideos();
        enableKeyboardShortcuts(() => this.videoPlayers);

        // Listen to setting changes.
        this.settings.changed.subscribe((name) => this.onSettingChanged(name));
    }

    //#region Messaging

    //#region Detector

    private registerReactHooks() {
        const hook: ReactDevToolsHook = {
            inject: () => {
                // Must be defined for React execute the other hooks.
            },
            onCommitFiberRoot: (rendererId: number, root: ReactRoot) => {
                // Only collect new or updated nodes.
                const subtreeFlagFilter =
                    ReactFlags.Placement | ReactFlags.Update | ReactFlags.Ref;

                // Find all new spawned video elements.
                ReactHelper.traversal(root.current, {
                    filter: (fiber) => {
                        // Only collect the first render of the fiber.
                        if (fiber.alternate) return false;

                        // Filter function by name.
                        if (fiber.tag !== ReactTag.HostComponent) return false;
                        return fiber.type === 'video';
                    },
                    subtreeFilter: (fiber) =>
                        (fiber.subtreeFlags & subtreeFlagFilter) !== 0,
                    callback: (fiber) => {
                        // Gets the video element.
                        const videoElement = ReactHelper.getNodeFromFiber(
                            fiber
                        ) as HTMLVideoElement;

                        // Find the parent Polaris player.
                        const polarisVideo = ReactHelper.getParentByName(
                            fiber,
                            'PolarisVideo'
                        );

                        if (polarisVideo && videoElement) {
                            // Add a few ticks to let Instagram create the audio indicators.
                            setTimeout(() => {
                                this.tryAttachPolarisVideo(
                                    polarisVideo,
                                    videoElement
                                );
                            }, 100);
                        }
                    },
                });
            },
            onCommitFiberUnmount: (rendererId: number, fiber: ReactFiber) => {
                // A video tag was removed.
                if (
                    fiber.tag === ReactTag.HostComponent &&
                    fiber.type === 'video'
                ) {
                    // Find the parent Polaris player
                    const polarisFiber = ReactHelper.getParentByName(
                        fiber,
                        'PolarisVideo'
                    );
                    if (!polarisFiber) return;

                    // Detach the video player.
                    this.tryDetachPolarisVideo(polarisFiber);
                }
            },
        };
        ReactDevTools.register(hook);
    }

    // Instagram moves an existing <video> into the full-window viewer and back. React creates no new node, so the hooks
    // above never see it. The video also keeps playing, so there is no media event. We watch the DOM instead.
    private watchMovedVideos() {
        let scheduled = false;
        new MutationObserver(() => {
            if (scheduled) return;
            scheduled = true;
            setTimeout(() => {
                scheduled = false;
                this.reattachMovedVideos();
                this.hideNativeAudioToggles();
            }, 100);
        }).observe(document, { childList: true, subtree: true });
    }

    // Instagram's speaker button doesn't know about our volume state, so only our controls are shown. It is not always
    // part of the video player, e.g. in the full-window viewer, so we search the whole page.
    public hideNativeAudioToggles() {
        if (this.settings.videoControlMode !== VideoControlMode.custom) return;

        for (const icon of document.querySelectorAll('svg[aria-label]')) {
            const toggle = ReactHelper.getParentByName(
                ReactHelper.getFiberFromNode(icon),
                'PolarisMediaVideoPlayerAudioToggleWithVolumeSlider',
                'PolarisMediaVideoPlayerAudioToggle'
            );
            const element = ReactHelper.getNodeFromFiber(toggle);
            if (element) element.style.display = 'none';
        }
    }

    // Checks for videos that left their player.
    public reattachMovedVideos() {
        for (const player of [...this.videoPlayers]) {
            const video = player.videoElementRef?.deref();
            const root = player.videoRootElementRef?.deref();
            if (video?.isConnected && !root?.contains(video)) {
                this.reattachMovedVideo(video);
            }
        }
    }

    // Moves the controls to the player which currently contains the video.
    public reattachMovedVideo(videoElement: HTMLVideoElement) {
        const fiber = ReactHelper.getFiberFromNode(videoElement);
        const polarisFiber = ReactHelper.getParentByName(fiber, 'PolarisVideo');
        const polarisElement = ReactHelper.getNodeFromFiber(polarisFiber);
        if (!polarisFiber || !polarisElement) return;

        const previous = this.videoPlayers.filter(
            (player) => player.videoElementRef?.deref() === videoElement
        );
        // Videos without a player are new and handled by the React hooks.
        if (previous.length === 0) return;
        if (this.videoPlayersByElement.get(polarisElement)) return;

        // Only one player per video, so the old ones don't keep listening to it.
        for (const player of previous) {
            this.detachPlayer(player);
        }
        this.tryAttachPolarisVideo(polarisFiber, videoElement);

        // The video was already playing. Don't stop it if autoplay is disabled.
        this.videoPlayersByElement
            .get(polarisElement)
            ?.setUserInteractedWithVideo();
    }

    // Creates the video player from the given polaris player.
    public tryDetectVideoPlayer(
        polarisFiber: ReactFiber,
        videoElement: HTMLVideoElement
    ): VideoPlayer | undefined {
        const player = new VideoPlayer(this);
        if (!player.tryDetect(polarisFiber, videoElement)) return;
        return player;
    }

    private tryAttachPolarisVideo(
        polarisFiber: ReactFiber,
        videoElement: HTMLVideoElement
    ) {
        const polarisElement = ReactHelper.getNodeFromFiber(polarisFiber);
        if (!polarisElement) {
            return;
        }

        // Detect the video player elements.
        const videoPlayer = this.tryDetectVideoPlayer(
            polarisFiber,
            videoElement
        );
        if (!videoPlayer) {
            return;
        }

        // Element is already registered.
        if (this.videoPlayersByElement.get(polarisElement)) return;

        // Add to lists.
        this.videoPlayers.push(videoPlayer);
        this.videoPlayersByElement.set(polarisElement, videoPlayer);

        videoPlayer.attach();

        // Update the initial volume and speed.
        this.updateVolumeForVideo(videoPlayer);
        this.updatePlaybackSpeedForVideo(videoPlayer);
    }

    private tryDetachPolarisVideo(polarisFiber: ReactFiber) {
        const polarisElement = ReactHelper.getNodeFromFiber(polarisFiber);
        if (!polarisElement) {
            return;
        }

        const videoPlayer = this.videoPlayersByElement.get(polarisElement);
        if (!videoPlayer) {
            return;
        }

        this.detachPlayer(videoPlayer);
    }

    private detachPlayer(videoPlayer: VideoPlayer) {
        videoPlayer.detach();

        // Remove from lists.
        const index = this.videoPlayers.indexOf(videoPlayer);
        if (index >= 0) this.videoPlayers.splice(index, 1);
        const rootElement = videoPlayer.videoRootElementRef?.deref();
        if (rootElement) this.videoPlayersByElement.delete(rootElement);
    }

    //#endregion Detector

    //#region Settings

    // An extension setting was changed.
    private onSettingChanged(name: keyof SettingsData) {
        switch (name) {
            case 'showTimeCodeText':
            case 'showFullscreenButton':
            case 'showPictureInPictureButton':
            case 'showPlaybackSpeedOption':
            case 'showDownloadButton':
            case 'autoHideControlBar':
            case 'loopPlayback':
                this.updateControlSettingForVideos();
                break;
            case 'videoControlMode':
                this.updateControlModeForVideos();
                break;
        }

        // Changes sent by the extension are already stored. Sending them back would start a ping-pong between both
        // sides as soon as two changes are in flight.
        if (this.applyingExtensionChanges) return;

        // Tell the extension to store the value. This uses its own message type, since we also receive our own
        // messages and `vci-settings` is applied as a change from the extension.
        this.source?.postMessage({
            type: 'vci-store-settings',
            data: { [name]: this.settings[name] },
        });
    }

    // Notify all players that a control setting was changed.
    private updateControlSettingForVideos() {
        for (const videoPlayer of this.videoPlayers) {
            videoPlayer.updateControlSetting();
        }
    }

    // Notify all players that a control mode was changed.
    private updateControlModeForVideos() {
        for (const videoPlayer of this.videoPlayers) {
            videoPlayer.updateControlMode();
        }
    }

    //#endregion Settings

    //#region Volume

    // Stores the last muted state. We cannot load it from the settings. We cannot unmute and autoplay in modern
    // browsers. Instagram will always autoplay. If we unmute by default, without user interaction, the video will stop.
    // It is possible to overwrite this using `this.settings.autoUnmutePlayback` in the settings menu.
    private lastPlaybackMuted: boolean = true;

    // Sometimes Instagram resets the volume on play. We want to ignore it, since it isn't a user event.
    private ignoreNextVolumeChange = false;

    // Applies the stored volume to all registered videos.
    private updateVolumeForVideos() {
        for (const videoPlayer of this.videoPlayers) {
            this.updateVolumeForVideo(videoPlayer);
        }
    }

    // Applies the stored volume to the given video.
    private updateVolumeForVideo(videoPlayer: VideoPlayer) {
        const videoElement = videoPlayer.videoElementRef?.deref();
        if (!videoElement) return;

        let volume = this.settings.lastPlaybackVolume;

        // Do not restore volume if it is zero to prevent a second click to the volume bar.
        if (volume === 0) {
            volume = 0.1;
        }

        videoElement.volume = volume;
        videoElement.muted = this.lastPlaybackMuted;
    }

    //#endregion

    //#region Speed

    // Applies the stored playback speed to all registered videos.
    private updatePlaybackSpeedForVideos() {
        for (const videoPlayer of this.videoPlayers) {
            this.updatePlaybackSpeedForVideo(videoPlayer);
        }
    }

    // Applies the stored playback speed to the given video.
    private updatePlaybackSpeedForVideo(videoPlayer: VideoPlayer) {
        const videoElement = videoPlayer.videoElementRef?.deref();
        if (!videoElement) return;

        videoElement.playbackRate = this.settings.lastPlaybackSpeed;
    }

    //#endregion

    //#region Autoplay

    private checkAndEnableAutoplayWithAudio() {
        // Check if autoplay is available.
        this.checkForAutoplay((autoplayEnabled) => {
            // Failed...
            if (!autoplayEnabled) {
                console.warn(
                    'The browser is blocking autoplay with audio. Audio starts with your first click or key press.'
                );
                this.enableAudioOnFirstGesture();
                return;
            }

            // Disable the mute for all videos, including those attached while we were checking.
            this.lastPlaybackMuted = false;
            this.updateVolumeForVideos();
        });
    }

    // Browsers always allow audio after the user interacted with the page.
    private enableAudioOnFirstGesture() {
        const onGesture = () => {
            window.removeEventListener('click', onGesture, true);
            window.removeEventListener('keydown', onGesture, true);

            // Wait, so a click on our mute button is handled first.
            setTimeout(() => {
                if (this.settings.lastPlaybackMuted === true) return;
                this.lastPlaybackMuted = false;
                this.updateVolumeForVideos();
            }, 50);
        };
        window.addEventListener('click', onGesture, true);
        window.addEventListener('keydown', onGesture, true);
    }

    // This checks if audio-autoplay is allowed for this website.
    private checkForAutoplay(callback: (autoplayEnabled: boolean) => void) {
        // I know there is this new experimental api `Navigator.getAutoplayPolicy()` and this is just a hack.
        // However, this has the benefit of requesting autoplay in Firefox. This adds the website permission settings
        // icon to the url bar, where the user can actually enable audio autoplay.
        // How it works: We simply add a silent audio track to the page, enable unmuted autoplay and check if it starts
        // playback within 100ms.
        const audio = document.createElement('audio');
        audio.src = Resources.shared.urls.sounds.silence;
        audio.play().then(
            () => callback(true),
            () => callback(false)
        );
    }

    //#endregion

    //#region PlaybackManager implementation

    // Must be called whenever a video playback was started.
    public notifyVideoPlay(videoPlayer: VideoPlayer) {
        // Instagram will mute videos in Reels as soon as playback starts. To counter this we will ignore the next volume
        // change event and undo the volume / mute change.
        this.ignoreNextVolumeChange = true;
        setTimeout(() => {
            this.ignoreNextVolumeChange = false;
        }, 50);

        // Make sure we apply the last used volume settings.
        this.updateVolumeForVideo(videoPlayer);
    }

    // Must be called whenever a video volume was changed.
    public notifyVideoVolumeChange(videoPlayer: VideoPlayer) {
        const videoElement = videoPlayer.videoElementRef?.deref();
        if (!videoElement) return;

        const volume = videoElement.volume;
        const muted = videoElement.muted || videoElement.volume === 0;

        // Not changed, so no need to update the other videos.
        if (
            this.settings.lastPlaybackVolume === volume &&
            this.lastPlaybackMuted === muted
        )
            return;

        // Instagram mutes videos on its own, e.g. in the full-window viewer. With our controls, only the user may
        // change the audio. The native controls can't be told apart, so we accept every change there.
        if (
            this.settings.videoControlMode === VideoControlMode.custom &&
            !videoPlayer.isAudioChangedByUser()
        ) {
            this.updateVolumeForVideo(videoPlayer);
            return;
        }

        // To fix an issue with Reels, we sometimes have to ignore and undo volume events.
        if (this.ignoreNextVolumeChange) {
            this.updateVolumeForVideo(videoPlayer);
            return;
        }

        this.settings.lastPlaybackVolume = volume;
        this.lastPlaybackMuted = muted;
        this.settings.lastPlaybackMuted = muted;

        // Sync the volume across all other video players.
        this.updateVolumeForVideos();
    }

    // Must be called whenever a video playback speed was changed.
    public notifyVideoPlaybackSpeedChange(videoPlayer: VideoPlayer) {
        const videoElement = videoPlayer.videoElementRef?.deref();
        if (!videoElement) return;

        this.settings.lastPlaybackSpeed = videoElement.playbackRate;

        // Sync the speed across all other video players.
        this.updatePlaybackSpeedForVideos();
    }

    //#endregion
}
