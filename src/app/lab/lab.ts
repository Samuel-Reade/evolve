import type { FamilyTree } from '../../evolve/pedigree.ts';
import { resultOf } from '../../evolve/trial.ts';
import type { Blueprint } from '../../sim/blueprint.ts';
import type { FrameMessage, LabReport } from '../protocol.ts';
import { brainHeight, describeCell, drawBrain, findCell, type Cell } from './brain.ts';
import { drawFamily, forebearAt } from './family.ts';
import { drawProgress } from './progress.ts';
import { Progress } from './results.ts';
import { timeAxis } from './time.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Rows in the table under the progress graph. */
const TABLE_ROWS = 10;

/** The panel behind "Look inside": a live brain, the progress so far, and the family tree. */
export class Lab {
  isOpen = false;
  private readonly brain = $<HTMLCanvasElement>('brain');
  private readonly chart = $<HTMLCanvasElement>('progress');
  private readonly family = $<HTMLCanvasElement>('family');
  private readonly slider = $<HTMLInputElement>('forebear');
  private readonly table = $('numbers');
  private pointedAt: Cell | null = null;
  private report: LabReport | null = null;
  private progress: Progress | null = null;
  /** The best pace anyone has watched in this world. */
  private seen = 0;
  /** Generation under the pointer, in either chart. */
  private hover: number | null = null;
  /** Id of whoever is on stage. */
  private shown = -1;
  private blueprint: Blueprint | null = null;
  private readonly onPick: (id: number) => void;

  constructor(onPick: (id: number) => void) {
    this.onPick = onPick;
    this.brain.onpointermove = this.brain.onpointerdown = (e) => {
      if (this.blueprint) this.pointedAt = findCell(this.blueprint, this.brain, e.offsetX, e.offsetY);
    };
    this.brain.onpointerleave = (e) => {
      if (e.pointerType === 'mouse') this.pointedAt = null; // a tapped cell stays lit
    };
    for (const canvas of [this.chart, this.family]) {
      canvas.onpointermove = canvas.onpointerdown = (e) => this.point(this.generationAt(canvas, e.offsetX));
      canvas.onpointerleave = () => this.point(null);
    }
    this.family.onclick = (e) => this.pick(this.generationAt(this.family, e.offsetX));
    this.slider.oninput = () => this.point(Number(this.slider.value));
    this.slider.onchange = () => {
      this.pick(Number(this.slider.value));
      this.point(null);
    };
    $('lab').querySelector('details')!.ontoggle = () => this.fillTable();
    new ResizeObserver(() => this.drawCharts()).observe($('lab'));
  }

  toggle(open: boolean): void {
    this.isOpen = open;
    $('lab').hidden = !open;
    $('show').classList.toggle('inside', open);
    if (open) $('split').scrollIntoView(); // on a phone, past the buttons
  }

  /** A new run: forget the last one. */
  begin(blueprint: Blueprint): void {
    this.blueprint = blueprint;
    this.report = this.progress = this.pointedAt = this.hover = null;
    this.seen = 0;
    this.shown = -1;
    this.brain.style.height = `${brainHeight(blueprint)}px`;
  }

  /** Who is on stage. */
  show(id: number): void {
    if (id === this.shown) return;
    this.shown = id;
    this.drawCharts();
  }

  receive(report: LabReport): void {
    this.report = report;
    this.refresh();
  }

  /** The best pace has been bettered on stage, or forgotten because the world changed. */
  see(pace: number): void {
    if (pace === this.seen) return;
    this.seen = pace;
    this.refresh();
  }

  private refresh(): void {
    if (!this.report) return;
    const { progress, worldChanges } = this.report;
    this.progress = new Progress(progress, this.seen, worldChanges.at(-1) ?? 0);
    this.slider.max = String(this.progress.now);
    this.drawCharts();
  }

