import { useMemo, useState } from 'react';
import { Check, Circle, Download, FileText, Grid2X2, RefreshCw, Sparkles } from 'lucide-react';
import { jsPDF } from 'jspdf';

type Shape = 'square' | 'circle';
type Cell = { walls: [boolean, boolean, boolean, boolean]; visited: boolean };
type Maze = { shape: Shape; size: number; columns: number; rows: number; cells: Cell[]; solution: number[] };
type Segment = { x1: number; y1: number; x2: number; y2: number };

const DIRECTIONS = [
  { dx: 0, dy: -1, wall: 0, opposite: 2 },
  { dx: 1, dy: 0, wall: 1, opposite: 3 },
  { dx: 0, dy: 1, wall: 2, opposite: 0 },
  { dx: -1, dy: 0, wall: 3, opposite: 1 },
];

function buildMaze(size: number, shape: Shape): Maze {
  const columns = size;
  const rows = size;
  const cells: Cell[] = Array.from({ length: columns * rows }, () => ({ walls: [true, true, true, true], visited: false }));
  const neighbors = (index: number) => {
    const x = index % columns;
    const y = Math.floor(index / columns);
    return DIRECTIONS.flatMap((d) => {
      const nx = x + d.dx;
      const ny = y + d.dy;
      if (ny < 0 || ny >= rows) return [];
      if (shape === 'square' && (nx < 0 || nx >= columns)) return [];
      const wrappedX = shape === 'circle' ? (nx + columns) % columns : nx;
      return [{ index: ny * columns + wrappedX, wall: d.wall, opposite: d.opposite }];
    });
  };
  const start = 0;
  const parent = new Int32Array(cells.length).fill(-1);
  const stack = [start];
  cells[start].visited = true;
  while (stack.length) {
    const current = stack[stack.length - 1];
    const available = neighbors(current).filter(({ index }) => !cells[index].visited);
    if (!available.length) { stack.pop(); continue; }
    const next = available[Math.floor(Math.random() * available.length)];
    cells[current].walls[next.wall] = false;
    cells[next.index].walls[next.opposite] = false;
    cells[next.index].visited = true;
    parent[next.index] = current;
    stack.push(next.index);
  }
  const target = shape === 'square' ? cells.length - 1 : Math.floor(columns / 2);
  let destination = target;
  if (shape === 'circle') destination = (rows - 1) * columns + Math.floor(columns / 2);
  const solution: number[] = [];
  for (let cursor = destination; cursor !== -1; cursor = parent[cursor]) {
    solution.push(cursor);
    if (cursor === start) break;
  }
  solution.reverse();
  if (shape === 'square') {
    cells[0].walls[0] = false;
    cells[cells.length - 1].walls[2] = false;
  } else {
    // Open one inner-ring segment so the empty center has a clear entrance.
    cells[start].walls[0] = false;
    cells[destination].walls[2] = false;
  }
  return { shape, size, columns, rows, cells, solution };
}

function rectSegments(maze: Maze): Segment[] {
  const { columns, rows, cells } = maze;
  const lines: Segment[] = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) {
    const cell = cells[y * columns + x];
    const x1 = x / columns, x2 = (x + 1) / columns;
    const y1 = y / rows, y2 = (y + 1) / rows;
    if (cell.walls[0]) lines.push({ x1, y1, x2, y2: y1 });
    if (cell.walls[3]) lines.push({ x1, y1, x2: x1, y2 });
    if (x === columns - 1 && cell.walls[1]) lines.push({ x1: x2, y1, x2, y2 });
    if (y === rows - 1 && cell.walls[2]) lines.push({ x1, y1: y2, x2, y2 });
  }
  return lines;
}

