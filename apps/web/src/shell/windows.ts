import { createDefaultLayouts, createWindowManager, type LayoutChoice, type LayoutRegistry, type ManagedWindow, type Rect, type WindowManager } from '@kernlize/core/wm';
import { DEFAULT_WINDOW_SIZE, LAYOUT_KEY, type StorageLike } from './contract';

/*
 * How the shell manages windows is decided in this file and nowhere else (D-022).
 *
 * To add a layout, register it in `createShellLayouts`. To change how windows behave altogether,
 * return your own `WindowManager` from `createShellWindowManager`: the rest of the shell only
 * draws what the manager publishes and tells it what the person did.
 */

export const TITLE_BAR_HEIGHT = 36;

/** Ids an earlier build stored under `LAYOUT_KEY`, and what each is called now. */
const RENAMED_LAYOUTS: Readonly<Record<string, string>> = { tiled: 'dwindle' };

/** The layout the shell starts in when the person has not chosen one (D-095). */
export const DEFAULT_SHELL_LAYOUT = 'stacked';

/** The layouts the bar's layout control steps through: kernl's defaults, with 8 px between windows and none at the desktop edge. */
export function createShellLayouts(): LayoutRegistry {
  return createDefaultLayouts({ gap: 8, margin: 0 });
}

/** The layout the person last chose, by its current id; an id no longer offered reads as none. */
export function rememberedLayout(storage: StorageLike): string | undefined {
  const stored = storage.getItem(LAYOUT_KEY);
  if (stored === null) return undefined;
  const id = RENAMED_LAYOUTS[stored] ?? stored;
  return createShellLayouts().get(id) ? id : undefined;
}

/** The shell's window manager: kernl's own, starting in the remembered layout or stacked, and remembering the next choice. */
export function createShellWindowManager(storage: StorageLike): WindowManager {
  return createWindowManager({
    layouts: createShellLayouts(),
    layout: rememberedLayout(storage) ?? DEFAULT_SHELL_LAYOUT,
    windowSize: DEFAULT_WINDOW_SIZE,
    onLayout: (id) => storage.setItem(LAYOUT_KEY, id),
  });
}

/** Where the applet's frame sits: the window's rectangle, under its title bar. */
export function frameRect(rect: Rect): Rect {
  return { x: rect.x, y: rect.y + TITLE_BAR_HEIGHT, w: rect.w, h: Math.max(0, rect.h - TITLE_BAR_HEIGHT) };
}

/** The layout the bar's control switches to next: the one after the current, wrapping to the first. */
export function layoutAfter(choices: readonly LayoutChoice[], currentId: string): LayoutChoice | undefined {
  const index = choices.findIndex((choice) => choice.id === currentId);
  return choices[(index + 1) % Math.max(choices.length, 1)];
}

/**
 * The shell-drawn window Escape closes: the one the person is working in, or else the one in
 * front. A minimised window is left alone; closing what nobody can see would lose it unasked.
 */
export function panelToClose<T extends ManagedWindow>(panels: readonly T[]): T | undefined {
  const shown = panels.filter((panel) => !panel.minimised);
  return shown.find((panel) => panel.focused) ?? shown.reduce<T | undefined>((front, panel) => (front && front.z > panel.z ? front : panel), undefined);
}
