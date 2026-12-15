import { Animated, Easing, PanResponder, type PanResponderInstance } from 'react-native';

import type { HapticKind } from '@/motion';
import type { NodeEntry } from '@/lib/nodes';

/**
 * Gesture state that must not cause renders lives in these small classes:
 * components create one instance with useState(() => new …) and hand it the
 * latest callbacks in an effect.
 */

/** Which home screen gestures may run right now. */
export class TouchGate {
  /** A finger is on the balance: sideways there switches wallets, not the menu. */
  balance = false;
  /** Blocks are being arranged: no menu swipe. */
  editing = false;
  setBalance(on: boolean) {
    this.balance = on;
  }
  setEditing(on: boolean) {
    this.editing = on;
  }
}

/** Swipe right anywhere on the home screen opens the menu, swipe left closes it. */
export function createMenuSwipe(gate: TouchGate, setMenu: (open: boolean) => void): PanResponderInstance {
  return PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, g) =>
      !gate.balance && !gate.editing && Math.abs(g.dx) > 18 && Math.abs(g.dy) < 12,
    onPanResponderRelease: (_, g) => {
      if (g.dx > 50) setMenu(true);
      else if (g.dx < -50) setMenu(false);
    },
  });
}

/* ------------------------------------------------------------------ */
/* Wallet switch: swipe the balance, hold, release                     */
/* ------------------------------------------------------------------ */

type SwitchConfig = {
  nodes: NodeEntry[];
  activeId: string | null;
  onSwitch: (id: string) => void;
  haptic: (kind: HapticKind) => void;
  motion: boolean;
  holdMs: number;
  armDx: number;
};

export type SwitchUi = { target: NodeEntry | null; ready: boolean; forward: boolean };

export class WalletSwitcher {
  readonly x = new Animated.Value(0);
  readonly progress = new Animated.Value(0);
  readonly responder: PanResponderInstance;
  private config: SwitchConfig | null = null;
  private target: NodeEntry | null = null;
  private ready = false;
  private hold: Animated.CompositeAnimation | null = null;

  constructor(private readonly show: (ui: SwitchUi) => void) {
    this.responder = PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) =>
        (this.config?.nodes.length ?? 0) > 1 && Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => this.move(g.dx),
      onPanResponderRelease: () => this.end(true),
      onPanResponderTerminate: () => this.end(false),
    });
  }

  configure(config: SwitchConfig) {
    this.config = config;
  }

  private neighbour(dir: 1 | -1): NodeEntry | null {
    const list = this.config?.nodes ?? [];
    if (list.length < 2) return null;
    const index = Math.max(0, list.findIndex((n) => n.id === this.config?.activeId));
    return list[(index + dir + list.length) % list.length];
  }

  private disarm() {
    this.hold?.stop();
    this.hold = null;
    this.progress.setValue(0);
    this.target = null;
    this.ready = false;
    this.show({ target: null, ready: false, forward: true });
  }

  private arm(next: NodeEntry, forward: boolean) {
    this.disarm();
    this.target = next;
    this.show({ target: next, ready: false, forward });
    this.config?.haptic('tap');
    this.hold = Animated.timing(this.progress, {
      toValue: 1,
      duration: this.config?.holdMs ?? 1000,
      easing: Easing.linear,
      useNativeDriver: false,
    });
    this.hold.start(({ finished }) => {
      if (!finished || this.target !== next) return;
      this.ready = true;
      this.show({ target: next, ready: true, forward });
      this.config?.haptic('heavy');
    });
  }

  private move(dx: number) {
    // Follows the finger with resistance.
    this.x.setValue(Math.max(-90, Math.min(90, dx * 0.4)));
    if (Math.abs(dx) < (this.config?.armDx ?? 56)) {
      if (this.target) this.disarm();
      return;
    }
    const forward = dx < 0;
    const next = this.neighbour(forward ? 1 : -1);
    if (next && next.id !== this.target?.id) this.arm(next, forward);
  }

  private end(commit: boolean) {
    const next = this.target;
    const go = commit && this.ready && next;
    this.disarm();
    Animated.spring(this.x, {
      toValue: 0,
      useNativeDriver: true,
      speed: 18,
      bounciness: this.config?.motion ? 6 : 0,
    }).start();
    if (go) this.config?.onSwitch(next.id);
  }
}

