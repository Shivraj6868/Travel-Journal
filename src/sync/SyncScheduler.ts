import type { SyncEngine, SyncResult } from './SyncEngine';

/**
 * Decides WHEN to sync (the engine decides HOW). Platform-agnostic: React Native glue
 * (NetInfo, AppState) calls into it from useSyncLifecycle.
 */
export class SyncScheduler {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private interval: ReturnType<typeof setInterval> | null = null;
  private online = true;

  constructor(
    private engine: SyncEngine,
    private onResult: (r: SyncResult) => void = () => {},
    private onStart: () => void = () => {},
  ) {}

  setOnline(online: boolean) {
    const cameOnline = online && !this.online;
    this.online = online;
    if (cameOnline) this.schedule(500); // reconnect -> reconcile right away
  }

  get isOnline() {
    return this.online;
  }

  /** Debounced: rapid local edits coalesce into one sync. */
  schedule(delayMs = 2000) {
    if (!this.online) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.syncNow();
    }, delayMs);
  }

  async syncNow(): Promise<SyncResult | null> {
    if (!this.online) return null;
    this.onStart();
    const result = await this.engine.sync();
    this.onResult(result);
    return result;
  }

  startPeriodic(ms = 60_000) {
    this.stopPeriodic();
    this.interval = setInterval(() => this.schedule(0), ms);
  }

  stopPeriodic() {
    if (this.interval) clearInterval(this.interval);
    this.interval = null;
  }

  dispose() {
    this.stopPeriodic();
    if (this.timer) clearTimeout(this.timer);
  }
}
