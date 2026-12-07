export const WINDOW_IPC = {
  minimize: 'window:minimize',
  maximizeToggle: 'window:maximizeToggle',
  close: 'window:close',
  isMaximized: 'window:isMaximized',
  /** Home is a small centred window (CapCut's launcher); the editor is
   * maximised. The renderer switches as the Home screen opens/closes. */
  setMode: 'window:setMode',
  maximizedChanged: 'window:maximizedChanged',
  /** The Gemini Router in a window of its own, dragged out of the editor. */
  routerOpen: 'window:routerOpen',
  /** Dragged out: the window follows the mouse (grab offset dx, dy) until routerDrop. */
  routerFollow: 'window:routerFollow',
  routerDrop: 'window:routerDrop',
  /** Dragged out: a pointer move in the editor, so the window takes the next step after the mouse at once. */
  routerMove: 'window:routerMove',
  /** Made ready and hidden while the Router floats in the editor, so dragging it out only has to show it. */
  routerPrepare: 'window:routerPrepare',
  /** The one made ready and never brought out: closed. */
  routerDiscard: 'window:routerDiscard',
  /** Brings it forward if it is open; answers whether it was. */
  routerFocus: 'window:routerFocus',
  routerClose: 'window:routerClose'
} as const

/** Where the Router window goes, in screen points. */
export interface RouterWindowBox {
  x: number
  y: number
  w: number
  h: number
}
