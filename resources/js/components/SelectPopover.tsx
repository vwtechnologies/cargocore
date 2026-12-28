import {
    useLayoutEffect,
    useState,
    useRef,
    type CSSProperties,
    type ReactNode,
    type RefObject,
    type KeyboardEventHandler,
} from "react";
import { createPortal } from "react-dom";

/**
 * Chrome before 114 (the newest on Windows 7 is 109) has no Popover API, so the
 * panel can't use the top layer there and is portalled out of clipping parents instead.
 */
const supportsPopover =
    typeof HTMLElement !== "undefined" &&
    typeof HTMLElement.prototype.showPopover === "function";

export function SelectPopover({
    anchorRef,
    onClose,
    className,
    style,
    children,
    onKeyDown,
    maxWidth = 480,
}: {
    anchorRef: RefObject<HTMLElement | null>;
    onClose: () => void;
    className: string;
    style?: CSSProperties;
    children: ReactNode;
    onKeyDown?: KeyboardEventHandler<HTMLDivElement>;
    /** The widest the panel may grow to fit its options. */
    maxWidth?: number;
}) {
    const panelRef = useRef<HTMLDivElement>(null);
    const closeRef = useRef(onClose);
    closeRef.current = onClose;
    const [fallbackHost, setFallbackHost] = useState<HTMLElement | null>(null);

    useLayoutEffect(() => {
        if (supportsPopover) return;
        // Inside a modal the panel stays in the dialog so its focus trap keeps working.
        setFallbackHost(
            anchorRef.current?.closest<HTMLElement>(
                '[role="dialog"], dialog',
            ) ?? document.body,
        );
    }, [anchorRef]);

    useLayoutEffect(() => {
        const panel = panelRef.current;
        const anchor = anchorRef.current;
        if (!panel || !anchor) return;
        if (!supportsPopover && !fallbackHost) return;

        function boundary() {
            const viewport = {
                left: 0,
                top: 0,
                right: document.documentElement.clientWidth,
                bottom: window.innerHeight,
            };
            if (
                supportsPopover ||
                !fallbackHost ||
                fallbackHost === document.body
            )
                return viewport;
            // A modal clips the panel, so keep it inside the dialog's visible area.
            const host = fallbackHost.getBoundingClientRect();
            const left = Math.max(
                viewport.left,
                host.left + fallbackHost.clientLeft,
            );
            const top = Math.max(
                viewport.top,
                host.top + fallbackHost.clientTop,
            );
            return {
                left,
                top,
                right: Math.min(
                    viewport.right,
                    left + fallbackHost.clientWidth,
                ),
                bottom: Math.min(
                    viewport.bottom,
                    top + fallbackHost.clientHeight,
                ),
            };
        }

        function position() {
            if (!panel || !anchor) return;
            const bounds = anchor.getBoundingClientRect();
            const area = boundary();
            const viewportWidth = area.right - area.left;
            if (bounds.bottom <= area.top || bounds.top >= area.bottom) {
                closeRef.current();
                return;
            }
            // Grow past the field to fit the longest option, so long names don't wrap.
            // The extra room covers the option list's scrollbar, which max-content leaves out.
            panel.style.width = "max-content";
            const contentWidth = Math.min(panel.scrollWidth + 20, maxWidth);
            const width = Math.min(
                Math.max(bounds.width, 220, contentWidth),
                viewportWidth - 16,
            );
            panel.style.width = `${width}px`;
            const below = Math.max(0, area.bottom - bounds.bottom - 12);
            const above = Math.max(0, bounds.top - area.top - 12);
            const height = Math.min(panel.scrollHeight, 320);
            const opensAbove = below < height && above > below;
            const availableHeight = opensAbove ? above : below;
            panel.style.maxHeight = `${Math.min(320, availableHeight)}px`;
            // Without the top layer a transformed or scrolled parent moves the panel's
            // origin, so measure where left/top 0 lands and offset from there.
            panel.style.left = "0px";
            panel.style.top = "0px";
            const origin = supportsPopover
                ? { left: 0, top: 0 }
                : panel.getBoundingClientRect();
            const left = Math.max(
                area.left + 8,
                Math.min(bounds.left, area.right - width - 8),
            );
            const top = opensAbove
                ? bounds.top - panel.getBoundingClientRect().height - 4
                : bounds.bottom + 4;
            panel.style.left = `${left - origin.left}px`;
            panel.style.top = `${top - origin.top}px`;
            panel.dataset.placement = opensAbove ? "above" : "below";
        }

        if (supportsPopover) panel.showPopover();
        position();
        panel
            .querySelector<HTMLInputElement>("input")
            ?.focus({ preventScroll: true });
        const observer = new ResizeObserver(position);
        observer.observe(anchor);
        observer.observe(panel);
        const contentObserver = new MutationObserver(position);
        contentObserver.observe(panel, { childList: true, subtree: true });
        function handleScroll(event: Event) {
            if (!panel?.contains(event.target as Node)) position();
        }
        function handleOutside(event: Event) {
            const target = event.target as Node;
            if (!panel?.contains(target) && !anchor?.contains(target))
                closeRef.current();
        }
        window.addEventListener("resize", position);
        document.addEventListener("scroll", handleScroll, true);
        document.addEventListener("pointerdown", handleOutside);
        document.addEventListener("focusin", handleOutside);
        return () => {
            observer.disconnect();
            contentObserver.disconnect();
            window.removeEventListener("resize", position);
            document.removeEventListener("scroll", handleScroll, true);
            document.removeEventListener("pointerdown", handleOutside);
            document.removeEventListener("focusin", handleOutside);
            const restoreFocus = panel.contains(document.activeElement);
            if (supportsPopover) panel.hidePopover();
            if (restoreFocus && anchor.isConnected)
                anchor.focus({ preventScroll: true });
        };
    }, [anchorRef, maxWidth, fallbackHost]);

    const panel = (
        <div
            ref={panelRef}
            popover={supportsPopover ? "manual" : undefined}
            className={className}
            data-select-popover
            onPointerDown={(event) => {
                event.stopPropagation();
                if ((event.target as HTMLElement).closest("button"))
                    event.preventDefault();
            }}
            style={{
                ...style,
                position: "fixed",
                inset: "auto",
                margin: 0,
                minWidth: 0,
                boxSizing: "border-box",
                display: "flex",
                flexDirection: "column",
                overflow: "hidden",
                ...(supportsPopover
                    ? {}
                    : { zIndex: 1000, pointerEvents: "auto" as const }),
            }}
            onKeyDown={(event) => {
                onKeyDown?.(event);
                if (event.key === "Escape") {
                    event.preventDefault();
                    event.stopPropagation();
                    onClose();
                    anchorRef.current?.focus({ preventScroll: true });
                }
            }}
        >
            {children}
        </div>
    );

    if (supportsPopover) return panel;
    return fallbackHost ? createPortal(panel, fallbackHost) : null;
}