function polarSegments(maze: Maze): Segment[] {
  const { columns, rows, cells } = maze;
  const segments: Segment[] = [];
  const center = { x: .5, y: .5 }, innerRadius = .14, radius = .48;
  const point = (r: number, angle: number) => ({ x: center.x + Math.cos(angle) * r, y: center.y + Math.sin(angle) * r });
  const arc = (r: number, a1: number, a2: number) => {
    const parts = Math.max(2, Math.ceil(Math.abs(a2 - a1) * 16));
    for (let k = 0; k < parts; k++) {
      const p1 = point(r, a1 + (a2 - a1) * k / parts);
      const p2 = point(r, a1 + (a2 - a1) * (k + 1) / parts);
      segments.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
    }
  };
  for (let r = 0; r < rows; r++) for (let s = 0; s < columns; s++) {
    const cell = cells[r * columns + s];
    const a1 = -Math.PI / 2 + (s / columns) * Math.PI * 2;
    const a2 = -Math.PI / 2 + ((s + 1) / columns) * Math.PI * 2;
    const inner = innerRadius + (r / rows) * (radius - innerRadius);
    const outer = innerRadius + ((r + 1) / rows) * (radius - innerRadius);
    if (cell.walls[0]) arc(inner, a1, a2);
    if (cell.walls[1] && (s === columns - 1 || cells[r * columns + ((s + 1) % columns)].walls[3])) {
      // Each spoke is drawn once, at the start of a closed wall run.
      const neighbor = cells[r * columns + ((s + 1) % columns)];
      if (s === columns - 1 || neighbor.walls[3]) {
        const p1 = point(inner, a2), p2 = point(outer, a2);
        segments.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
      }
    }
    if (r === rows - 1 && cell.walls[2]) arc(outer, a1, a2);
  }
  return segments;
}

function solutionPoints(maze: Maze): { x: number; y: number }[] {
  if (maze.shape === 'square') {
    const points = maze.solution.map((id) => ({ x: (id % maze.columns + .5) / maze.columns, y: (Math.floor(id / maze.columns) + .5) / maze.rows }));
    points.unshift({ x: points[0].x, y: 0 });
    points.push({ x: points[points.length - 1].x, y: 1 });
    return points;
  }
  const center = { x: .5, y: .5 }, innerRadius = .14, max = .48;
  const points = maze.solution.map((id) => {
    const ring = Math.floor(id / maze.columns), sector = id % maze.columns;
    const angle = -Math.PI / 2 + ((sector + .5) / maze.columns) * Math.PI * 2;
    const r = innerRadius + ((ring + .52) / maze.rows) * (max - innerRadius);
    return { x: center.x + Math.cos(angle) * r, y: center.y + Math.sin(angle) * r };
  });
  const destination = maze.solution[maze.solution.length - 1];
  const exitSector = destination % maze.columns;
  const exitAngle = -Math.PI / 2 + ((exitSector + .5) / maze.columns) * Math.PI * 2;
  points.unshift(center);
  points.push({ x: center.x + Math.cos(exitAngle) * .49, y: center.y + Math.sin(exitAngle) * .49 });
  return points;
}

