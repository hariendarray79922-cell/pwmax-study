export type WatchMediaRoute = { kind: "youtube" | "live-hls" | "other"; url: string };
export function classifyWatchMedia(payload: unknown, playbackKind: "recorded" | "live"): WatchMediaRoute;
