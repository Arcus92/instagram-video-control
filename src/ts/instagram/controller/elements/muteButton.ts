import { VideoControllerButton } from './videoControllerButton';
import { Resources } from '../../resources';

export class MuteButton extends VideoControllerButton {
    override updateControl() {
        const isMuted = !!this.videoElement?.muted;
        this.setIcon(
            isMuted
                ? Resources.shared.urls.images.speakerOff
                : Resources.shared.urls.images.speakerOn
        );
        this.setTitle(
            isMuted
                ? Resources.shared.locales.unmuteTooltip
                : Resources.shared.locales.muteTooltip
        );
    }

    override onClick() {
        if (!this.videoElement) return;
        this.videoPlayer?.setUserChangedAudio();
        this.videoElement.muted = !this.videoElement.muted;

        // Fallback when volume is still set to zero
        if (!this.videoElement.muted && this.videoElement.volume === 0) {
            this.videoElement.volume = 0.1;
        }
    }

    override onVolumeChange() {
        this.updateControl();
    }
}