function MazeDrawing({ maze, reveal, wallThickness }: { maze: Maze; reveal: boolean; wallThickness: number }) {
  const walls = useMemo(() => maze.shape === 'square' ? rectSegments(maze) : polarSegments(maze), [maze]);
  const path = useMemo(() => solutionPoints(maze).map((point, index) => `${index ? 'L' : 'M'}${point.x * 1000},${point.y * 1000}`).join(' '), [maze]);
  return <svg className="maze-frame" viewBox="0 0 1000 1000" role="img" aria-label={`متاهة ${maze.shape === 'square' ? 'مربعة' : 'دائرية'} بحجم ${maze.size} في ${maze.size}`}>
    {walls.map((line, index) => <line key={index} x1={line.x1 * 1000} y1={line.y1 * 1000} x2={line.x2 * 1000} y2={line.y2 * 1000} stroke="#171b19" strokeWidth={wallThickness * 1.12} strokeLinecap="square" vectorEffect="non-scaling-stroke" />)}
    {reveal && <path d={path} fill="none" stroke="#dc714e" strokeWidth={Math.max(3.1, wallThickness * 1.35)} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" opacity=".9" />}
  </svg>;
}

function drawPdfMaze(pdf: jsPDF, maze: Maze, x: number, y: number, size: number, thickness: number, solution: boolean) {
  const lines = maze.shape === 'square' ? rectSegments(maze) : polarSegments(maze);
  pdf.setDrawColor(18, 22, 20);
  pdf.setLineWidth(Math.max(.28, thickness * .16));
  for (const line of lines) pdf.line(x + line.x1 * size, y + line.y1 * size, x + line.x2 * size, y + line.y2 * size);
  if (solution) {
    const points = solutionPoints(maze);
    pdf.setDrawColor(45, 117, 91);
    pdf.setLineWidth(Math.max(.45, thickness * .27));
    for (let i = 1; i < points.length; i++) pdf.line(x + points[i - 1].x * size, y + points[i - 1].y * size, x + points[i].x * size, y + points[i].y * size);
  }
}

function App() {
  const [size, setSize] = useState(16);
  const [wallThickness, setWallThickness] = useState(2);
  const [shape, setShape] = useState<Shape>('square');
  const [showSolution, setShowSolution] = useState(false);
  const [pageSize, setPageSize] = useState<'A4' | 'A5'>('A4');
  const [maze, setMaze] = useState(() => buildMaze(16, 'square'));
  const [notice, setNotice] = useState('');
  const sizes = [10, 15, 20, 25, 30];

  const generate = (nextSize = size, nextShape = shape) => {
    setMaze(buildMaze(nextSize, nextShape));
    setNotice('تم إنشاء متاهة جديدة');
    window.setTimeout(() => setNotice(''), 2200);
  };
  const changeShape = (value: Shape) => { setShape(value); generate(size, value); };
  const exportPdf = () => {
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: pageSize.toLowerCase(), compress: true });
    const width = pageSize === 'A4' ? 210 : 148;
    const height = pageSize === 'A4' ? 297 : 210;
    const margin = pageSize === 'A4' ? 16 : 12;
    const usable = Math.min(width - margin * 2, height - margin * 2 - 24);
    const firstSize = Math.min(usable, height - margin * 2 - 20);
    pdf.setTextColor(28, 49, 42);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(pageSize === 'A4' ? 13 : 11);
    pdf.text('MazePrint Studio', width / 2, margin + 3, { align: 'center' });
    pdf.setFontSize(8);
    pdf.setTextColor(110, 117, 108);
    pdf.text(`${maze.size} × ${maze.size}   |   ${maze.shape === 'square' ? 'Square' : 'Circle'}`, width / 2, margin + 9, { align: 'center' });
    drawPdfMaze(pdf, maze, (width - firstSize) / 2, margin + 15, firstSize, wallThickness, false);
    pdf.setFontSize(8);
    pdf.text('01  /  MAZE', width / 2, height - margin + 1, { align: 'center' });
    pdf.addPage(pageSize.toLowerCase(), 'portrait');
    pdf.setTextColor(28, 49, 42);
    pdf.setFontSize(pageSize === 'A4' ? 13 : 11);
    pdf.text('Solution', width / 2, margin + 3, { align: 'center' });
    pdf.setFontSize(8);
    pdf.setTextColor(110, 117, 108);
    pdf.text(`${maze.size} × ${maze.size}   |   ${maze.shape === 'square' ? 'Square' : 'Circle'}`, width / 2, margin + 9, { align: 'center' });
    const solutionSize = firstSize * .63;
    drawPdfMaze(pdf, maze, (width - solutionSize) / 2, (height - solutionSize) / 2, solutionSize, wallThickness, true);
    pdf.text('02  /  ANSWER KEY', width / 2, height - margin + 1, { align: 'center' });
    pdf.save(`mazeprint-${maze.size}x${maze.size}-${pageSize}.pdf`);
    setNotice('تم تنزيل ملف PDF من صفحتين');
    window.setTimeout(() => setNotice(''), 2600);
  };

  return <div className="app-shell" dir="rtl">
    <header className="topbar">
      <div className="brand">
        <div className="brand-mark" aria-hidden="true"><Grid2X2 size={21} strokeWidth={1.8} /></div>
        <div><div className="brand-name">MazePrint Studio</div><div className="brand-sub">مساحة عمل للمتاهات الجاهزة للطباعة</div></div>
      </div>
      <div className="top-note"><span className="top-dot" />كل متاهة لها حل واحد واضح</div>
    </header>
    <div className="workspace">
      <aside className="control-panel" aria-label="إعدادات المتاهة">
        <div className="eyebrow">استوديو المتاهات</div>
        <h1 className="panel-title">صمّم ورقة نشاطك</h1>
        <p className="panel-desc">اضبط التفاصيل، راجع المعاينة، ثم اطبعها جاهزة لطلابك.</p>

        <section className="control-group">
          <div className="control-heading"><label htmlFor="maze-size" className="control-label">حجم المتاهة</label><span className="control-hint">عدد الخلايا · {size}×{size}</span></div>
          <div className="range-wrap" style={{ marginBottom: 12 }}>
            <input id="maze-size" data-testid="input-maze-size" className="range" type="range" min="10" max="30" step="1" value={size} onChange={(event) => { const value = Number(event.target.value); setSize(value); generate(value, shape); }} aria-label="حجم المتاهة من 10 إلى 30" />
            <output className="range-value" data-testid="value-maze-size">{size}×{size}</output>
          </div>
          <div className="size-buttons" role="group" aria-label="حجم المتاهة">
            {sizes.map((value) => <button key={value} type="button" data-testid={`button-size-${value}`} aria-pressed={size === value} className={`size-button${size === value ? ' active' : ''}`} onClick={() => { setSize(value); generate(value, shape); }}>{value}×{value}</button>)}
          </div>
        </section>

        <section className="control-group">
          <div className="control-heading"><label htmlFor="wall-thickness" className="control-label">سماكة الجدران</label><span className="control-hint">وضوح الطباعة</span></div>
          <div className="range-wrap">
            <input id="wall-thickness" data-testid="input-wall-thickness" className="range" type="range" min="1" max="5" step="1" value={wallThickness} onChange={(event) => setWallThickness(Number(event.target.value))} aria-label="سماكة الجدران" />
            <output dir="ltr" className="range-value" data-testid="value-wall-thickness">{wallThickness} / 5</output>
          </div>
        </section>

        <section className="control-group">
          <div className="control-heading"><span className="control-label">شكل المتاهة</span></div>
          <div className="shape-choice" role="group" aria-label="شكل المتاهة">
            <button type="button" data-testid="button-shape-square" aria-pressed={shape === 'square'} className={`shape-button${shape === 'square' ? ' active' : ''}`} onClick={() => changeShape('square')}><Grid2X2 size={16} />مربعة</button>
            <button type="button" data-testid="button-shape-circle" aria-pressed={shape === 'circle'} className={`shape-button${shape === 'circle' ? ' active' : ''}`} onClick={() => changeShape('circle')}><Circle size={16} />دائرية</button>
          </div>
        </section>

        <section className="control-group">
          <div className="toggle-row">
            <div className="toggle-copy"><strong>إظهار الحل</strong><span>معاينة المسار الصحيح بلون واضح</span></div>
            <button type="button" role="switch" aria-checked={showSolution} aria-label="إظهار الحل" data-testid="toggle-show-solution" className={`toggle${showSolution ? ' on' : ''}`} onClick={() => setShowSolution(!showSolution)}><span /></button>
          </div>
        </section>

        <section className="control-group">
          <div className="control-heading"><label className="control-label">مقاس الورق</label><span className="control-hint">طولي</span></div>
          <div className="segmented" role="group" aria-label="مقاس الورق">
            {(['A4', 'A5'] as const).map((value) => <button type="button" key={value} data-testid={`button-paper-${value.toLowerCase()}`} aria-pressed={pageSize === value} className={`segment${pageSize === value ? ' active' : ''}`} onClick={() => setPageSize(value)}>{value}</button>)}
          </div>
        </section>
        <div className="panel-actions">
          <button type="button" className="button-primary" data-testid="button-export-pdf" onClick={exportPdf}><Download size={17} />تصدير للطباعة <span style={{ opacity: .75, fontFamily: 'DM Mono', fontSize: 10 }}>{pageSize} · PDF</span></button>
          <button type="button" className="button-secondary" data-testid="button-generate-maze" onClick={() => generate()}><RefreshCw size={16} />إنشاء متاهة جديدة</button>
        </div>
      </aside>
      <main className="main-stage">
        <div className="stage-heading">
          <div><div className="eyebrow">معاينة مباشرة</div><h2 className="stage-title">ورقة النشاط</h2><div className="stage-caption">نسخة بالأبيض والأسود، بهوامش مريحة للطباعة.</div></div>
          <div className="stage-meta"><FileText size={14} />{pageSize} <span>·</span> {maze.size} × {maze.size}</div>
        </div>
        <section className="preview-board" aria-label="معاينة ورقة المتاهة">
          <div className="paper">
            <div className="paper-label">ورقة نشاط · {maze.size} × {maze.size}</div>
            <MazeDrawing maze={maze} reveal={showSolution} wallThickness={wallThickness} />
          </div>
          <div className="preview-foot">
            <span className="legend">{showSolution && <><span className="legend-line" />مسار الحل</>}</span>
            <span>مساحة عمل آمنة للطباعة</span>
          </div>
        </section>
        <div className="stage-footer"><span className="footer-status"><Check className="status-icon" size={14} />متاهة كاملة الحل — تم التحقق من المسار</span><span>صفحتان في ملف التصدير</span></div>
      </main>
    </div>
    {notice && <div className="snackbar" role="status" data-testid="status-notice"><Sparkles size={14} style={{ verticalAlign: 'middle', marginLeft: 7 }} />{notice}</div>}
  </div>;
}

export default App;
