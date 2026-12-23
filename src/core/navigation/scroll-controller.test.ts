import { describe, it, expect, beforeEach } from 'vitest';
import { ScrollController, isWheelClick } from './scroll-controller';
import { ReaderState } from '../state/reader-state';

/** Deltas of a trackpad swipe at 60 Hz: fingers speed up, leave, and momentum dies away. */
function swipe(peak = 90, contact = [2, 9, 26, 55, 80]): number[] {
  const deltas = contact.map((d) => (d / 80) * peak);
  for (let v = peak; v > 0.6; v *= 0.95) deltas.push(Math.max(1, Math.round(v)));
  return deltas;
}

describe('ScrollController', () => {
  let state: ReaderState;
  let controller: ScrollController;
  let now: number;

  beforeEach(() => {
    state = new ReaderState(Array.from({ length: 30 }, (_, i) => `Page ${i + 1}`));
    controller = new ScrollController(state);
    now = 1000;
  });

  const page = () => state.getCurrentIndex();
  const send = (deltas: number[], step = 16, scrollWithin?: (d: number) => boolean) => {
    for (const delta of deltas) {
      now += step;
      controller.handleWheel(delta, { time: now, scrollWithin });
    }
  };
  const notch = (delta: number, after = 200, scrollWithin?: (d: number) => boolean) => {
    now += after;
    controller.handleWheel(delta, { notch: true, time: now, scrollWithin });
  };

  it('consumes every wheel event', () => {
    for (const delta of [10, -10, 0, -0]) expect(controller.handleWheel(delta)).toBe(true);
    expect(page()).toBe(0);
  });

  describe('trackpad', () => {
    it.each([30, 60, 90, 150, 300, 600])('turns one page per swipe (peak %i)', (peak) => {
      send(swipe(peak));
      expect(page()).toBe(1);
    });

    it('turns one page back per upward swipe', () => {
      state.goTo(5);
      send(swipe().map((d) => -d));
      expect(page()).toBe(4);
    });

    it('stays at one page when the speed is uneven', () => {
      const uneven = swipe(100).map((d, i) => Math.max(1, d * [1, 1.35, 0.7, 1.1, 0.85][i % 5]));
      send(uneven);
      expect(page()).toBe(1);
    });

    it('stays at one page when events are handled late and arrive merged', () => {
      const deltas = swipe(100);
      send(deltas.slice(0, 12));
      const merged = deltas.slice(12, 19).reduce((sum, d) => sum + d, 0);
      send([merged], 16 * 7);
      send(deltas.slice(19));
      expect(page()).toBe(1);
    });

    it('stays at one page when the fingers slow down just before leaving', () => {
      send([5, 40, 120, 20, 10, 90, 86, 82]);
      for (let v = 78; v > 1; v *= 0.95) send([v]);
      expect(page()).toBe(1);
    });

    it('turns a page for each swipe after a pause', () => {
      for (let i = 1; i <= 4; i++) {
        send(swipe());
        now += 200;
        expect(page()).toBe(i);
      }
    });

    it('turns a page for a new swipe that cuts into the momentum of the last one', () => {
      send(swipe().slice(0, 25));
      expect(page()).toBe(1);
      send(swipe().slice(0, 25));
      expect(page()).toBe(2);
      send(swipe());
      expect(page()).toBe(3);
    });

    it('turns back at once when the direction changes', () => {
      state.goTo(5);
      send(swipe().slice(0, 12));
      expect(page()).toBe(6);
      send([-10, -30, -40]);
      expect(page()).toBe(5);
    });

    it('ignores a small movement, and does not add up movements far apart', () => {
      send([10, 20]);
      now += 200;
      send([15, 20]);
      expect(page()).toBe(0);
    });

    it('turns the page on a slow, steady movement', () => {
      send(Array(10).fill(8));
      expect(page()).toBe(1);
    });
  });

  describe('mouse wheel', () => {
    it('turns one page per click, however far a click scrolls', () => {
      notch(100);
      expect(page()).toBe(1);
      notch(400);
      expect(page()).toBe(2);
      notch(-100);
      expect(page()).toBe(1);
    });

    it('follows quick clicks, but not two events of the same click', () => {
      notch(100);
      notch(100, 100);
      expect(page()).toBe(2);
      notch(100, 10);
      expect(page()).toBe(2);
    });
  });

  describe('pages taller than the screen', () => {
    /** A page with `left` px still below the fold. */
    const tallPage = (left: number) => {
      const scrolled: number[] = [];
      return {
        scrolled,
        scrollWithin: (delta: number) => {
          if (left <= 0) return false;
          left -= delta;
          scrolled.push(delta);
          return true;
        },
      };
    };

    it('scrolls the page, and turns it only with the next swipe', () => {
      const tall = tallPage(300);
      send(swipe(), 16, tall.scrollWithin);
      expect(tall.scrolled.length).toBeGreaterThan(3);
      expect(page()).toBe(0);
      now += 200;
      send(swipe(), 16, tall.scrollWithin);
      expect(page()).toBe(1);
    });

    it('does not scroll the new page with what is left of the swipe', () => {
      send(swipe().slice(0, 6));
      expect(page()).toBe(1);
      const next = tallPage(500);
      send(swipe().slice(6), 16, next.scrollWithin);
      expect(next.scrolled).toEqual([]);
      expect(page()).toBe(1);
    });

    it('stops at the end of the page while the wheel is spinning', () => {
      const tall = tallPage(200);
      for (let i = 0; i < 4; i++) notch(100, 50, tall.scrollWithin);
      expect(page()).toBe(0);
      notch(100, 200, tall.scrollWithin);
      expect(page()).toBe(1);
    });
  });

  describe('edges of the article', () => {
    it('stays on the first page', () => {
      send(swipe().map((d) => -d));
      notch(-100);
      expect(page()).toBe(0);
    });

    it('completes after the last page', () => {
      state.goTo(29);
      let completed = false;
      state.subscribe((_index, _text, _remaining, isCompleted) => {
        completed = isCompleted;
      });
      send(swipe());
      expect(completed).toBe(true);
    });

    it('copes with an article without pages', () => {
      const empty = new ScrollController(new ReaderState([]));
      expect(() => {
        empty.handleWheel(100, { notch: true });
        empty.handleWheel(-100);
        empty.destroy();
        empty.destroy();
      }).not.toThrow();
    });
  });

  it('continues from where the reader was taken by other means', () => {
    send(swipe());
    state.goTo(9);
    now += 200;
    send(swipe());
    expect(page()).toBe(10);
    state.setParagraphs(['New 1', 'New 2', 'New 3']);
    now += 200;
    send(swipe());
    expect(page()).toBe(1);
  });
});

describe('isWheelClick', () => {
  const wheel = (deltaY: number, wheelDeltaY: number) =>
    ({ deltaY, wheelDeltaY }) as unknown as WheelEvent;

  it('tells mouse wheels from trackpads on macOS', () => {
    for (const lines of [6554, 13107, 98304.0 + 1]) {
      expect(isWheelClick(wheel((lines / 65536) * 40, 0), true)).toBe(true);
    }
    for (const px of [1, -4, 40, 120]) expect(isWheelClick(wheel(px, px * -3), true)).toBe(false);
    // Whole trackpad pixels in a page zoomed to 110%
    expect(isWheelClick(wheel(7 / 1.1, -21), true)).toBe(false);
  });

  it('tells mouse wheels from trackpads elsewhere', () => {
    expect(isWheelClick(wheel(100, -120), false)).toBe(true);
    expect(isWheelClick(wheel(-66.67, 240), false)).toBe(true);
    expect(isWheelClick(wheel(13.3, -16), false)).toBe(false);
    expect(isWheelClick(wheel(100, 0), false)).toBe(false);
  });
});
