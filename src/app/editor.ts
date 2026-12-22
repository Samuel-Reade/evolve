import { PAGE, Sketch, type Point } from '../editor/sketch.ts';
import { cleanName } from '../share/link.ts';
import type { Blueprint } from '../sim/blueprint.ts';
import { CARD } from './paper/card.ts';
import { Puppet } from './paper/puppet.ts';
import { prepare } from './paper/scene.ts';

type Tool = 'bone' | 'muscle' | 'move' | 'head' | 'erase';

const HINTS: Record<Tool, string> = {
  bone: 'Drag to draw a bone. It joins whatever it touches. Legs should reach the ground.',
  muscle: 'Drag from one bone to another to stretch a muscle between them.',
  move: 'Drag a joint to move it.',
  head: 'Tap the joint to keep off the ground. Tap it again for no head.',
  erase: 'Tap whatever you want to rub out.',
};

/** How close counts as touching, in CSS pixels. Fingers get more room than a mouse. */
const REACH = { mouse: 14, touch: 26 };

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** The drawing screen: turns pointer drags into changes to a Sketch, and draws it. */
export class Editor {
  private readonly panel = $('editor');
  private readonly canvas = $<HTMLCanvasElement>('page');
  private readonly hint = $('hint');
  private readonly verdict = $('verdict');
  private readonly nameBox = $<HTMLInputElement>('name');
  private readonly undoButton = $<HTMLButtonElement>('undo');
  private readonly doneButton = $<HTMLButtonElement>('done');
  private readonly sketch = new Sketch();
  /** The drawing as cut card; made afresh whenever the drawing changes. */
  private puppet: Puppet | null = null;
  private tool: Tool = 'bone';
  /** The drag in progress: where it began, where it is, and the joint it moves, if any. */
  private drag: { from: Point; to: Point; reach: number; joint: number } | null = null;
  private readonly onDone: (bp: Blueprint) => void;

  /** Why the last stroke came to nothing, until the next one. */
  private refusal: string | null = null;

  constructor(onDone: (bp: Blueprint) => void, onCancel: () => void) {
    this.onDone = onDone;
    for (const button of this.panel.querySelectorAll<HTMLButtonElement>('[data-tool]')) {
      button.onclick = () => this.choose(button.dataset.tool as Tool);
    }
    this.undoButton.onclick = () => this.change(() => this.sketch.undo());
    $('clear').onclick = () => {
      this.nameBox.value = '';
      this.change(() => this.sketch.load(null));
    };
    $('cancel').onclick = onCancel;
    this.doneButton.onclick = () => this.finish();
    this.canvas.onpointerdown = (e) => this.press(e);
    this.canvas.onpointermove = (e) => this.pull(e);
    this.canvas.onpointerup = () => this.release();
    this.canvas.onpointercancel = () => {
      if (this.tool === 'move') return this.release();
      this.drag = null;
      this.draw();
    };
    new ResizeObserver(() => this.draw()).observe(this.canvas);
  }

  /** Start from a creature, or from a blank page. */
  open(bp: Blueprint | null): void {
    this.panel.hidden = false;
    this.nameBox.value = bp?.name ?? '';
    this.sketch.load(bp);
    this.choose('bone');
  }

  close(): void {
    this.panel.hidden = true;
    this.drag = null;
  }

  private finish(): void {
    if (this.sketch.problem === null) this.onDone(this.sketch.toBlueprint(cleanName(this.nameBox.value)));
  }

  private choose(tool: Tool): void {
    this.tool = tool;
    this.refusal = null;
    for (const button of this.panel.querySelectorAll<HTMLButtonElement>('[data-tool]')) {
      button.setAttribute('aria-pressed', String(button.dataset.tool === tool));
    }
    this.refresh();
  }

  private change(edit: () => string | null | void): void {
    this.refusal = edit() ?? null;
    this.refresh();
  }

  private refresh(): void {
    const { problem, loose } = this.sketch;
    this.puppet = null;
    this.undoButton.disabled = !this.sketch.canUndo;
    this.doneButton.disabled = problem !== null;
    this.hint.textContent = HINTS[this.tool];
    this.verdict.textContent =
      this.refusal ??
      (loose.length > 0 ? 'The part ringed in red is loose. Draw a bone to it, or move it until it touches.' : problem) ??
      'Ready to learn!';
    this.draw();
  }

  /** Pixels per metre, and where x = 0, y = 0 falls. */
  private get view(): { scale: number; x: number; y: number } {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const margin = 28;
    const scale = Math.max(1, Math.min((w - 2 * margin) / (PAGE.right - PAGE.left), (h - 2 * margin) / PAGE.top));
    return { scale, x: w / 2, y: h - margin };
  }

  private locate(e: PointerEvent): Point {
    const box = this.canvas.getBoundingClientRect();
    const { scale, x, y } = this.view;
    return { x: (e.clientX - box.left - x) / scale, y: (y - (e.clientY - box.top)) / scale };
  }

