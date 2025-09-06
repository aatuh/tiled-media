import React, { useCallback, useMemo, useRef } from "react";
import type { LayoutConfig, WidgetConfig, AnyWidget } from "../types";
import VideoPlayer from "./widgets/VideoPlayer";
import AudioPlayer from "./widgets/AudioPlayer";
import ImageSlideshow from "./widgets/ImageSlideshow";
import TextTile from "./widgets/TextTile";
import ExecTile from "./widgets/ExecTile";
import ProgramTile from "./widgets/ProgramTile";

/**
 * Generic tiled layout using CSS Grid. Each widget can specify
 * colSpan and rowSpan to control cell size.
 */
type Props = {
  layout: LayoutConfig;
  editMode?: boolean;
  onLayoutChange?: (next: LayoutConfig) => void;
  showHiddenLayer?: boolean;
};

export default function TiledLayout(props: Props) {
  const { layout, editMode = false, onLayoutChange, showHiddenLayer } = props;
  const cols = Math.max(1, layout.grid.cols);
  const gap = layout.grid.gapPx ?? 8;
  const rows = Math.max(0, layout.grid.rows ?? 0);
  const hasFractionalRows = rows > 0;
  const rowHeight = hasFractionalRows
    ? Math.max(40, layout.grid.rowHeightPx ?? 160)
    : Math.max(40, layout.grid.rowHeightPx ?? 160);
  const gridRef = useRef<HTMLDivElement | null>(null);

  const widgetById = useMemo(() => {
    const map = new Map<string, AnyWidget>();
    for (const w of layout.widgets) map.set(w.id, w as AnyWidget);
    return map;
  }, [layout.widgets]);

  const updateWidgetSpan = useCallback(
    (id: string, newColSpan: number, newRowSpan: number) => {
      if (!onLayoutChange) return;
      const widgets = layout.widgets.map((w) =>
        w.id === id
          ? {
              ...w,
              colSpan: Math.max(1, Math.min(cols, newColSpan || 1)),
              rowSpan: Math.max(1, newRowSpan || 1),
            }
          : w
      );
      onLayoutChange({ ...layout, widgets });
    },
    [layout, cols, onLayoutChange]
  );

  const updateWidget = useCallback(
    (id: string, patch: Partial<WidgetConfig>) => {
      if (!onLayoutChange) return;
      const widgets = layout.widgets.map((w) =>
        w.id === id ? ({ ...w, ...patch } as AnyWidget) : w
      );
      onLayoutChange({ ...layout, widgets });
    },
    [layout, onLayoutChange]
  );

  const beginResize = useCallback(
    (
      id: string,
      axis: "e" | "s" | "se" | "w" | "n" | "nw" | "ne" | "sw",
      ev: React.MouseEvent
    ) => {
      ev.preventDefault();
      ev.stopPropagation();
      const gridEl = gridRef.current;
      if (!gridEl) return;

      const w = widgetById.get(id);
      if (!w) return;

      const tileEl = (ev.currentTarget as HTMLElement).closest(
        "[data-tile-id]"
      ) as HTMLElement | null;
      if (!tileEl) return;

      const startX = ev.clientX;
      const startY = ev.clientY;
      const startColSpan = Math.max(1, w.colSpan || 1);
      const startRowSpan = Math.max(1, w.rowSpan || 1);
      const rect = tileEl.getBoundingClientRect();
      const trackWidth = (rect.width - (startColSpan - 1) * gap) / startColSpan;
      const stepX = trackWidth + gap;
      // Compute vertical step size: if using fractional rows, derive
      // row height from current grid height so resizing snaps to rows.
      const gridRect = gridEl.getBoundingClientRect();
      const effectiveRowHeight =
        hasFractionalRows && rows > 0
          ? (gridRect.height - gap * (rows - 1)) / rows
          : rowHeight;
      const stepY = effectiveRowHeight + gap;

      const onMove = (e: MouseEvent) => {
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        let dCols = 0;
        let dRows = 0;

        if (axis.includes("e") || axis.includes("w")) {
          dCols = Math.round(dx / stepX);
        }
        if (axis.includes("s") || axis.includes("n")) {
          dRows = Math.round(dy / stepY);
        }

        const nextCols = startColSpan + dCols;
        const nextRows = startRowSpan + dRows;
        updateWidgetSpan(id, nextCols, nextRows);
      };

      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };

      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [gap, rowHeight, rows, hasFractionalRows, updateWidgetSpan, widgetById]
  );

  const isInteractive = (w: AnyWidget): boolean => {
    switch ((w as any).type) {
      case "video":
      case "audio":
      case "slideshow":
      case "program":
      case "exec":
        return true;
      case "text":
      default:
        return false;
    }
  };

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <div
        ref={gridRef}
        style={{
          display: "grid",
          gridTemplateColumns: `repeat(${cols}, 1fr)`,
          // If rows is set, create fractional rows that fill the height.
          // Otherwise, fall back to fixed pixel row height.
          ...(hasFractionalRows
            ? {
                gridTemplateRows: `repeat(${rows}, calc((100% - ${
                  (rows - 1) * gap
                }px) / ${rows}))`,
                gridAutoRows: `calc((100% - ${(rows - 1) * gap}px) / ${rows})`,
              }
            : {
                gridAutoRows: `${rowHeight}px`,
              }),
          gap: `${gap}px`,
          width: "100%",
          height: "100%",
          alignContent: "start",
        }}
      >
        {layout.widgets
          .filter(
            (w) =>
              !w.hidden &&
              (w.mode ?? "tiled") === "tiled" &&
              // Keep only base-z tiles in the grid so overlay tiles
              // don't claim space.
              !(
                (w.z ?? 0) > 0 &&
                (w.colStart ?? 0) > 0 &&
                (w.rowStart ?? 0) > 0
              )
          )
          .map((w) => (
            <div
              key={w.id}
              data-tile-id={w.id}
              style={{
                gridColumn: `${
                  w.colStart && w.colStart > 0
                    ? `${Math.floor(w.colStart)} / span ${Math.max(
                        1,
                        w.colSpan || 1
                      )}`
                    : `span ${Math.max(1, w.colSpan || 1)}`
                }`,
                gridRow: `${
                  w.rowStart && w.rowStart > 0
                    ? `${Math.floor(w.rowStart)} / span ${Math.max(
                        1,
                        w.rowSpan || 1
                      )}`
                    : `span ${Math.max(1, w.rowSpan || 1)}`
                }`,
                position: "relative",
                zIndex: w.z ?? 0,
                opacity:
                  w.opacity == null ? 1 : Math.max(0, Math.min(1, w.opacity)),
              }}
            >
              {renderWidget(
                w as AnyWidget,
                (patch) => updateWidget(w.id, patch as Partial<WidgetConfig>),
                layout,
                onLayoutChange
              )}
              {editMode && (
                <>
                  <div
                    className="resize-handle handle-e"
                    onMouseDown={(e) => beginResize(w.id, "e", e)}
                    title="Resize width"
                  />
                  <div
                    className="resize-handle handle-s"
                    onMouseDown={(e) => beginResize(w.id, "s", e)}
                    title="Resize height"
                  />
                  <div
                    className="resize-handle handle-se"
                    onMouseDown={(e) => beginResize(w.id, "se", e)}
                    title="Resize"
                  />
                  <div
                    className="resize-handle handle-w"
                    onMouseDown={(e) => beginResize(w.id, "w", e)}
                    title="Resize width"
                  />
                  <div
                    className="resize-handle handle-n"
                    onMouseDown={(e) => beginResize(w.id, "n", e)}
                    title="Resize height"
                  />
                  <div
                    className="resize-handle handle-nw"
                    onMouseDown={(e) => beginResize(w.id, "nw", e)}
                    title="Resize"
                  />
                  <div
                    className="resize-handle handle-ne"
                    onMouseDown={(e) => beginResize(w.id, "ne", e)}
                    title="Resize"
                  />
                  <div
                    className="resize-handle handle-sw"
                    onMouseDown={(e) => beginResize(w.id, "sw", e)}
                    title="Resize"
                  />
                </>
              )}
            </div>
          ))}
      </div>
      {/* Visible high-z TILED widgets overlayed on top of base grid */}
      {(() => {
        const overlayGridStyle = {
          position: "absolute" as const,
          left: 0,
          top: 0,
          right: 0,
          bottom: 0,
          zIndex: 90,
          display: "grid",
          gridTemplateColumns: `repeat(${cols}, 1fr)`,
          ...(hasFractionalRows
            ? {
                gridTemplateRows: `repeat(${rows}, calc((100% - ${
                  (rows - 1) * gap
                }px) / ${rows}))`,
                gridAutoRows: `calc((100% - ${(rows - 1) * gap}px) / ${rows})`,
              }
            : { gridAutoRows: `${rowHeight}px` }),
          gap: `${gap}px`,
          alignContent: "start",
          // Let pointer events pass through by default; individual
          // interactive tiles will re-enable pointer events.
          pointerEvents: "none" as const,
        };
        return (
          <div style={overlayGridStyle} aria-hidden={false}>
            {layout.widgets
              .filter(
                (w) =>
                  !w.hidden &&
                  (w.mode ?? "tiled") === "tiled" &&
                  (w.z ?? 0) > 0 &&
                  (w.colStart ?? 0) > 0 &&
                  (w.rowStart ?? 0) > 0
              )
              .map((w) => (
                <div
                  key={w.id}
                  data-tile-id={w.id}
                  style={{
                    gridColumn: `${
                      w.colStart && w.colStart > 0
                        ? `${Math.floor(w.colStart)} / span ${Math.max(
                            1,
                            w.colSpan || 1
                          )}`
                        : `span ${Math.max(1, w.colSpan || 1)}`
                    }`,
                    gridRow: `${
                      w.rowStart && w.rowStart > 0
                        ? `${Math.floor(w.rowStart)} / span ${Math.max(
                            1,
                            w.rowSpan || 1
                          )}`
                        : `span ${Math.max(1, w.rowSpan || 1)}`
                    }`,
                    position: "relative",
                    zIndex: w.z ?? 0,
                    // Only interactive tiles should capture pointer
                    // events; non-interactive ones let events through
                    // to lower layers.
                    pointerEvents: isInteractive(w as AnyWidget)
                      ? ("auto" as const)
                      : ("none" as const),
                    opacity:
                      w.opacity == null
                        ? 1
                        : Math.max(0, Math.min(1, w.opacity)),
                  }}
                >
                  {renderWidget(
                    w as AnyWidget,
                    (patch) =>
                      updateWidget(w.id, patch as Partial<WidgetConfig>),
                    layout,
                    onLayoutChange
                  )}
                  {editMode && (
                    <>
                      <div
                        className="resize-handle handle-e"
                        onMouseDown={(e) => beginResize(w.id, "e", e)}
                        title="Resize width"
                      />
                      <div
                        className="resize-handle handle-s"
                        onMouseDown={(e) => beginResize(w.id, "s", e)}
                        title="Resize height"
                      />
                      <div
                        className="resize-handle handle-se"
                        onMouseDown={(e) => beginResize(w.id, "se", e)}
                        title="Resize"
                      />
                      <div
                        className="resize-handle handle-w"
                        onMouseDown={(e) => beginResize(w.id, "w", e)}
                        title="Resize width"
                      />
                      <div
                        className="resize-handle handle-n"
                        onMouseDown={(e) => beginResize(w.id, "n", e)}
                        title="Resize height"
                      />
                      <div
                        className="resize-handle handle-nw"
                        onMouseDown={(e) => beginResize(w.id, "nw", e)}
                        title="Resize"
                      />
                      <div
                        className="resize-handle handle-ne"
                        onMouseDown={(e) => beginResize(w.id, "ne", e)}
                        title="Resize"
                      />
                      <div
                        className="resize-handle handle-sw"
                        onMouseDown={(e) => beginResize(w.id, "sw", e)}
                        title="Resize"
                      />
                    </>
                  )}
                </div>
              ))}
          </div>
        );
      })()}
      {/* Visible floating widgets overlay */}
      {(() => {
        const floatingContainerStyle = {
          position: "absolute" as const,
          left: 0,
          top: 0,
          right: 0,
          bottom: 0,
          zIndex: 100,
          // Default to pass-through; enable on interactive tiles.
          pointerEvents: "none" as const,
        };
        return (
          <div style={floatingContainerStyle} aria-hidden={false}>
            {layout.widgets
              .filter((w) => !w.hidden && (w.mode ?? "tiled") === "floating")
              .map((w) => (
                <div
                  key={w.id}
                  data-tile-id={w.id}
                  style={{
                    position: "absolute",
                    left: `${Math.max(0, w.xPx ?? 0)}px`,
                    top: `${Math.max(0, w.yPx ?? 0)}px`,
                    width: `${Math.max(1, w.wPx ?? 320)}px`,
                    height: `${Math.max(1, w.hPx ?? 180)}px`,
                    zIndex: w.z ?? 0,
                    pointerEvents: isInteractive(w as AnyWidget)
                      ? ("auto" as const)
                      : ("none" as const),
                    opacity:
                      w.opacity == null
                        ? 1
                        : Math.max(0, Math.min(1, w.opacity)),
                  }}
                >
                  {renderWidget(
                    w as AnyWidget,
                    (patch) =>
                      updateWidget(w.id, patch as Partial<WidgetConfig>),
                    layout,
                    onLayoutChange
                  )}
                </div>
              ))}
          </div>
        );
      })()}
      {(() => {
        const offscreenStyle = {
          position: "absolute" as const,
          width: 0,
          height: 0,
          overflow: "hidden",
          pointerEvents: "none" as const,
          opacity: 0,
        };
        const overlayGridStyle = {
          position: "absolute" as const,
          left: 0,
          top: 0,
          right: 0,
          bottom: 0,
          zIndex: 1000,
          display: "grid",
          gridTemplateColumns: `repeat(${cols}, 1fr)`,
          ...(hasFractionalRows
            ? {
                gridTemplateRows: `repeat(${rows}, calc((100% - ${
                  (rows - 1) * gap
                }px) / ${rows}))`,
                gridAutoRows: `calc((100% - ${(rows - 1) * gap}px) / ${rows})`,
              }
            : { gridAutoRows: `${rowHeight}px` }),
          gap: `${gap}px`,
          alignContent: "start",
          // Hidden overlay should not block interactions with base grid.
          pointerEvents: "none" as const,
        } as const;
        const containerStyle = showHiddenLayer
          ? overlayGridStyle
          : offscreenStyle;
        return (
          <div style={containerStyle} aria-hidden={!showHiddenLayer}>
            {/* Hidden tiled widgets (in grid) */}
            {layout.widgets
              .filter((w) => w.hidden && (w.mode ?? "tiled") === "tiled")
              .map((w) => (
                <div
                  key={w.id}
                  data-tile-id={w.id}
                  style={{
                    gridColumn: `${
                      w.colStart && w.colStart > 0
                        ? `${Math.floor(w.colStart)} / span ${Math.max(
                            1,
                            w.colSpan || 1
                          )}`
                        : `span ${Math.max(1, w.colSpan || 1)}`
                    }`,
                    gridRow: `${
                      w.rowStart && w.rowStart > 0
                        ? `${Math.floor(w.rowStart)} / span ${Math.max(
                            1,
                            w.rowSpan || 1
                          )}`
                        : `span ${Math.max(1, w.rowSpan || 1)}`
                    }`,
                    position: "relative",
                    zIndex: w.z ?? 0,
                    // Allow interaction when hovering this actual tile;
                    // otherwise clicks pass through the container.
                    pointerEvents: isInteractive(w as AnyWidget)
                      ? ("auto" as const)
                      : ("none" as const),
                  }}
                >
                  {renderWidget(
                    w as AnyWidget,
                    (patch) =>
                      updateWidget(w.id, patch as Partial<WidgetConfig>),
                    layout,
                    onLayoutChange
                  )}
                  {editMode && (
                    <>
                      <div
                        className="resize-handle handle-e"
                        onMouseDown={(e) => beginResize(w.id, "e", e)}
                        title="Resize width"
                      />
                      <div
                        className="resize-handle handle-s"
                        onMouseDown={(e) => beginResize(w.id, "s", e)}
                        title="Resize height"
                      />
                      <div
                        className="resize-handle handle-se"
                        onMouseDown={(e) => beginResize(w.id, "se", e)}
                        title="Resize"
                      />
                      <div
                        className="resize-handle handle-w"
                        onMouseDown={(e) => beginResize(w.id, "w", e)}
                        title="Resize width"
                      />
                      <div
                        className="resize-handle handle-n"
                        onMouseDown={(e) => beginResize(w.id, "n", e)}
                        title="Resize height"
                      />
                      <div
                        className="resize-handle handle-nw"
                        onMouseDown={(e) => beginResize(w.id, "nw", e)}
                        title="Resize"
                      />
                      <div
                        className="resize-handle handle-ne"
                        onMouseDown={(e) => beginResize(w.id, "ne", e)}
                        title="Resize"
                      />
                      <div
                        className="resize-handle handle-sw"
                        onMouseDown={(e) => beginResize(w.id, "sw", e)}
                        title="Resize"
                      />
                    </>
                  )}
                </div>
              ))}

            {/* Hidden floating widgets (absolute) */}
            {layout.widgets
              .filter((w) => w.hidden && (w.mode ?? "tiled") === "floating")
              .map((w) => (
                <div
                  key={w.id}
                  data-tile-id={w.id}
                  style={{
                    position: "absolute",
                    left: `${Math.max(0, w.xPx ?? 0)}px`,
                    top: `${Math.max(0, w.yPx ?? 0)}px`,
                    width: `${Math.max(1, w.wPx ?? 320)}px`,
                    height: `${Math.max(1, w.hPx ?? 180)}px`,
                    zIndex: w.z ?? 0,
                    pointerEvents: isInteractive(w as AnyWidget)
                      ? ("auto" as const)
                      : ("none" as const),
                  }}
                >
                  {renderWidget(
                    w as AnyWidget,
                    (patch) =>
                      updateWidget(w.id, patch as Partial<WidgetConfig>),
                    layout,
                    onLayoutChange
                  )}
                </div>
              ))}

            {/* Hidden high-z tiled widgets overlay */}
            {layout.widgets
              .filter(
                (w) =>
                  w.hidden &&
                  (w.mode ?? "tiled") === "tiled" &&
                  (w.z ?? 0) > 0 &&
                  (w.colStart ?? 0) > 0 &&
                  (w.rowStart ?? 0) > 0
              )
              .map((w) => (
                <div
                  key={w.id}
                  data-tile-id={w.id}
                  style={{
                    gridColumn: `${
                      w.colStart && w.colStart > 0
                        ? `${Math.floor(w.colStart)} / span ${Math.max(
                            1,
                            w.colSpan || 1
                          )}`
                        : `span ${Math.max(1, w.colSpan || 1)}`
                    }`,
                    gridRow: `${
                      w.rowStart && w.rowStart > 0
                        ? `${Math.floor(w.rowStart)} / span ${Math.max(
                            1,
                            w.rowSpan || 1
                          )}`
                        : `span ${Math.max(1, w.rowSpan || 1)}`
                    }`,
                    position: "relative",
                    zIndex: w.z ?? 0,
                    pointerEvents: isInteractive(w as AnyWidget)
                      ? ("auto" as const)
                      : ("none" as const),
                  }}
                >
                  {renderWidget(
                    w as AnyWidget,
                    (patch) =>
                      updateWidget(w.id, patch as Partial<WidgetConfig>),
                    layout,
                    onLayoutChange
                  )}
                </div>
              ))}
          </div>
        );
      })()}
    </div>
  );
}

function renderWidget(
  w: AnyWidget,
  onPatch: ((patch: Partial<AnyWidget>) => void) | undefined,
  layout?: LayoutConfig,
  onApply?: (next: LayoutConfig) => void
) {
  switch (w.type) {
    case "video":
      return <VideoPlayer cfg={w} />;
    case "audio":
      return <AudioPlayer cfg={w} onPatch={onPatch as any} />;
    case "slideshow":
      return <ImageSlideshow cfg={w} />;
    case "text":
      return <TextTile cfg={w as any} />;
    case "exec":
      return <ExecTile cfg={w as any} />;
    case "program":
      return <ProgramTile cfg={w as any} layout={layout!} onApply={onApply} />;
    default:
      return <div>Unknown widget type</div>;
  }
}
