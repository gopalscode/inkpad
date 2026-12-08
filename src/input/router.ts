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
}

type AltitudeEvent = PointerEvent & { altitudeAngle?: number };

/**
 * Decides what every pointer is for. Pen and mouse draw. While a pen is down every touch is ignored
 * (palm rejection). Touch draws only when finger drawing is on and it's the only finger; otherwise
 * touches feed the gesture recogniser.
 */
export class PointerRouter {
  private drawingId: number | null = null;
  private drawingType: string | null = null;
  private penDown = false;
  private ignored = new Set<number>();
  private gestures = new GestureRecognizer();
  private rect = { left: 0, top: 0 };
  private readonly listeners: [string, (e: PointerEvent) => void][];

  constructor(
    private el: HTMLElement,
    private h: RouterHandlers,
    private opts: { drawWithFinger: () => boolean },
  ) {
    this.listeners = [
      ['pointerdown', this.onDown],
      ['pointermove', this.onMove],
      ['pointerup', this.onUp],
      ['pointercancel', this.onCancel],
    ];
    for (const [type, fn] of this.listeners) el.addEventListener(type, fn as EventListener);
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
      if (this.penDown) {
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
      this.penDown = true;
      for (const id of this.gestures.ids()) {
        this.gestures.cancel(id);
        this.ignored.add(id);
      }
    }
    e.preventDefault();
    this.startDrawing(e);
  };

  private onMove = (e: PointerEvent): void => {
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

  private finishDrawing(): void {
    if (this.drawingType === 'pen') this.penDown = false;
    this.drawingId = this.drawingType = null;
  }
}