/* ------------------------------------------------------------------ */
/* Reordering blocks                                                   */
/* ------------------------------------------------------------------ */

type ReorderConfig<K extends string> = {
  keys: K[];
  gap: number;
  motion: boolean;
  haptic: (kind: HapticKind) => void;
  onOrder: (keys: K[]) => void;
  onDragging?: (dragging: boolean) => void;
  setDrag: (key: K | null) => void;
};

export class Reorderer<K extends string> {
  readonly dragY = new Animated.Value(0);
  private readonly shifts = new Map<K, Animated.Value>();
  private readonly heights = new Map<K, number>();
  private readonly responders = new Map<K, PanResponderInstance>();
  private config: ReorderConfig<K> | null = null;
  private target = 0;

  configure(config: ReorderConfig<K>) {
    this.config = config;
  }

  setHeight(key: K, height: number) {
    this.heights.set(key, height);
  }

  shiftOf(key: K): Animated.Value {
    let value = this.shifts.get(key);
    if (!value) {
      value = new Animated.Value(0);
      this.shifts.set(key, value);
    }
    return value;
  }

  /** After a drop, once the new order is on screen. */
  reset() {
    this.dragY.setValue(0);
    this.shifts.forEach((v) => v.setValue(0));
  }

  responderFor(key: K): PanResponderInstance {
    let responder = this.responders.get(key);
    if (!responder) {
      responder = PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: () => this.grant(key),
        onPanResponderMove: (_, g) => this.move(key, g.dy),
        onPanResponderRelease: () => this.finish(key),
        onPanResponderTerminate: () => this.finish(key),
      });
      this.responders.set(key, responder);
    }
    return responder;
  }

  private keys(): K[] {
    return this.config?.keys ?? [];
  }

  private grant(key: K) {
    this.target = this.keys().indexOf(key);
    this.config?.setDrag(key);
    this.config?.onDragging?.(true);
    this.config?.haptic('tap');
  }

  /** Index the block would land on with its centre moved by dy. */
  private indexFor(key: K, dy: number): number {
    const list = this.keys();
    const gap = this.config?.gap ?? 0;
    const start = list.indexOf(key);
    let index = start;
    let room = Math.abs(dy);
    const step = dy > 0 ? 1 : -1;
    for (let i = start + step; i >= 0 && i < list.length; i += step) {
      const h = (this.heights.get(list[i]) ?? 0) + gap;
      if (room < h / 2) break;
      room -= h;
      index = i;
    }
    return index;
  }

  private move(key: K, dy: number) {
    this.dragY.setValue(dy);
    const to = this.indexFor(key, dy);
    if (to === this.target) return;
    this.target = to;
    this.config?.haptic('tap');
    const list = this.keys();
    const start = list.indexOf(key);
    const step = (this.heights.get(key) ?? 0) + (this.config?.gap ?? 0);
    list.forEach((other, i) => {
      if (other === key) return;
      const value = start < to && i > start && i <= to ? -step : start > to && i >= to && i < start ? step : 0;
      Animated.timing(this.shiftOf(other), {
        toValue: value,
        duration: this.config?.motion ? 160 : 0,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }).start();
    });
  }

  private finish(key: K) {
    const list = [...this.keys()];
    const start = list.indexOf(key);
    const to = this.target;
    this.config?.onDragging?.(false);
    if (start >= 0 && to !== start) {
      list.splice(start, 1);
      list.splice(to, 0, key);
      this.config?.onOrder(list);
    } else {
      this.reset();
    }
    this.config?.setDrag(null);
  }
}
