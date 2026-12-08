import { GestureRecognizer, type GestureEvent } from './gestures';

/** Element-relative CSS px. alt is the Pencil altitude in radians when the device reports it. */
export interface Sample {
  x: number;
  y: number;
  p: number;
  t: number;
  alt?: number;
}

export interface RouterHandlers {
  strokeStart(s: Sample, e: PointerEvent): void;
  strokeMove(s: Sample[]): void;
  strokeEnd(): void;
  strokeCancel(): void;
  gesture(ev: GestureEvent): void;
  /** A Pencil hovering above the screen (iPad Pro), or null when it leaves or touches down. */
  hover?(s: Sample | null): void;
}

type AltitudeEvent = PointerEvent & { altitudeAngle?: number };

/** Touches this soon after pen activity are the drawing hand landing, not a gesture. */
export const PALM_GUARD_MS = 600;
/** Contacts wider or taller than this (CSS px) are a palm or the side of a hand. */
export const PALM_CONTACT_PX = 30;

/**
 * Decides what every pointer is for. Pen and mouse draw. While a pen is down every touch is ignored
 * (palm rejection). Touch draws only when finger drawing is on and it's the only finger; otherwise
 * touches feed the gesture recogniser.
 */
export class PointerRouter {
  private drawingId: number | null = null;
  private drawingType: string | null = null;
  private penDown = false;
  private lastPenT = -Infinity;
  private ignored = new Set<number>();
  private gestures = new GestureRecognizer();
  private rect = { left: 0, top: 0 };
  private readonly listeners: [string, (e: PointerEvent) => void][];

  constructor(
    private el: HTMLElement,
    private h: RouterHandlers,
    private opts: { drawWithFinger: () => boolean; now?: () => number },
  ) {
    this.listeners = [
      ['pointerdown', this.onDown],
      ['pointermove', this.onMove],
      ['pointerup', this.onUp],
      ['pointercancel', this.onCancel],
      ['pointerleave', this.onLeave],
    ];
    for (const [type, fn] of this.listeners) el.addEventListener(type, fn as EventListener);
  }

  private now(): number {
    return this.opts.now ? this.opts.now() : performance.now();
  }

  private isPalm(e: PointerEvent): boolean {
    if (this.penDown || this.now() - this.lastPenT < PALM_GUARD_MS) return true;
    return (e.width || 0) > PALM_CONTACT_PX || (e.height || 0) > PALM_CONTACT_PX;
  }

  /**
   * Forget every pointer. Called when the page is hidden: iPadOS can swallow the pointerup of a
   * stroke in progress, which would otherwise leave the router believing the pen is still down.
   */
  reset(): void {
    if (this.drawingId !== null) {
      this.drawingId = this.drawingType = null;
      this.h.strokeCancel();
    }
    this.penDown = false;
    for (const id of this.gestures.ids()) this.gestures.cancel(id);
    this.ignored.clear();
  }

  destroy(): void {
    for (const [type, fn] of this.listeners) this.el.removeEventListener(type, fn as EventListener);
  }

  private sample(e: PointerEvent): Sample {
    const alt = (e as AltitudeEvent).altitudeAngle;
    let p = e.pressure;
    if (e.pointerType !== 'pen' || p <= 0) p = 0.5;
    const s: Sample = { x: e.clientX - this.rect.left, y: e.clientY - this.rect.top, p, t: e.timeStamp };
    if (e.pointerType === 'pen' && typeof alt === 'number') s.alt = alt;
    return s;
  }

  private startDrawing(e: PointerEvent): void {
    const r = this.el.getBoundingClientRect();
    this.rect = { left: r.left, top: r.top };
    this.drawingId = e.pointerId;
    this.drawingType = e.pointerType;
    try {
      this.el.setPointerCapture(e.pointerId);
    } catch {
      /* not supported for synthetic events */
    }
    this.h.strokeStart(this.sample(e), e);
  }

  private emit(events: GestureEvent[]): void {
    for (const ev of events) this.h.gesture(ev);
  }

  private onDown = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') {
      if (this.isPalm(e)) {
        this.ignored.add(e.pointerId);
        return;
      }
      if (this.drawingType === 'touch') {
        // a second finger: the "stroke" was the start of a gesture
        const first = this.drawingId!;
        this.drawingId = this.drawingType = null;
        this.h.strokeCancel();
        this.gestures.down(first, e.clientX, e.clientY, e.timeStamp);
      }
      if (this.drawingId === null && this.gestures.active === 0 && this.opts.drawWithFinger()) {
        this.startDrawing(e);
        return;
      }
      this.gestures.down(e.pointerId, e.clientX, e.clientY, e.timeStamp);
      return;
    }
    if (e.button > 0 && e.pointerType === 'mouse') return;
    if (this.drawingId !== null) return;
    if (e.pointerType === 'pen') {
      this.h.hover?.(null);
      this.penDown = true;
      this.lastPenT = this.now();
      for (const id of this.gestures.ids()) {
        this.gestures.cancel(id);
        this.ignored.add(id);
      }
    }
    e.preventDefault();
    this.startDrawing(e);
  };

  private onMove = (e: PointerEvent): void => {
    if (e.pointerType === 'pen') this.lastPenT = this.now();
    if (e.pointerType === 'pen' && e.buttons === 0 && this.drawingId === null) {
      const r = this.el.getBoundingClientRect();
      this.rect = { left: r.left, top: r.top };
      this.h.hover?.(this.sample(e));
      return;
    }
    if (e.pointerId === this.drawingId) {
      const coalesced = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
      const events = coalesced.length ? coalesced : [e];
      this.h.strokeMove(events.map((ev) => this.sample(ev)));
      return;
    }
    if (e.pointerType === 'touch' && !this.ignored.has(e.pointerId)) {
      this.emit(this.gestures.move(e.pointerId, e.clientX, e.clientY, e.timeStamp));
    }
  };

  private onUp = (e: PointerEvent): void => {
    if (e.pointerId === this.drawingId) {
      this.finishDrawing();
      this.h.strokeEnd();
      return;
    }
    if (e.pointerType === 'touch') {
      if (this.ignored.delete(e.pointerId)) return;
      this.emit(this.gestures.up(e.pointerId, e.timeStamp));
    }
  };

  private onCancel = (e: PointerEvent): void => {
    if (e.pointerId === this.drawingId) {
      this.finishDrawing();
      this.h.strokeCancel();
      return;
    }
    if (e.pointerType === 'touch') {
      if (this.ignored.delete(e.pointerId)) return;
      this.gestures.cancel(e.pointerId);
    }
  };

  private onLeave = (e: PointerEvent): void => {
    if (e.pointerType === 'pen' && e.pointerId !== this.drawingId) this.h.hover?.(null);
  };

  private finishDrawing(): void {
    if (this.drawingType === 'pen') {
      this.penDown = false;
      this.lastPenT = this.now();
    }
    this.drawingId = this.drawingType = null;
  }
}
