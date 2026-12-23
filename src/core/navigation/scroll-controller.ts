import { ReaderState } from '../state/reader-state';

export interface WheelInput {
  /** One click of a mouse wheel, as opposed to the stream of small steps from a trackpad */
  notch?: boolean;
  /** When the event happened, in ms. Events can be handled late, so prefer event.timeStamp. */
  time?: number;
  /** Scrolls inside the current page; returns false when there is nothing left to scroll */
  scrollWithin?: (deltaY: number) => boolean;
}

/** What the gesture in progress is being used for. It keeps that use until it ends. */
type GestureUse = 'undecided' | 'scrolling' | 'spent';

/**
 * Turns wheel events into page turns: one swipe or one wheel click, one page.
 *
 * A trackpad swipe goes on sending events for up to a second after the fingers have left
 * (momentum). Those must neither turn more pages nor scroll the page just arrived at, so a
 * swipe is spent once it has turned a page. The next one starts after a pause, in the other
 * direction, or when the speed picks up again: momentum only ever slows down.
 */
export class ScrollController {
  private readonly state: ReaderState;

  /** Movement needed before a swipe turns the page, so a resting finger does not */
  private static readonly TURN_DISTANCE = 50;
  /** A pause this long ends the gesture */
  private static readonly GESTURE_GAP = 150;
  /** Wheel clicks closer together than this count as one */
  private static readonly NOTCH_INTERVAL = 80;
  /** A swipe is not followed by another one sooner than this */
  private static readonly MIN_SWIPE_INTERVAL = 200;

  private use: GestureUse = 'undecided';
  private direction = 0;
  private distance = 0;
  private usedAt = -Infinity;
  private lastEventAt = -Infinity;
  private lastTurnAt = -Infinity;
  private lastScrollAt = -Infinity;

  // Speed in px per frame, averaged over the last few events: single ones are noisy
  private recentSpeeds: number[] = [];
  private speed = 0;
  private fastest = 0;
  private slowest = 0; // since the fastest

  constructor(state: ReaderState) {
    this.state = state;
  }

  /** Always returns true: the reader consumes every wheel event. */
  public handleWheel(deltaY: number, input: WheelInput = {}): boolean {
    if (!deltaY) return true;
    const { notch = false, time = Date.now(), scrollWithin } = input;
    const direction = Math.sign(deltaY);

    if (notch) this.handleNotch(deltaY, direction, time, scrollWithin);
    else this.handleSwipe(deltaY, direction, time, scrollWithin);
    return true;
  }

  private handleNotch(
    deltaY: number,
    direction: number,
    time: number,
    scrollWithin?: (deltaY: number) => boolean
  ): void {
    if (scrollWithin?.(deltaY)) {
      this.lastScrollAt = time;
      return;
    }
    // Reaching the end of a tall page while spinning the wheel stops there first
    if (time - this.lastScrollAt < ScrollController.GESTURE_GAP) return;
    if (time - this.lastTurnAt < ScrollController.NOTCH_INTERVAL) return;
    this.turnPage(direction, time);
  }

  private handleSwipe(
    deltaY: number,
    direction: number,
    time: number,
    scrollWithin?: (deltaY: number) => boolean
  ): void {
    const gap = time - this.lastEventAt;
    this.lastEventAt = time;
    const paused = gap > ScrollController.GESTURE_GAP;
    if (paused || direction !== this.direction) this.startGesture(direction);

    const previousSpeed = this.speed;
    this.measureSpeed(Math.abs(deltaY), paused ? 16 : gap);
    if (this.use !== 'undecided' && this.isNewPush(previousSpeed, time)) {
      this.startGesture(direction);
      this.measureSpeed(Math.abs(deltaY), gap);
    }
    this.trackSlowdown();

    if (this.use === 'spent') return;
    if (scrollWithin?.(deltaY)) {
      if (this.use === 'undecided') this.usedAt = time;
      this.use = 'scrolling';
      return;
    }
    // Came to the end of a tall page: turning it takes a new swipe
    if (this.use === 'scrolling') return;

    this.distance += Math.abs(deltaY);
    if (this.distance < ScrollController.TURN_DISTANCE) return;
    this.use = 'spent';
    this.usedAt = time;
    this.turnPage(direction, time);
  }

  private startGesture(direction: number): void {
    this.use = 'undecided';
    this.direction = direction;
    this.distance = 0;
    this.recentSpeeds = [];
    this.speed = 0;
    this.fastest = 0;
    this.slowest = 0;
  }

  /** Speed rather than distance: a late event carries the distance of all it stands for. */
  private measureSpeed(distance: number, gap: number): void {
    this.recentSpeeds.push((distance / Math.max(gap, 8)) * 16);
    if (this.recentSpeeds.length > 3) this.recentSpeeds.shift();
    this.speed = this.recentSpeeds.reduce((sum, v) => sum + v, 0) / this.recentSpeeds.length;
  }

  private trackSlowdown(): void {
    if (this.speed >= this.fastest) {
      this.fastest = this.speed;
      this.slowest = this.speed;
    } else {
      this.slowest = Math.min(this.slowest, this.speed);
    }
  }

  private isNewPush(previousSpeed: number, time: number): boolean {
    return (
      time - this.usedAt >= ScrollController.MIN_SWIPE_INTERVAL &&
      this.speed > previousSpeed &&
      this.speed > this.slowest * 1.6 + 8
    );
  }

  private turnPage(direction: number, time: number): void {
    this.lastTurnAt = time;
    if (direction > 0) this.state.next();
    else this.state.prev();
  }

  public destroy(): void {
    this.startGesture(0);
  }
}

/**
 * Whether a wheel event is one click of a mouse wheel. Browsers do not say, but the
 * numbers differ: a click moves the legacy wheelDelta by whole multiples of 120. macOS
 * scales clicks by speed instead, which leaves fractions; its trackpads send whole pixels.
 */
export function isWheelClick(e: WheelEvent, isMac = navigator.userAgent.includes('Mac')): boolean {
  if (isMac) {
    const step = 40 / 65536; // px per unit of the system's fixed-point line count
    const units = Math.abs(e.deltaY) / step;
    return !Number.isInteger(e.deltaY) && Math.abs(units - Math.round(units)) < 1e-6;
  }
  const legacyDelta = (e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY;
  return !!legacyDelta && legacyDelta % 120 === 0;
}