  private press(e: PointerEvent): void {
    if (!e.isPrimary || e.button !== 0) return;
    const at = this.locate(e);
    const reach = (e.pointerType === 'mouse' ? REACH.mouse : REACH.touch) / this.view.scale;
    const { sketch } = this;
    if (this.tool === 'erase') {
      const part = sketch.find(at, reach);
      if (part) this.change(() => sketch.erase(part));
      return;
    }
    const joint = sketch.findJoint(at, reach);
    if (this.tool === 'head') {
      if (joint >= 0) this.change(() => sketch.toggleHead(joint));
      return;
    }
    if (this.tool === 'move') {
      if (joint < 0) return;
      sketch.beginMove();
    }
    this.canvas.setPointerCapture(e.pointerId);
    this.drag = { from: at, to: at, reach, joint };
    this.draw();
  }

  private pull(e: PointerEvent): void {
    if (!this.drag || !e.isPrimary) return;
    this.drag.to = this.locate(e);
    if (this.tool === 'move') {
      this.sketch.moveJoint(this.drag.joint, this.drag.to);
      this.puppet = null;
    }
    this.draw();
  }

  private release(): void {
    const { drag, sketch } = this;
    if (!drag) return;
    this.drag = null;
    this.change(() => {
      if (this.tool === 'bone') return sketch.addBone(drag.from, drag.to, drag.reach);
      if (this.tool === 'muscle') return sketch.addMuscle(drag.from, drag.to, drag.reach);
      sketch.endMove(drag.joint);
      return null;
    });
  }

  private draw(): void {
    if (this.panel.hidden) return;
    const ctx = prepare(this.canvas);
    const { sketch, drag, tool } = this;
    const { scale, x, y } = this.view;
    const px = (p: Point) => [x + p.x * scale, y - p.y * scale] as const;
    const line = (a: Point, b: Point) => {
      ctx.beginPath();
      ctx.moveTo(...px(a));
      ctx.lineTo(...px(b));
      ctx.stroke();
    };

    const ring = (at: Point, radius: number, width: number, colour: string) => {
      ctx.strokeStyle = colour;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.arc(...px(at), radius, 0, 2 * Math.PI);
      ctx.stroke();
    };

    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgb(59 134 201 / 0.2)';
    ctx.lineWidth = 1;
    for (let i = -7; i <= 7; i++) line({ x: i * 0.2, y: 0 }, { x: i * 0.2, y: PAGE.top });
    for (let i = 1; i <= 10; i++) line({ x: PAGE.left, y: i * 0.2 }, { x: PAGE.right, y: i * 0.2 });
    ctx.strokeStyle = CARD.moss;
    ctx.lineWidth = 5;
    line({ x: PAGE.left, y: 0 }, { x: PAGE.right, y: 0 });

    if (sketch.bones.length > 0) {
      this.puppet ??= new Puppet(sketch.toBlueprint(this.nameBox.value));
      const { joints } = sketch;
      this.puppet.draw(ctx, {
        scale,
        joint: (j) => [joints[j]!.x, joints[j]!.y],
        toX: (at) => x + at * scale,
        toY: (at) => y - at * scale,
      });
      // Rings to aim at, since a joint is where most strokes begin.
      const loose = new Set(drag ? [] : sketch.loose);
      for (const [i, j] of joints.entries()) {
        if (i === sketch.head && !loose.has(i)) continue; // the eye is target enough
        if (loose.has(i)) {
          ring(j, 14, 8, CARD.white);
          ring(j, 14, 4, CARD.tomato);
        } else ring(j, 8, 1.5, CARD.pencil);
      }
    }

    if (!drag || tool === 'move') return;
    // A pencil line until it is let go, then card. Yellow rings show what it will join.
    let { from, to } = drag;
    const joins: Point[] = [];
    if (tool === 'bone') {
      const plan = sketch.planBone(from, to, drag.reach);
      if (typeof plan !== 'string') {
        [from, to] = [plan.start.spot, plan.end.spot];
        joins.push(...[plan.start, plan.end].flatMap((l) => (l.joint >= 0 || l.bone >= 0 ? [l.spot] : [])));
      }
    } else {
      const [p, q] = [from, to].map((at) => sketch.findAnchor(at, drag.reach)) as [number, number];
      if (p >= 0) joins.push((from = sketch.middle(p)));
      if (q >= 0 && q !== p) joins.push((to = sketch.middle(q)));
    }
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 3;
    ctx.strokeStyle = tool === 'muscle' ? CARD.thread : CARD.pencil;
    line(from, to);
    ctx.globalAlpha = 1;
    for (const at of joins) {
      ring(at, 12, 6, CARD.pencil);
      ring(at, 12, 3.5, CARD.sun);
    }
  }
}
