export type Kind = "video" | "audio" | "image";

export type FileItem = {
  id?: string; // stable lightweight hash id (server-provided)
  url: string;
  name: string;
  ext: string;
  kind: Kind;
};

export type ListResponse = {
  path: string;
  kinds: Kind[];
  recursive: boolean;
  count: number;
  files: FileItem[];
};

export type BaseWidget = {
  id: string;
  title?: string;
  showTitle?: boolean;
  path: string;
  // Grid placement (1-based). If omitted, browser auto-places the tile.
  colStart?: number;
  rowStart?: number;
  colSpan?: number;
  rowSpan?: number;
  mode?: "tiled" | "floating";
  hidden?: boolean;
  // Opacity (0..1). When set to 0, tile remains in layout but is
  // fully transparent. Defaults to 1 when omitted.
  opacity?: number;
  // Floating mode positioning/sizing (pixels). Defaults applied when missing.
  xPx?: number;
  yPx?: number;
  wPx?: number;
  hPx?: number;
  z?: number;
};

export type VideoWidget = BaseWidget & {
  type: "video";
  autoplay?: boolean;
  muted?: boolean;
  loop?: boolean;
  controls?: boolean;
  shuffle?: boolean;
  fit?: "contain" | "cover";
};

export type AudioWidget = BaseWidget & {
  type: "audio";
  autoplay?: boolean;
  controls?: boolean;
  loop?: boolean;
  shuffle?: boolean;
  volume?: number; // 0..1
  // Optional list of search terms to build a playlist from.
  // When provided, the player searches library-wide for matches and
  // picks one random hit per term.
  search?: string[];
  // Bump this number to force the player to rebuild/reshuffle playlist.
  refreshToken?: number;
};

export type SlideshowWidget = BaseWidget & {
  type: "slideshow";
  intervalMs?: number;
  shuffle?: boolean;
  fit?: "contain" | "cover";
};

export type MessageWidgetBase = BaseWidget & {
  // Rotating list of messages/notifications to display.
  items: string[];
  // If set, auto-advance through items.
  intervalMs?: number;
  // When true, render all items at once and disable rotation.
  showAll?: boolean;
};

export type TextWidget = MessageWidgetBase & {
  type: "text";
};

export type ExecWidget = BaseWidget & {
  type: "exec";
  command: string; // e.g., "pwd"
  args?: string[];
  intervalMs?: number; // optional auto-refresh interval
  // When false, do not auto-run on mount/arg changes/interval.
  // Defaults to true when omitted.
  autorun?: boolean;
  // Ephemeral token to force a run even when autorun is disabled.
  // Changing this value should trigger a one-shot execution.
  runToken?: string | number;
};

export type WidgetConfig =
  | VideoWidget
  | AudioWidget
  | SlideshowWidget
  | TextWidget
  | ExecWidget;

export type ProgramWidget = BaseWidget & {
  type: "program";
  yaml?: string;
  yamlPath?: string; // if set, load from server (/api/program)
  // Internal ProgramTile UI mode (edit/live). Distinct from BaseWidget.mode
  // which controls layout (tiled/floating).
  programMode?: "edit" | "live";
  // When false, do not start automatically in live mode.
  // Defaults to true when omitted.
  autostart?: boolean;
  // Default delay after non-sleep steps (ms). If missing, defaults to 1000.
  stepDelayMs?: number;
};

export type AnyWidget = WidgetConfig | ProgramWidget;

export type LayoutConfig = {
  grid: {
    cols: number;
    gapPx?: number;
    // If set, the grid will have a fixed number of fractional rows that
    // stretch to fill available height. When present, this takes
    // precedence over rowHeightPx.
    rows?: number;
    // Fixed pixel row height (legacy). Used when rows is not provided.
    rowHeightPx?: number;
  };
  // Optional UI preferences for the app shell.
  // If true, the top bar is pinned by default; if false, it can auto-hide.
  topbarPinned?: boolean;
  // Optional UI styling controls applied at the app level.
  // All fields are optional; sensible defaults are applied in the UI.
  ui?: {
    // Page background color (CSS color). Default: #f6f7f9
    pageBg?: string;
    // Tile background color (CSS color). Default: #fff
    tileBg?: string;
    // Tile border color (CSS color). Default: #e2e5ea
    tileBorderColor?: string;
    // Tile corner rounding in pixels. Default: 10
    tileBorderRadiusPx?: number;
    // Padding around the grid (gap to window borders) in pixels.
    // Default: 10
    contentPaddingPx?: number;
    // Generic text color applied to the app. Default: #111
    textColor?: string;
    // Top bar background color. Default: #fff
    topbarBg?: string;
  };
  // Optional non-tile notification bubbles rendered as an overlay.
  notifications?: Notification[];
  // Optional global timer bar overlay configuration.
  // When present, the app can render a countdown/progress bar on top of
  // the layout. Program steps (e.g., sleep) can toggle visibility and
  // set run-specific fields like duration.
  timerBar?: TimerBar;
  widgets: AnyWidget[];
};

export type NotificationPosition =
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right";

export type Notification = {
  id: string;
  // Unique instance key to allow multiple notifications with same id.
  // When omitted, id is used as a logical key.
  instanceId?: string;
  message: string;
  position?: NotificationPosition;
  // Auto-dismiss after given milliseconds. If omitted, persists
  // until removed by program or layout change.
  timeoutMs?: number;
  // Optional visual tweaks
  bg?: string;
  fg?: string;
  opacity?: number; // 0..1
  // Optional offsets from the chosen corner
  xOffsetPx?: number;
  yOffsetPx?: number;
  // Optional sound to play when notification appears
  sound?: string; // Path to sound file relative to /media (e.g., "notification.mp3")
  soundVolume?: number; // Volume level 0..1 (default: 0.7)
};

// Global timer bar overlay shown during sleep steps.
// Static config is provided via layout.json; dynamic fields are set at
// runtime by the ProgramTile when a sleep step is active.
export type TimerBar = {
  // Enable/disable feature globally. When omitted, treated as enabled.
  enabled?: boolean;
  // Visual placement and size
  position?: "top" | "bottom";
  heightPx?: number;
  // Styling
  color?: string; // CSS color
  opacity?: number; // 0..1
  // Runtime state (ephemeral; set by program execution)
  visible?: boolean;
  durationMs?: number;
  runId?: string; // unique key per run to reset animation
};
