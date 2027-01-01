import type * as alphaTab from '@coderline/alphatab';
import type { TrackMixerState } from '../types/models';
import { clampMasterVolume } from '../storage/preferences';

export class MixerController {
  private readonly getApi: () => alphaTab.AlphaTabApi | null;
  private tracks: alphaTab.model.Track[] = [];
  private states: TrackMixerState[] = [];
  private metronomeEnabled = false;
  private countInEnabled = false;
  private masterVolume = 2.0;

  constructor(getApi: () => alphaTab.AlphaTabApi | null) {
    this.getApi = getApi;
  }

  resetForScore(tracks: alphaTab.model.Track[]): void {
    this.tracks = tracks;
    this.states = tracks.map((track, index) => ({
      index,
      name: track.name || `Trilha ${index + 1}`,
      volume: 1,
      mute: false,
      solo: false,
    }));

    const api = this.getApi();
    if (api && tracks.length > 0) {
      api.masterVolume = this.masterVolume;
      api.changeTrackVolume(tracks, 1);
      api.changeTrackMute(tracks, false);
      api.changeTrackSolo(tracks, false);
      api.metronomeVolume = this.metronomeEnabled ? 1 : 0;
      api.countInVolume = this.countInEnabled ? 1 : 0;
    }
  }

  getStates(): TrackMixerState[] {
    return this.states.map((s) => ({ ...s }));
  }

  private withTrack(
    trackIndex: number,
    fn: (state: TrackMixerState, track: alphaTab.model.Track) => void
  ): void {
    const state = this.states[trackIndex];
    const track = this.tracks[trackIndex];
    if (!state || !track) return;
    fn(state, track);
  }

  reapplyToApi(): void {
    const api = this.getApi();
    if (!api) return;
    api.masterVolume = this.masterVolume;
    api.metronomeVolume = this.metronomeEnabled ? 1 : 0;
    api.countInVolume = this.countInEnabled ? 1 : 0;
    for (let i = 0; i < this.tracks.length; i++) {
      const track = this.tracks[i];
      const state = this.states[i];
      if (!track || !state) continue;
      api.changeTrackVolume([track], state.volume);
      api.changeTrackMute([track], state.mute);
      api.changeTrackSolo([track], state.solo);
    }
  }

  setTrackVolume(trackIndex: number, volume: number): number {
    const clamped = Math.round(Math.max(0, Math.min(1, volume)) * 100) / 100;
    this.withTrack(trackIndex, (state, track) => {
      state.volume = clamped;
      this.getApi()?.changeTrackVolume([track], clamped);
    });
    return clamped;
  }

  setTrackMute(trackIndex: number, muted: boolean): void {
    this.withTrack(trackIndex, (state, track) => {
      state.mute = muted;
      this.getApi()?.changeTrackMute([track], muted);
    });
  }

  toggleTrackMute(trackIndex: number): boolean {
    const state = this.states[trackIndex];
    if (!state) return false;
    this.setTrackMute(trackIndex, !state.mute);
    return state.mute;
  }

  setTrackSolo(trackIndex: number, solo: boolean): void {
    this.withTrack(trackIndex, (state, track) => {
      state.solo = solo;
      this.getApi()?.changeTrackSolo([track], solo);
    });
  }

  toggleTrackSolo(trackIndex: number): boolean {
    const state = this.states[trackIndex];
    if (!state) return false;
    this.setTrackSolo(trackIndex, !state.solo);
    return state.solo;
  }

  setMetronome(enabled: boolean): void {
    this.metronomeEnabled = enabled;
    const api = this.getApi();
    if (api) {
      api.metronomeVolume = enabled ? 1 : 0;
    }
  }

  isMetronomeEnabled(): boolean {
    return this.metronomeEnabled;
  }

  setCountIn(enabled: boolean): void {
    this.countInEnabled = enabled;
    const api = this.getApi();
    if (api) {
      api.countInVolume = enabled ? 1 : 0;
    }
  }

  isCountInEnabled(): boolean {
    return this.countInEnabled;
  }

  setMasterVolume(volume: number): number {
    const clamped = clampMasterVolume(volume);
    this.masterVolume = clamped;
    const api = this.getApi();
    if (api) {
      api.masterVolume = clamped;
    }
    return clamped;
  }

  getMasterVolume(): number {
    return this.masterVolume;
  }
}