  /** Called for every animation frame. */
  think(frame: FrameMessage): void {
    const { thought } = frame;
    const bp = this.blueprint;
    if (!this.isOpen || !thought || !bp) return;
    const joints = frame.joints.subarray(0, bp.joints.length * 2);
    drawBrain(this.brain, bp, thought, joints, this.pointedAt);
    write('cell', this.pointedAt ? describeCell(bp, this.pointedAt, thought) : 'Tap or point at a cell to see what it does.');
  }

  private generationAt(canvas: HTMLCanvasElement, x: number): number {
    return timeAxis(canvas.clientWidth, this.progress?.now ?? 0).toGeneration(x);
  }

  private point(generation: number | null): void {
    this.hover = generation;
    this.drawCharts();
  }

  private pick(generation: number): void {
    const tree = this.report?.tree;
    if (tree) this.onPick(tree.id[forebearAt(tree, generation)]!);
  }

  private drawCharts(): void {
    const { report, progress, hover } = this;
    if (!this.isOpen || !report || !progress) return;
    const events = [
      ...report.worldChanges.map((generation) => ({ generation, label: 'new world' })),
      ...report.restarts.map((generation) => ({ generation, label: 'newcomers' })),
    ];
    drawProgress(this.chart, progress, events, hover);
    drawFamily(this.family, report.tree, progress.now, this.shown, hover);
    this.slider.value = String(hover ?? report.tree.born[report.tree.id.indexOf(this.shown)] ?? 0);

    const row = hover === null ? progress.rows - 1 : progress.rowAt(hover);
    write('read-best', inWords(progress.best(row)));
    write('read-typical', inWords(progress.typical(row)));
    write('read-generation', String(progress.generation(row)));
    write('kin', hover === null ? introduce(report.tree, this.shown, this.seen) : pointOut(report.tree, forebearAt(report.tree, hover), this.seen));
    this.fillTable();
  }

  private fillTable(): void {
    const { progress, table } = this;
    if (!progress || !$('lab').querySelector('details')!.open) return;
    const rows = Math.min(TABLE_ROWS, progress.rows);
    table.replaceChildren(
      ...Array.from({ length: rows }, (_, i) => {
        const row = rows === 1 ? 0 : Math.round((i / (rows - 1)) * (progress.rows - 1));
        const tr = document.createElement('tr');
        for (const text of [String(progress.generation(row)), inWords(progress.best(row)), inWords(progress.typical(row))]) {
          tr.insertCell().textContent = text;
        }
        return tr;
      }),
    );
  }
}

/** Touch the page only when the words change. */
function write(id: string, text: string): void {
  const element = $(id);
  if (element.textContent !== text) element.textContent = text;
}

function inWords(pace: number): string {
  const { distance, time } = resultOf(pace);
  return time === null ? `${distance.toFixed(1)} body lengths` : `${time.toFixed(1)} seconds`;
}

/** The dead were last tested in the world they lived in, which may not be today's. */
function result(tree: FamilyTree, row: number, seen: number): string {
  const pace = tree.pace[row]!;
  if (pace > seen * (1 + 1e-6)) return 'with a result not yet seen in this world'; // the tree rounds its numbers
  return `${resultOf(pace).time === null ? 'went' : 'finished in'} ${inWords(pace)} when last tested`;
}

function pointOut(tree: FamilyTree, row: number, seen: number): string {
  return `Ancestor born in generation ${tree.born[row]}, ${result(tree, row, seen)}.`;
}

/** Who is on stage, and what they are to the best so far. */
function introduce(tree: FamilyTree, shown: number, seen: number): string {
  const row = tree.id.indexOf(shown);
  if (row < 0) return 'The one on show left no family, so it is not in the tree.';
  const who = `On show: born in generation ${tree.born[row]}, ${result(tree, row, seen)}.`;
  const steps = tree.line.length - 1 - tree.line.indexOf(row);
  if (!tree.line.includes(row)) return `${who} Not an ancestor of the best so far.`;
  if (steps === 0) return `${who} It is the best so far.`;
  return `${who} The best so far came ${steps} ${steps === 1 ? 'birth' : 'births'} later.`;
}
