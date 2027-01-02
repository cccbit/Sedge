import { t } from '@sedge/i18n';
import type { BoardPoint, BoardShapeVariant } from './types';

export type ShapeCategoryId =
  | 'basic'
  | 'flowchart'
  | 'architecture'
  | 'arrows'
  | 'uml-class'
  | 'sequence'
  | 'dfd'
  | 'er'
  | 'component'
  | 'state';

export interface ShapeCategoryMeta {
  readonly id: ShapeCategoryId;
  readonly label: string;
}

export interface ShapeTextPadding {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export interface ShapeSvgGeometry {
  /** 同时执行填充与描边的主闭合路径（相对 0,0 坐标） */
  readonly fillPaths: readonly string[];
  /** 仅执行描边的辅助线/装饰路径（相对 0,0 坐标） */
  readonly strokePaths?: readonly string[];
  /** 仅执行虚线描边的辅助线（如时序图生命线尾巴） */
  readonly dashedStrokePaths?: readonly string[];
  /** 以描边色实心填充的路径（如状态图起始圆、终止圆内核、分叉条） */
  readonly solidPaths?: readonly string[];
  /** 是否需要绘制图形下方标签（如 actor 简笔小人） */
  readonly externalBottomLabel?: boolean;
  /** 外部标签位于图形内部指定 Y 坐标（如时序图头部与虚线之间）；未设置则位于 el.height + 6 */
  readonly externalLabelY?: number;
}

export interface ShapeGeometryOptions {
  /** 对话气泡（callout / callout-oval）尖角尖端相对元素左上角的局部坐标 */
  readonly tailTip?: BoardPoint;
  /** 圆环弧（moon）内半径与外半径的比值，范围 0.15 ~ 0.9 */
  readonly ringInnerRatio?: number;
}

export interface ShapeDefinition {
  readonly id: BoardShapeVariant;
  readonly label: string;
  readonly category: ShapeCategoryId;
  readonly defaultWidth: number;
  readonly defaultHeight: number;
  readonly defaultText: string;
  /** 缩略图绘制尺寸（在 24x24 viewBox 内居中显示） */
  readonly iconWidth: number;
  readonly iconHeight: number;
  /** 是否禁用图形内文字编辑与显示（如扇形、圆环弧） */
  readonly disableText?: boolean;
  readonly getTextPadding: (width: number, height: number) => ShapeTextPadding;
  readonly buildGeometry: (
    width: number,
    height: number,
    options?: ShapeGeometryOptions
  ) => ShapeSvgGeometry;
}

export function isCalloutShape(variant: BoardShapeVariant): boolean {
  return variant === 'callout' || variant === 'callout-oval';
}

export function isLifelineShape(variant: BoardShapeVariant): boolean {
  return (
    variant === 'seq-actor' ||
    variant === 'seq-object' ||
    variant === 'seq-db' ||
    variant === 'seq-storage' ||
    variant === 'seq-boundary' ||
    variant === 'seq-control' ||
    variant === 'seq-entity' ||
    variant === 'seq-multi-object'
  );
}

export function getRingArcInnerRatio(custom?: number): number {
  if (typeof custom === 'number' && Number.isFinite(custom)) {
    return Math.max(0.15, Math.min(0.9, custom));
  }
  return 0.52;
}

/** 圆环弧（moon）右端内角拖拽控制点坐标 */
export function getRingArcHandlePoint(
  w: number,
  h: number,
  customRatio?: number
): BoardPoint {
  const cx = w / 2;
  const cy = h / 2;
  const outerR = Math.max(2, Math.min(w, h) / 2);
  const innerR = outerR * getRingArcInnerRatio(customRatio);
  return { x: cx + innerR, y: cy };
}

export function getCalloutTailTip(
  variant: BoardShapeVariant,
  w: number,
  h: number,
  custom?: BoardPoint
): BoardPoint {
  if (custom && Number.isFinite(custom.x) && Number.isFinite(custom.y)) {
    return custom;
  }
  if (variant === 'callout-oval') {
    return { x: w * 0.14, y: h };
  }
  return { x: w * 0.16, y: h };
}

function buildRectCalloutPath(
  w: number,
  h: number,
  customTip?: BoardPoint,
  cornerRadius = 10
): string {
  const hasCustom = Boolean(customTip);
  const bodyH = hasCustom ? h : h * 0.76;
  const r = Math.max(0, Math.min(cornerRadius, Math.min(w, bodyH) * 0.22));
  const tip = customTip ?? { x: Math.max(4, w * 0.16), y: h };

  // 判断尖角指向主体哪一侧
  const cx = w / 2;
  const cy = bodyH / 2;
  const nx = (tip.x - cx) / Math.max(1, w / 2);
  const ny = (tip.y - cy) / Math.max(1, bodyH / 2);

  type Side = 'top' | 'right' | 'bottom' | 'left';
  let side: Side = 'bottom';
  if (hasCustom) {
    if (Math.abs(nx) > Math.abs(ny)) {
      side = nx >= 0 ? 'right' : 'left';
    } else {
      side = ny >= 0 ? 'bottom' : 'top';
    }
  }

  const tailHalfH = Math.max(6, Math.min(13, (bodyH - r * 2) * 0.25));
  const tailHalfW = hasCustom
    ? Math.max(8, Math.min(15, (w - r * 2) * 0.18))
    : Math.max(2.6, Math.min(15, (w - r * 2) * 0.2));

  const clampX = (x: number) => Math.max(r + 2 + tailHalfW, Math.min(w - r - 2 - tailHalfW, x));
  const clampY = (y: number) => Math.max(r + 2 + tailHalfH, Math.min(bodyH - r - 2 - tailHalfH, y));

  const parts: string[] = [`M ${n(r)} 0`];

  // 顶边
  if (side === 'top' && w > (r + tailHalfW) * 2 + 4) {
    const mid = clampX(tip.x);
    parts.push(
      `L ${n(mid - tailHalfW)} 0`,
      `L ${n(tip.x)} ${n(tip.y)}`,
      `L ${n(mid + tailHalfW)} 0`
    );
  }
  parts.push(`L ${n(w - r)} 0`, `Q ${n(w)} 0 ${n(w)} ${n(r)}`);

  // 右边
  if (side === 'right' && bodyH > (r + tailHalfH) * 2 + 4) {
    const mid = clampY(tip.y);
    parts.push(
      `L ${n(w)} ${n(mid - tailHalfH)}`,
      `L ${n(tip.x)} ${n(tip.y)}`,
      `L ${n(w)} ${n(mid + tailHalfH)}`
    );
  }
  parts.push(`L ${n(w)} ${n(bodyH - r)}`, `Q ${n(w)} ${n(bodyH)} ${n(w - r)} ${n(bodyH)}`);

  // 底边
  if (side === 'bottom' && w > (r + tailHalfW) * 2 + 1) {
    const mid = hasCustom
      ? clampX(tip.x)
      : Math.max(r + tailHalfW + 1, Math.min(w - r - tailHalfW - 1, w * 0.36));
    parts.push(
      `L ${n(mid + tailHalfW)} ${n(bodyH)}`,
      `L ${n(tip.x)} ${n(tip.y)}`,
      `L ${n(mid - tailHalfW)} ${n(bodyH)}`
    );
  }
  parts.push(`L ${n(r)} ${n(bodyH)}`, `Q 0 ${n(bodyH)} 0 ${n(bodyH - r)}`);

  // 左边
  if (side === 'left' && bodyH > (r + tailHalfH) * 2 + 4) {
    const mid = clampY(tip.y);
    parts.push(
      `L 0 ${n(mid + tailHalfH)}`,
      `L ${n(tip.x)} ${n(tip.y)}`,
      `L 0 ${n(mid - tailHalfH)}`
    );
  }
  parts.push(`L 0 ${n(r)}`, `Q 0 0 ${n(r)} 0`, 'Z');

  return parts.join(' ');
}

function buildOvalCalloutPath(
  w: number,
  h: number,
  customTip?: BoardPoint
): string {
  const hasCustom = Boolean(customTip);
  const bodyH = hasCustom ? h : h * 0.78;
  const rx = Math.max(1, w / 2);
  const ry = Math.max(1, bodyH / 2);
  const cx = rx;
  const cy = ry;
  const tip = customTip ?? { x: w * 0.14, y: h };

  // 根据尖角相对椭圆中心的角度动态采样尾巴根部两点，360° 都严丝合缝
  let theta = (127 * Math.PI) / 180;
  if (hasCustom) {
    const dx = (tip.x - cx) / rx;
    const dy = (tip.y - cy) / ry;
    if (Math.hypot(dx, dy) > 0.05) {
      theta = Math.atan2(dy, dx);
    }
  }
  const spread = (13 * Math.PI) / 180;
  const a1 = theta - spread;
  const a2 = theta + spread;
  const x1 = cx + rx * Math.cos(a1);
  const y1 = cy + ry * Math.sin(a1);
  const x2 = cx + rx * Math.cos(a2);
  const y2 = cy + ry * Math.sin(a2);

  return [
    `M ${n(x2)} ${n(y2)}`,
    `L ${n(tip.x)} ${n(tip.y)}`,
    `L ${n(x1)} ${n(y1)}`,
    `A ${n(rx)} ${n(ry)} 0 1 0 ${n(x2)} ${n(y2)}`,
    'Z',
  ].join(' ');
}

export const SHAPE_CATEGORIES: readonly ShapeCategoryMeta[] = [
  { id: 'basic', get label() { return t('board:shapes.categories.basic'); } },
  { id: 'flowchart', get label() { return t('board:shapes.categories.flowchart'); } },
  { id: 'architecture', get label() { return t('board:shapes.categories.architecture'); } },
  { id: 'arrows', get label() { return t('board:shapes.categories.arrows'); } },
  { id: 'uml-class', get label() { return t('board:shapes.categories.uml-class'); } },
  { id: 'sequence', get label() { return t('board:shapes.categories.sequence'); } },
  { id: 'dfd', get label() { return t('board:shapes.categories.dfd'); } },
  { id: 'er', get label() { return t('board:shapes.categories.er'); } },
  { id: 'component', get label() { return t('board:shapes.categories.component'); } },
  { id: 'state', get label() { return t('board:shapes.categories.state'); } },
] as const;

function n(v: number): string {
  return Number(v.toFixed(2)).toString();
}

function roundedRectPath(w: number, h: number, r: number): string {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  if (rad <= 0.1) {
    return `M 0 0 L ${n(w)} 0 L ${n(w)} ${n(h)} L 0 ${n(h)} Z`;
  }
  return [
    `M ${n(rad)} 0`,
    `L ${n(w - rad)} 0`,
    `Q ${n(w)} 0 ${n(w)} ${n(rad)}`,
    `L ${n(w)} ${n(h - rad)}`,
    `Q ${n(w)} ${n(h)} ${n(w - rad)} ${n(h)}`,
    `L ${n(rad)} ${n(h)}`,
    `Q 0 ${n(h)} 0 ${n(h - rad)}`,
    `L 0 ${n(rad)}`,
    `Q 0 0 ${n(rad)} 0`,
    'Z',
  ].join(' ');
}

function ellipsePath(cx: number, cy: number, rx: number, ry: number): string {
  const x0 = cx - rx;
  const x1 = cx + rx;
  return [
    `M ${n(x0)} ${n(cy)}`,
    `A ${n(rx)} ${n(ry)} 0 1 0 ${n(x1)} ${n(cy)}`,
    `A ${n(rx)} ${n(ry)} 0 1 0 ${n(x0)} ${n(cy)}`,
    'Z',
  ].join(' ');
}

function polygonPath(pts: ReadonlyArray<readonly [number, number]>): string {
  return (
    pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${n(x)} ${n(y)}`).join(' ') + ' Z'
  );
}

function regularPolygon(w: number, h: number, sides: number, rotationDeg = -90): string {
  const cx = w / 2;
  const cy = h / 2;
  const rx = w / 2;
  const ry = h / 2;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < sides; i += 1) {
    const angle = ((rotationDeg + (360 / sides) * i) * Math.PI) / 180;
    pts.push([cx + rx * Math.cos(angle), cy + ry * Math.sin(angle)]);
  }
  return polygonPath(pts);
}

function waveDocPath(w: number, h: number, waveFactor = 0.14): string {
  const wave = Math.max(4, Math.min(20, h * waveFactor));
  const base = h - wave;
  return [
    `M 0 0`,
    `L ${n(w)} 0`,
    `L ${n(w)} ${n(base)}`,
    `C ${n(w * 0.72)} ${n(base - wave * 1.15)} ${n(w * 0.28)} ${n(h + wave * 0.35)} 0 ${n(base)}`,
    'Z',
  ].join(' ');
}

function regularStar(w: number, h: number, points: number, innerRatio = 0.42): string {
  const cx = w / 2;
  const cy = h / 2;
  const outerRx = w / 2;
  const outerRy = h / 2;
  const innerRx = outerRx * innerRatio;
  const innerRy = outerRy * innerRatio;
  const pts: Array<[number, number]> = [];
  const total = points * 2;
  for (let i = 0; i < total; i += 1) {
    const angle = ((-90 + (360 / total) * i) * Math.PI) / 180;
    const rx = i % 2 === 0 ? outerRx : innerRx;
    const ry = i % 2 === 0 ? outerRy : innerRy;
    pts.push([cx + rx * Math.cos(angle), cy + ry * Math.sin(angle)]);
  }
  return polygonPath(pts);
}

function horizontalCylinderGeom(w: number, h: number): ShapeSvgGeometry {
  const rx = Math.max(2, Math.min(14, w * 0.16));
  const ry = Math.max(1, h / 2);
  const body = [
    `M ${n(rx)} 0`,
    `L ${n(w - rx)} 0`,
    `A ${n(rx)} ${n(ry)} 0 0 1 ${n(w - rx)} ${n(h)}`,
    `L ${n(rx)} ${n(h)}`,
    `A ${n(rx)} ${n(ry)} 0 0 1 ${n(rx)} 0`,
    'Z',
  ].join(' ');
  const cap = `M ${n(w - rx)} 0 A ${n(rx)} ${n(ry)} 0 0 0 ${n(w - rx)} ${n(h)}`;
  return { fillPaths: [body], strokePaths: [cap] };
}

function folderPath(w: number, h: number): string {
  const tabW = Math.max(8, Math.min(w * 0.4, 60));
  const tabH = Math.max(4, Math.min(h * 0.18, 20));
  return polygonPath([
    [0, 0],
    [tabW, 0],
    [tabW + Math.min(6, tabH * 0.6), tabH],
    [w, tabH],
    [w, h],
    [0, h],
  ]);
}

const defaultPad = (): ShapeTextPadding => ({ top: 8, right: 12, bottom: 8, left: 12 });

export const SHAPE_DEFINITIONS: readonly ShapeDefinition[] = [
  // ==================== 基础图形（10） ====================
  {
    id: 'rounded-rect',
    get label() { return t('board:shapes.items.rounded-rect.label'); },
    category: 'basic',
    defaultWidth: 136,
    defaultHeight: 68,
    get defaultText() { return t('board:shapes.items.rounded-rect.defaultText'); },
    iconWidth: 20,
    iconHeight: 14,
    getTextPadding: defaultPad,
    buildGeometry: (w, h) => ({
      fillPaths: [roundedRectPath(w, h, Math.min(10, Math.min(w, h) * 0.22))],
    }),
  },
  {
    id: 'rect',
    get label() { return t('board:shapes.items.rect.label'); },
    category: 'basic',
    defaultWidth: 136,
    defaultHeight: 68,
    get defaultText() { return t('board:shapes.items.rect.defaultText'); },
    iconWidth: 20,
    iconHeight: 14,
    getTextPadding: defaultPad,
    buildGeometry: (w, h) => ({
      fillPaths: [roundedRectPath(w, h, 2)],
    }),
  },
  {
    id: 'ellipse',
    get label() { return t('board:shapes.items.ellipse.label'); },
    category: 'basic',
    defaultWidth: 128,
    defaultHeight: 76,
    get defaultText() { return t('board:shapes.items.ellipse.defaultText'); },
    iconWidth: 20,
    iconHeight: 14,
    getTextPadding: (w, h) => ({
      top: Math.round(h * 0.14),
      right: Math.round(w * 0.14),
      bottom: Math.round(h * 0.14),
      left: Math.round(w * 0.14),
    }),
    buildGeometry: (w, h) => ({
      fillPaths: [ellipsePath(w / 2, h / 2, Math.max(1, w / 2), Math.max(1, h / 2))],
    }),
  },
  {
    id: 'diamond',
    get label() { return t('board:shapes.items.diamond.label'); },
    category: 'basic',
    defaultWidth: 128,
    defaultHeight: 88,
    get defaultText() { return t('board:shapes.items.diamond.defaultText'); },
    iconWidth: 18,
    iconHeight: 18,
    getTextPadding: (w, h) => ({
      top: Math.round(h * 0.2),
      right: Math.round(w * 0.2),
      bottom: Math.round(h * 0.2),
      left: Math.round(w * 0.2),
    }),
    buildGeometry: (w, h) => ({
      fillPaths: [
        polygonPath([
          [w / 2, 0],
          [w, h / 2],
          [w / 2, h],
          [0, h / 2],
        ]),
      ],
    }),
  },
  {
    id: 'triangle',
    get label() { return t('board:shapes.items.triangle.label'); },
    category: 'basic',
    defaultWidth: 120,
    defaultHeight: 96,
    get defaultText() { return t('board:shapes.items.triangle.defaultText'); },
    iconWidth: 18,
    iconHeight: 16,
    getTextPadding: (w, h) => ({
      top: Math.round(h * 0.3),
      right: Math.round(w * 0.18),
      bottom: 8,
      left: Math.round(w * 0.18),
    }),
    buildGeometry: (w, h) => ({
      fillPaths: [
        polygonPath([
          [w / 2, 0],
          [w, h],
          [0, h],
        ]),
      ],
    }),
  },
  {
    id: 'parallelogram',
    get label() { return t('board:shapes.items.parallelogram.label'); },
    category: 'basic',
    defaultWidth: 136,
    defaultHeight: 68,
    get defaultText() { return t('board:shapes.items.parallelogram.defaultText'); },
    iconWidth: 20,
    iconHeight: 14,
    getTextPadding: (w) => {
      const skew = Math.min(24, w * 0.2);
      return { top: 8, right: Math.round(skew + 6), bottom: 8, left: Math.round(skew + 6) };
    },
    buildGeometry: (w, h) => {
      const skew = Math.min(22, w * 0.22);
      return {
        fillPaths: [
          polygonPath([
            [skew, 0],
            [w, 0],
            [w - skew, h],
            [0, h],
          ]),
        ],
      };
    },
  },
  {
    id: 'trapezoid',
    get label() { return t('board:shapes.items.trapezoid.label'); },
    category: 'basic',
    defaultWidth: 136,
    defaultHeight: 68,
    get defaultText() { return t('board:shapes.items.trapezoid.defaultText'); },
    iconWidth: 20,
    iconHeight: 14,
    getTextPadding: (w) => {
      const inset = Math.min(22, w * 0.16);
      return { top: 8, right: Math.round(inset + 6), bottom: 8, left: Math.round(inset + 6) };
    },
    buildGeometry: (w, h) => {
      const inset = Math.min(24, w * 0.18);
      return {
        fillPaths: [
          polygonPath([
            [inset, 0],
            [w - inset, 0],
            [w, h],
            [0, h],
          ]),
        ],
      };
    },
  },
  {
    id: 'pentagon',
    get label() { return t('board:shapes.items.pentagon.label'); },
    category: 'basic',
    defaultWidth: 112,
    defaultHeight: 104,
    get defaultText() { return t('board:shapes.items.pentagon.defaultText'); },
    iconWidth: 18,
    iconHeight: 17,
    getTextPadding: (w, h) => ({
      top: Math.round(h * 0.18),
      right: Math.round(w * 0.14),
      bottom: Math.round(h * 0.12),
      left: Math.round(w * 0.14),
    }),
    buildGeometry: (w, h) => ({
      fillPaths: [regularPolygon(w, h, 5, -90)],
    }),
  },
  {
    id: 'hexagon',
    get label() { return t('board:shapes.items.hexagon.label'); },
    category: 'basic',
    defaultWidth: 136,
    defaultHeight: 76,
    get defaultText() { return t('board:shapes.items.hexagon.defaultText'); },
    iconWidth: 20,
    iconHeight: 15,
    getTextPadding: (w) => {
      const inset = Math.min(24, w * 0.18);
      return { top: 8, right: Math.round(inset + 4), bottom: 8, left: Math.round(inset + 4) };
    },
    buildGeometry: (w, h) => {
      const inset = Math.min(28, w * 0.22);
      return {
        fillPaths: [
          polygonPath([
            [inset, 0],
            [w - inset, 0],
            [w, h / 2],
            [w - inset, h],
            [inset, h],
            [0, h / 2],
          ]),
        ],
      };
    },
  },
  {
    id: 'octagon',
    get label() { return t('board:shapes.items.octagon.label'); },
    category: 'basic',
    defaultWidth: 112,
    defaultHeight: 100,
    get defaultText() { return t('board:shapes.items.octagon.defaultText'); },
    iconWidth: 18,
    iconHeight: 18,
    getTextPadding: (w, h) => ({
      top: Math.round(h * 0.12),
      right: Math.round(w * 0.12),
      bottom: Math.round(h * 0.12),
      left: Math.round(w * 0.12),
    }),
    buildGeometry: (w, h) => {
      const cutX = Math.min(w * 0.28, h * 0.28);
      const cutY = cutX;
      return {
        fillPaths: [
          polygonPath([
            [cutX, 0],
            [w - cutX, 0],
            [w, cutY],
            [w, h - cutY],
            [w - cutX, h],
            [cutX, h],
            [0, h - cutY],
            [0, cutY],
          ]),
        ],
      };
    },
  },

  // ==================== 流程图（8） ====================
  {
    id: 'pill',
    get label() { return t('board:shapes.items.pill.label'); },
    category: 'flowchart',
    defaultWidth: 124,
    defaultHeight: 48,
    get defaultText() { return t('board:shapes.items.pill.defaultText'); },
    iconWidth: 20,
    iconHeight: 11,
    getTextPadding: () => ({ top: 6, right: 18, bottom: 6, left: 18 }),
    buildGeometry: (w, h) => ({
      fillPaths: [roundedRectPath(w, h, Math.min(w, h) / 2)],
    }),
  },
  {
    id: 'cylinder',
    get label() { return t('board:shapes.items.cylinder.label'); },
    category: 'flowchart',
    defaultWidth: 116,
    defaultHeight: 92,
    get defaultText() { return t('board:shapes.items.cylinder.defaultText'); },
    iconWidth: 16,
    iconHeight: 18,
    getTextPadding: (_w, h) => {
      const ry = Math.max(4, Math.min(20, h * 0.2));
      return { top: Math.round(ry + 6), right: 12, bottom: 10, left: 12 };
    },
    buildGeometry: (w, h) => {
      const rx = Math.max(1, w / 2);
      const ry = Math.max(2, Math.min(14, h * 0.16));
      const body = [
        `M 0 ${n(ry)}`,
        `A ${n(rx)} ${n(ry)} 0 0 1 ${n(w)} ${n(ry)}`,
        `L ${n(w)} ${n(h - ry)}`,
        `A ${n(rx)} ${n(ry)} 0 0 1 0 ${n(h - ry)}`,
        'Z',
      ].join(' ');
      const cap = `M 0 ${n(ry)} A ${n(rx)} ${n(ry)} 0 0 0 ${n(w)} ${n(ry)}`;
      return {
        fillPaths: [body],
        strokePaths: [cap],
      };
    },
  },
  {
    id: 'subprocess',
    get label() { return t('board:shapes.items.subprocess.label'); },
    category: 'flowchart',
    defaultWidth: 136,
    defaultHeight: 68,
    get defaultText() { return t('board:shapes.items.subprocess.defaultText'); },
    iconWidth: 20,
    iconHeight: 14,
    getTextPadding: (w) => {
      const side = Math.max(12, Math.min(22, w * 0.12));
      return { top: 8, right: Math.round(side + 6), bottom: 8, left: Math.round(side + 6) };
    },
    buildGeometry: (w, h) => {
      const side = Math.max(3, Math.min(18, w * 0.1));
      return {
        fillPaths: [roundedRectPath(w, h, 2)],
        strokePaths: [
          `M ${n(side)} 0 L ${n(side)} ${n(h)}`,
          `M ${n(w - side)} 0 L ${n(w - side)} ${n(h)}`,
        ],
      };
    },
  },
  {
    id: 'document',
    get label() { return t('board:shapes.items.document.label'); },
    category: 'flowchart',
    defaultWidth: 136,
    defaultHeight: 84,
    get defaultText() { return t('board:shapes.items.document.defaultText'); },
    iconWidth: 18,
    iconHeight: 15,
    getTextPadding: (_w, h) => ({
      top: 8,
      right: 12,
      bottom: Math.round(Math.max(12, h * 0.2)),
      left: 12,
    }),
    buildGeometry: (w, h) => ({
      fillPaths: [waveDocPath(w, h, 0.14)],
    }),
  },
  {
    id: 'multi-document',
    get label() { return t('board:shapes.items.multi-document.label'); },
    category: 'flowchart',
    defaultWidth: 140,
    defaultHeight: 88,
    get defaultText() { return t('board:shapes.items.multi-document.defaultText'); },
    iconWidth: 20,
    iconHeight: 16,
    getTextPadding: (w, h) => {
      const off = Math.min(10, Math.min(w, h) * 0.1);
      return {
        top: Math.round(off * 2 + 6),
        right: Math.round(off * 2 + 8),
        bottom: Math.round(Math.max(12, h * 0.2)),
        left: 10,
      };
    },
    buildGeometry: (w, h) => {
      const off = Math.max(2, Math.min(8, Math.min(w, h) * 0.08));
      const dw = w - off * 2;
      const dh = h - off * 2;
      const translateWave = (ox: number, oy: number) => {
        const wave = Math.max(2.5, Math.min(14, dh * 0.14));
        const base = oy + dh - wave;
        return [
          `M ${n(ox)} ${n(oy)}`,
          `L ${n(ox + dw)} ${n(oy)}`,
          `L ${n(ox + dw)} ${n(base)}`,
          `C ${n(ox + dw * 0.72)} ${n(base - wave * 1.1)} ${n(ox + dw * 0.28)} ${n(oy + dh + wave * 0.3)} ${n(ox)} ${n(base)}`,
          'Z',
        ].join(' ');
      };
      return {
        fillPaths: [
          translateWave(off * 2, 0),
          translateWave(off, off),
          translateWave(0, off * 2),
        ],
      };
    },
  },
  {
    id: 'manual-input',
    get label() { return t('board:shapes.items.manual-input.label'); },
    category: 'flowchart',
    defaultWidth: 136,
    defaultHeight: 72,
    get defaultText() { return t('board:shapes.items.manual-input.defaultText'); },
    iconWidth: 20,
    iconHeight: 15,
    getTextPadding: (_w, h) => ({
      top: Math.round(Math.max(10, h * 0.26)),
      right: 12,
      bottom: 8,
      left: 12,
    }),
    buildGeometry: (w, h) => {
      const slope = Math.min(26, h * 0.28);
      return {
        fillPaths: [
          polygonPath([
            [0, slope],
            [w, 0],
            [w, h],
            [0, h],
          ]),
        ],
      };
    },
  },
  {
    id: 'card',
    get label() { return t('board:shapes.items.card.label'); },
    category: 'flowchart',
    defaultWidth: 136,
    defaultHeight: 72,
    get defaultText() { return t('board:shapes.items.card.defaultText'); },
    iconWidth: 20,
    iconHeight: 14,
    getTextPadding: (w, h) => ({
      top: Math.round(Math.min(18, h * 0.2)),
      right: 12,
      bottom: 8,
      left: Math.round(Math.min(20, w * 0.14)),
    }),
    buildGeometry: (w, h) => {
      const cut = Math.min(22, Math.min(w, h) * 0.3);
      return {
        fillPaths: [
          polygonPath([
            [cut, 0],
            [w, 0],
            [w, h],
            [0, h],
            [0, cut],
          ]),
        ],
      };
    },
  },
  {
    id: 'delay',
    get label() { return t('board:shapes.items.delay.label'); },
    category: 'flowchart',
    defaultWidth: 136,
    defaultHeight: 68,
    get defaultText() { return t('board:shapes.items.delay.defaultText'); },
    iconWidth: 20,
    iconHeight: 13,
    getTextPadding: (_w, h) => ({
      top: 8,
      right: Math.round(Math.min(28, h * 0.36)),
      bottom: 8,
      left: 12,
    }),
    buildGeometry: (w, h) => {
      const r = Math.min(h / 2, w * 0.5);
      return {
        fillPaths: [
          [
            `M 0 0`,
            `L ${n(w - r)} 0`,
            `A ${n(r)} ${n(h / 2)} 0 0 1 ${n(w - r)} ${n(h)}`,
            `L 0 ${n(h)}`,
            'Z',
          ].join(' '),
        ],
      };
    },
  },

  // ==================== 架构与标注（5） ====================
  {
    id: 'cloud',
    get label() { return t('board:shapes.items.cloud.label'); },
    category: 'architecture',
    defaultWidth: 148,
    defaultHeight: 92,
    get defaultText() { return t('board:shapes.items.cloud.defaultText'); },
    iconWidth: 22,
    iconHeight: 14,
    getTextPadding: (w, h) => ({
      top: Math.round(h * 0.22),
      right: Math.round(w * 0.16),
      bottom: Math.round(h * 0.14),
      left: Math.round(w * 0.16),
    }),
    buildGeometry: (w, h) => {
      // 标准平滑贝塞尔云朵（基于 0..1 归一化坐标缩放）
      const px = (x: number) => n(x * w);
      const py = (y: number) => n(y * h);
      const d = [
        `M ${px(0.25)} ${py(0.28)}`,
        `C ${px(0.05)} ${py(0.28)} ${px(0.0)} ${py(0.55)} ${px(0.16)} ${py(0.65)}`,
        `C ${px(0.02)} ${py(0.84)} ${px(0.18)} ${py(0.98)} ${px(0.32)} ${py(0.90)}`,
        `C ${px(0.42)} ${py(1.0)} ${px(0.68)} ${py(1.0)} ${px(0.76)} ${py(0.86)}`,
        `C ${px(0.94)} ${py(0.88)} ${px(1.0)} ${py(0.66)} ${px(0.88)} ${py(0.54)}`,
        `C ${px(0.98)} ${py(0.32)} ${px(0.80)} ${py(0.16)} ${px(0.64)} ${py(0.24)}`,
        `C ${px(0.54)} ${py(0.02)} ${px(0.28)} ${py(0.04)} ${px(0.25)} ${py(0.28)}`,
        'Z',
      ].join(' ');
      return { fillPaths: [d] };
    },
  },
  {
    id: 'note',
    get label() { return t('board:shapes.items.note.label'); },
    category: 'architecture',
    defaultWidth: 132,
    defaultHeight: 96,
    get defaultText() { return t('board:shapes.items.note.defaultText'); },
    iconWidth: 16,
    iconHeight: 18,
    getTextPadding: (w, h) => ({
      top: Math.round(Math.min(20, Math.min(w, h) * 0.2)),
      right: 12,
      bottom: 10,
      left: 12,
    }),
    buildGeometry: (w, h) => {
      const fold = Math.max(4, Math.min(22, Math.min(w, h) * 0.22));
      return {
        fillPaths: [
          polygonPath([
            [0, 0],
            [w - fold, 0],
            [w, fold],
            [w, h],
            [0, h],
          ]),
        ],
        strokePaths: [
          `M ${n(w - fold)} 0 L ${n(w - fold)} ${n(fold)} L ${n(w)} ${n(fold)}`,
        ],
      };
    },
  },
  {
    id: 'actor',
    get label() { return t('board:shapes.items.actor.label'); },
    category: 'architecture',
    defaultWidth: 96,
    defaultHeight: 120,
    get defaultText() { return t('board:shapes.items.actor.defaultText'); },
    iconWidth: 14,
    iconHeight: 18,
    getTextPadding: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
    buildGeometry: (w, h) => {
      const cx = w / 2;
      const headR = Math.max(2, Math.min(w * 0.22, h * 0.14));
      const headCy = headR + 1;
      const neckY = headCy + headR;
      const armY = neckY + h * 0.12;
      const hipY = h * 0.66;
      const legHalf = Math.max(3, Math.min(w * 0.34, h * 0.26));
      const armHalf = Math.max(4, Math.min(w * 0.42, h * 0.3));
      return {
        fillPaths: [ellipsePath(cx, headCy, headR, headR)],
        strokePaths: [
          `M ${n(cx)} ${n(neckY)} L ${n(cx)} ${n(hipY)}`,
          `M ${n(cx - armHalf)} ${n(armY)} L ${n(cx + armHalf)} ${n(armY)}`,
          `M ${n(cx)} ${n(hipY)} L ${n(cx - legHalf)} ${n(h - 1)}`,
          `M ${n(cx)} ${n(hipY)} L ${n(cx + legHalf)} ${n(h - 1)}`,
        ],
        externalBottomLabel: true,
      };
    },
  },
  {
    id: 'internal-storage',
    get label() { return t('board:shapes.items.internal-storage.label'); },
    category: 'architecture',
    defaultWidth: 136,
    defaultHeight: 84,
    get defaultText() { return t('board:shapes.items.internal-storage.defaultText'); },
    iconWidth: 20,
    iconHeight: 15,
    getTextPadding: (w, h) => ({
      top: Math.round(Math.min(24, h * 0.24) + 4),
      right: 10,
      bottom: 8,
      left: Math.round(Math.min(24, w * 0.16) + 4),
    }),
    buildGeometry: (w, h) => {
      const sx = Math.max(4, Math.min(22, w * 0.15));
      const sy = Math.max(4, Math.min(22, h * 0.24));
      return {
        fillPaths: [roundedRectPath(w, h, 2)],
        strokePaths: [
          `M ${n(sx)} 0 L ${n(sx)} ${n(h)}`,
          `M 0 ${n(sy)} L ${n(w)} ${n(sy)}`,
        ],
      };
    },
  },
  // ==================== 箭头与装饰（5） ====================
  {
    id: 'arrow-right',
    get label() { return t('board:shapes.items.arrow-right.label'); },
    category: 'arrows',
    defaultWidth: 132,
    defaultHeight: 56,
    get defaultText() { return t('board:shapes.items.arrow-right.defaultText'); },
    iconWidth: 20,
    iconHeight: 14,
    getTextPadding: (w, h) => ({
      top: Math.round(h * 0.24),
      right: Math.round(w * 0.3),
      bottom: Math.round(h * 0.24),
      left: 10,
    }),
    buildGeometry: (w, h) => {
      const headW = Math.min(w * 0.38, h * 0.72);
      const shaftTop = h * 0.24;
      const shaftBot = h * 0.76;
      return {
        fillPaths: [
          polygonPath([
            [0, shaftTop],
            [w - headW, shaftTop],
            [w - headW, 0],
            [w, h / 2],
            [w - headW, h],
            [w - headW, shaftBot],
            [0, shaftBot],
          ]),
        ],
      };
    },
  },
  {
    id: 'arrow-left',
    get label() { return t('board:shapes.items.arrow-left.label'); },
    category: 'arrows',
    defaultWidth: 132,
    defaultHeight: 56,
    get defaultText() { return t('board:shapes.items.arrow-left.defaultText'); },
    iconWidth: 20,
    iconHeight: 14,
    getTextPadding: (w, h) => ({
      top: Math.round(h * 0.24),
      right: 10,
      bottom: Math.round(h * 0.24),
      left: Math.round(w * 0.3),
    }),
    buildGeometry: (w, h) => {
      const headW = Math.min(w * 0.38, h * 0.72);
      const shaftTop = h * 0.24;
      const shaftBot = h * 0.76;
      return {
        fillPaths: [
          polygonPath([
            [w, shaftTop],
            [headW, shaftTop],
            [headW, 0],
            [0, h / 2],
            [headW, h],
            [headW, shaftBot],
            [w, shaftBot],
          ]),
        ],
      };
    },
  },
  {
    id: 'arrow-both',
    get label() { return t('board:shapes.items.arrow-both.label'); },
    category: 'arrows',
    defaultWidth: 140,
    defaultHeight: 56,
    get defaultText() { return t('board:shapes.items.arrow-both.defaultText'); },
    iconWidth: 22,
    iconHeight: 14,
    getTextPadding: (w, h) => ({
      top: Math.round(h * 0.24),
      right: Math.round(w * 0.22),
      bottom: Math.round(h * 0.24),
      left: Math.round(w * 0.22),
    }),
    buildGeometry: (w, h) => {
      const headW = Math.min(w * 0.28, h * 0.62);
      const shaftTop = h * 0.24;
      const shaftBot = h * 0.76;
      return {
        fillPaths: [
          polygonPath([
            [0, h / 2],
            [headW, 0],
            [headW, shaftTop],
            [w - headW, shaftTop],
            [w - headW, 0],
            [w, h / 2],
            [w - headW, h],
            [w - headW, shaftBot],
            [headW, shaftBot],
            [headW, h],
          ]),
        ],
      };
    },
  },
  {
    id: 'star',
    get label() { return t('board:shapes.items.star.label'); },
    category: 'arrows',
    defaultWidth: 120,
    defaultHeight: 116,
    defaultText: '',
    iconWidth: 18,
    iconHeight: 18,
    getTextPadding: (w, h) => ({
      top: Math.round(h * 0.3),
      right: Math.round(w * 0.24),
      bottom: Math.round(h * 0.24),
      left: Math.round(w * 0.24),
    }),
    buildGeometry: (w, h) => {
      const cx = w / 2;
      const cy = h / 2;
      const outerRx = w / 2;
      const outerRy = h / 2;
      const innerRx = outerRx * 0.42;
      const innerRy = outerRy * 0.42;
      const pts: Array<[number, number]> = [];
      for (let i = 0; i < 10; i += 1) {
        const angle = ((-90 + 36 * i) * Math.PI) / 180;
        const rx = i % 2 === 0 ? outerRx : innerRx;
        const ry = i % 2 === 0 ? outerRy : innerRy;
        pts.push([cx + rx * Math.cos(angle), cy + ry * Math.sin(angle)]);
      }
      return { fillPaths: [polygonPath(pts)] };
    },
  },
  {
    id: 'plus',
    get label() { return t('board:shapes.items.plus.label'); },
    category: 'arrows',
    defaultWidth: 110,
    defaultHeight: 110,
    defaultText: '',
    iconWidth: 18,
    iconHeight: 18,
    getTextPadding: (w, h) => ({
      top: Math.round(h * 0.25),
      right: Math.round(w * 0.12),
      bottom: Math.round(h * 0.25),
      left: Math.round(w * 0.12),
    }),
    buildGeometry: (w, h) => {
      const x1 = w * 0.32;
      const x2 = w * 0.68;
      const y1 = h * 0.32;
      const y2 = h * 0.68;
      return {
        fillPaths: [
          polygonPath([
            [x1, 0],
            [x2, 0],
            [x2, y1],
            [w, y1],
            [w, y2],
            [x2, y2],
            [x2, h],
            [x1, h],
            [x1, y2],
            [0, y2],
            [0, y1],
            [x1, y1],
          ]),
        ],
      };
    },
  },

  // ==================== 基础图形补充（10） ====================
  {
    id: 'circle',
    get label() { return t('board:shapes.items.circle.label'); },
    category: 'basic',
    defaultWidth: 108,
    defaultHeight: 108,
    get defaultText() { return t('board:shapes.items.circle.defaultText'); },
    iconWidth: 18,
    iconHeight: 18,
    getTextPadding: (w, h) => ({
      top: Math.round(h * 0.15),
      right: Math.round(w * 0.15),
      bottom: Math.round(h * 0.15),
      left: Math.round(w * 0.15),
    }),
    buildGeometry: (w, h) => {
      const r = Math.max(1, Math.min(w, h) / 2);
      return { fillPaths: [ellipsePath(w / 2, h / 2, r, r)] };
    },
  },
  {
    id: 'chevron',
    get label() { return t('board:shapes.items.chevron.label'); },
    category: 'basic',
    defaultWidth: 136,
    defaultHeight: 60,
    get defaultText() { return t('board:shapes.items.chevron.defaultText'); },
    iconWidth: 20,
    iconHeight: 14,
    getTextPadding: (w) => {
      const notch = Math.min(26, w * 0.18);
      return { top: 8, right: Math.round(notch + 6), bottom: 8, left: Math.round(notch + 6) };
    },
    buildGeometry: (w, h) => {
      const notch = Math.min(28, w * 0.2);
      return {
        fillPaths: [
          polygonPath([
            [0, 0],
            [w - notch, 0],
            [w, h / 2],
            [w - notch, h],
            [0, h],
            [notch, h / 2],
          ]),
        ],
      };
    },
  },
  {
    id: 'pentagon-arrow',
    get label() { return t('board:shapes.items.pentagon-arrow.label'); },
    category: 'basic',
    defaultWidth: 136,
    defaultHeight: 60,
    get defaultText() { return t('board:shapes.items.pentagon-arrow.defaultText'); },
    iconWidth: 20,
    iconHeight: 14,
    getTextPadding: (w) => {
      const tip = Math.min(26, w * 0.18);
      return { top: 8, right: Math.round(tip + 6), bottom: 8, left: 12 };
    },
    buildGeometry: (w, h) => {
      const tip = Math.min(28, w * 0.2);
      return {
        fillPaths: [
          polygonPath([
            [0, 0],
            [w - tip, 0],
            [w, h / 2],
            [w - tip, h],
            [0, h],
          ]),
        ],
      };
    },
  },
  {
    id: 'callout-oval',
    get label() { return t('board:shapes.items.callout-oval.label'); },
    category: 'basic',
    defaultWidth: 144,
    defaultHeight: 84,
    get defaultText() { return t('board:shapes.items.callout-oval.defaultText'); },
    iconWidth: 20,
    iconHeight: 16,
    getTextPadding: (w, h) => ({
      top: Math.round(h * 0.14),
      right: Math.round(w * 0.14),
      bottom: Math.round(h * 0.3),
      left: Math.round(w * 0.14),
    }),
    buildGeometry: (w, h, options) => ({
      fillPaths: [buildOvalCalloutPath(w, h, options?.tailTip)],
    }),
  },
  {
    id: 'callout',
    get label() { return t('board:shapes.items.callout.label'); },
    category: 'basic',
    defaultWidth: 144,
    defaultHeight: 84,
    get defaultText() { return t('board:shapes.items.callout.defaultText'); },
    iconWidth: 20,
    iconHeight: 17,
    getTextPadding: (_w, h) => ({
      top: 8,
      right: 12,
      bottom: Math.round(Math.max(14, h * 0.28)),
      left: 12,
    }),
    buildGeometry: (w, h, options) => ({
      fillPaths: [buildRectCalloutPath(w, h, options?.tailTip, 3)],
    }),
  },
  {
    id: 'right-triangle',
    get label() { return t('board:shapes.items.right-triangle.label'); },
    category: 'basic',
    defaultWidth: 120,
    defaultHeight: 96,
    defaultText: '',
    iconWidth: 18,
    iconHeight: 16,
    getTextPadding: (w, h) => ({
      top: Math.round(h * 0.52),
      right: Math.round(w * 0.36),
      bottom: Math.round(h * 0.06),
      left: Math.round(w * 0.08),
    }),
    buildGeometry: (w, h) => ({
      fillPaths: [
        polygonPath([
          [0, 0],
          [w, h],
          [0, h],
        ]),
      ],
    }),
  },
  {
    id: 'brace-left',
    get label() { return t('board:shapes.items.brace-left.label'); },
    category: 'basic',
    defaultWidth: 120,
    defaultHeight: 120,
    get defaultText() { return t('board:shapes.items.brace-left.defaultText'); },
    iconWidth: 14,
    iconHeight: 18,
    getTextPadding: (w) => ({ top: 8, right: Math.round(w * 0.34), bottom: 8, left: 6 }),
    buildGeometry: (w, h) => {
      const mid = h / 2;
      const bx = w * 0.78;
      const r = Math.min(12, w * 0.14, h * 0.16);
      const brace = [
        `M ${n(bx + r)} 0`,
        `Q ${n(bx)} 0 ${n(bx)} ${n(r)}`,
        `L ${n(bx)} ${n(mid - r)}`,
        `Q ${n(bx)} ${n(mid)} ${n(bx - r)} ${n(mid)}`,
        `Q ${n(bx)} ${n(mid)} ${n(bx)} ${n(mid + r)}`,
        `L ${n(bx)} ${n(h - r)}`,
        `Q ${n(bx)} ${n(h)} ${n(bx + r)} ${n(h)}`,
      ].join(' ');
      return { fillPaths: [], strokePaths: [brace] };
    },
  },
  {
    id: 'brace-right',
    get label() { return t('board:shapes.items.brace-right.label'); },
    category: 'basic',
    defaultWidth: 120,
    defaultHeight: 120,
    get defaultText() { return t('board:shapes.items.brace-right.defaultText'); },
    iconWidth: 14,
    iconHeight: 18,
    getTextPadding: (w) => ({ top: 8, right: 6, bottom: 8, left: Math.round(w * 0.34) }),
    buildGeometry: (w, h) => {
      const mid = h / 2;
      const bx = w * 0.22;
      const r = Math.min(12, w * 0.14, h * 0.16);
      const brace = [
        `M ${n(bx - r)} 0`,
        `Q ${n(bx)} 0 ${n(bx)} ${n(r)}`,
        `L ${n(bx)} ${n(mid - r)}`,
        `Q ${n(bx)} ${n(mid)} ${n(bx + r)} ${n(mid)}`,
        `Q ${n(bx)} ${n(mid)} ${n(bx)} ${n(mid + r)}`,
        `L ${n(bx)} ${n(h - r)}`,
        `Q ${n(bx)} ${n(h)} ${n(bx - r)} ${n(h)}`,
      ].join(' ');
      return { fillPaths: [], strokePaths: [brace] };
    },
  },
  {
    id: 'moon',
    get label() { return t('board:shapes.items.moon.label'); },
    category: 'basic',
    defaultWidth: 112,
    defaultHeight: 112,
    defaultText: '',
    iconWidth: 18,
    iconHeight: 18,
    disableText: true,
    getTextPadding: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
    buildGeometry: (w, h, options) => {
      const cx = w / 2;
      const cy = h / 2;
      const outerR = Math.max(2, Math.min(w, h) / 2);
      const innerR = outerR * getRingArcInnerRatio(options?.ringInnerRatio);
      // 缺口在右上象限（从顶部 270° 逆时针 270° 到右侧 0°）
      const d = [
        `M ${n(cx)} ${n(cy - outerR)}`,
        `A ${n(outerR)} ${n(outerR)} 0 1 0 ${n(cx + outerR)} ${n(cy)}`,
        `L ${n(cx + innerR)} ${n(cy)}`,
        `A ${n(innerR)} ${n(innerR)} 0 1 1 ${n(cx)} ${n(cy - innerR)}`,
        'Z',
      ].join(' ');
      return { fillPaths: [d] };
    },
  },
  {
    id: 'pie-three-quarter',
    get label() { return t('board:shapes.items.pie-three-quarter.label'); },
    category: 'basic',
    defaultWidth: 108,
    defaultHeight: 108,
    defaultText: '',
    iconWidth: 18,
    iconHeight: 18,
    disableText: true,
    getTextPadding: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
    buildGeometry: (w, h) => {
      const r = Math.max(2, Math.min(w, h) / 2);
      const cx = w / 2;
      const cy = h / 2;
      const d = [
        `M ${n(cx)} ${n(cy)}`,
        `L ${n(cx)} ${n(cy - r)}`,
        `A ${n(r)} ${n(r)} 0 1 0 ${n(cx + r)} ${n(cy)}`,
        'Z',
      ].join(' ');
      return { fillPaths: [d] };
    },
  },
  {
    id: 'cube',
    get label() { return t('board:shapes.items.cube.label'); },
    category: 'basic',
    defaultWidth: 120,
    defaultHeight: 96,
    get defaultText() { return t('board:shapes.items.cube.defaultText'); },
    iconWidth: 18,
    iconHeight: 16,
    getTextPadding: (w, h) => {
      const d = Math.min(20, Math.min(w, h) * 0.22);
      return { top: Math.round(d + 6), right: Math.round(d + 8), bottom: 8, left: 10 };
    },
    buildGeometry: (w, h) => {
      const d = Math.max(3, Math.min(22, Math.min(w, h) * 0.22));
      const body = polygonPath([
        [0, d],
        [d, 0],
        [w, 0],
        [w, h - d],
        [w - d, h],
        [0, h],
      ]);
      const edges = [
        `M 0 ${n(d)} L ${n(w - d)} ${n(d)} L ${n(w)} 0`,
        `M ${n(w - d)} ${n(d)} L ${n(w - d)} ${n(h)}`,
      ];
      return { fillPaths: [body], strokePaths: edges };
    },
  },

  // ==================== 流程图补充（4） ====================
  {
    id: 'cylinder-h',
    get label() { return t('board:shapes.items.cylinder-h.label'); },
    category: 'flowchart',
    defaultWidth: 132,
    defaultHeight: 80,
    get defaultText() { return t('board:shapes.items.cylinder-h.defaultText'); },
    iconWidth: 20,
    iconHeight: 15,
    getTextPadding: (w) => {
      const rx = Math.max(8, Math.min(22, w * 0.2));
      return { top: 8, right: Math.round(rx + 6), bottom: 8, left: 10 };
    },
    buildGeometry: horizontalCylinderGeom,
  },
  {
    id: 'trapezoid-inv',
    get label() { return t('board:shapes.items.trapezoid-inv.label'); },
    category: 'flowchart',
    defaultWidth: 136,
    defaultHeight: 68,
    get defaultText() { return t('board:shapes.items.trapezoid-inv.defaultText'); },
    iconWidth: 20,
    iconHeight: 14,
    getTextPadding: (w) => {
      const inset = Math.min(22, w * 0.16);
      return { top: 8, right: Math.round(inset + 6), bottom: 8, left: Math.round(inset + 6) };
    },
    buildGeometry: (w, h) => {
      const inset = Math.min(24, w * 0.18);
      return {
        fillPaths: [
          polygonPath([
            [0, 0],
            [w, 0],
            [w - inset, h],
            [inset, h],
          ]),
        ],
      };
    },
  },
  {
    id: 'off-page',
    get label() { return t('board:shapes.items.off-page.label'); },
    category: 'flowchart',
    defaultWidth: 120,
    defaultHeight: 112,
    get defaultText() { return t('board:shapes.items.off-page.defaultText'); },
    iconWidth: 16,
    iconHeight: 17,
    getTextPadding: (_w, h) => ({
      top: 8,
      right: 10,
      bottom: Math.round(h * 0.28),
      left: 10,
    }),
    buildGeometry: (w, h) => ({
      fillPaths: [
        polygonPath([
          [0, 0],
          [w, 0],
          [w, h * 0.68],
          [w / 2, h],
          [0, h * 0.68],
        ]),
      ],
    }),
  },
  {
    id: 'sequential-data',
    get label() { return t('board:shapes.items.sequential-data.label'); },
    category: 'flowchart',
    defaultWidth: 120,
    defaultHeight: 108,
    get defaultText() { return t('board:shapes.items.sequential-data.defaultText'); },
    iconWidth: 18,
    iconHeight: 16,
    getTextPadding: (w, h) => ({
      top: Math.round(h * 0.18),
      right: Math.round(w * 0.18),
      bottom: Math.round(h * 0.18),
      left: Math.round(w * 0.18),
    }),
    buildGeometry: (w, h) => {
      const r = Math.max(2, Math.min(w, h) / 2);
      const cx = w / 2;
      const cy = h / 2;
      return {
        fillPaths: [ellipsePath(cx, cy, r, r)],
        strokePaths: [`M ${n(cx)} ${n(cy + r)} L ${n(cx + r * 1.05)} ${n(cy + r)}`],
      };
    },
  },

  // ==================== 装饰补充（3） ====================
  {
    id: 'star-4',
    get label() { return t('board:shapes.items.star-4.label'); },
    category: 'arrows',
    defaultWidth: 112,
    defaultHeight: 112,
    defaultText: '',
    iconWidth: 18,
    iconHeight: 18,
    getTextPadding: (w, h) => ({
      top: Math.round(h * 0.3),
      right: Math.round(w * 0.3),
      bottom: Math.round(h * 0.3),
      left: Math.round(w * 0.3),
    }),
    buildGeometry: (w, h) => ({ fillPaths: [regularStar(w, h, 4, 0.28)] }),
  },
  {
    id: 'star-6',
    get label() { return t('board:shapes.items.star-6.label'); },
    category: 'arrows',
    defaultWidth: 116,
    defaultHeight: 116,
    defaultText: '',
    iconWidth: 18,
    iconHeight: 18,
    getTextPadding: (w, h) => ({
      top: Math.round(h * 0.28),
      right: Math.round(w * 0.28),
      bottom: Math.round(h * 0.28),
      left: Math.round(w * 0.28),
    }),
    buildGeometry: (w, h) => ({ fillPaths: [regularStar(w, h, 6, 0.56)] }),
  },
  {
    id: 'burst',
    get label() { return t('board:shapes.items.burst.label'); },
    category: 'arrows',
    defaultWidth: 128,
    defaultHeight: 96,
    get defaultText() { return t('board:shapes.items.burst.defaultText'); },
    iconWidth: 20,
    iconHeight: 16,
    getTextPadding: (w, h) => ({
      top: Math.round(h * 0.26),
      right: Math.round(w * 0.22),
      bottom: Math.round(h * 0.26),
      left: Math.round(w * 0.22),
    }),
    buildGeometry: (w, h) => ({ fillPaths: [regularStar(w, h, 14, 0.66)] }),
  },

  // ==================== 类图（3） ====================
  {
    id: 'uml-class',
    get label() { return t('board:shapes.items.uml-class.label'); },
    category: 'uml-class',
    defaultWidth: 156,
    defaultHeight: 112,
    defaultText: 'ClassName',
    iconWidth: 18,
    iconHeight: 16,
    getTextPadding: () => ({ top: 4, right: 8, bottom: 8, left: 8 }),
    buildGeometry: (w, h) => ({
      fillPaths: [roundedRectPath(w, h, 2)],
      strokePaths: [
        `M 0 ${n(h * 0.32)} L ${n(w)} ${n(h * 0.32)}`,
        `M 0 ${n(h * 0.66)} L ${n(w)} ${n(h * 0.66)}`,
      ],
    }),
  },
  {
    id: 'uml-class-2',
    get label() { return t('board:shapes.items.uml-class-2.label'); },
    category: 'uml-class',
    defaultWidth: 156,
    defaultHeight: 96,
    defaultText: 'ClassName',
    iconWidth: 18,
    iconHeight: 15,
    getTextPadding: () => ({ top: 4, right: 8, bottom: 8, left: 8 }),
    buildGeometry: (w, h) => ({
      fillPaths: [roundedRectPath(w, h, 2)],
      strokePaths: [`M 0 ${n(h * 0.36)} L ${n(w)} ${n(h * 0.36)}`],
    }),
  },
  {
    id: 'uml-package',
    get label() { return t('board:shapes.items.uml-package.label'); },
    category: 'uml-class',
    defaultWidth: 144,
    defaultHeight: 96,
    defaultText: 'Package',
    iconWidth: 18,
    iconHeight: 15,
    getTextPadding: (_w, h) => ({
      top: Math.round(Math.max(12, h * 0.22)),
      right: 12,
      bottom: 8,
      left: 12,
    }),
    buildGeometry: (w, h) => ({ fillPaths: [folderPath(w, h)] }),
  },

  // ==================== 时序图（10） ====================
  {
    id: 'seq-actor',
    get label() { return t('board:shapes.items.seq-actor.label'); },
    category: 'sequence',
    defaultWidth: 80,
    defaultHeight: 196,
    get defaultText() { return t('board:shapes.items.seq-actor.defaultText'); },
    iconWidth: 12,
    iconHeight: 20,
    getTextPadding: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
    buildGeometry: (w, h) => {
      const cx = w / 2;
      const isIcon = h <= 30;
      const headR = Math.max(1.8, isIcon ? Math.min(w * 0.22, h * 0.085) : Math.min(w * 0.19, 16));
      const headCy = headR + 1;
      const neckY = headCy + headR;
      const armY = neckY + headR * 0.85;
      const hipY = neckY + headR * 2.3;
      const footY = hipY + headR * 1.4;
      const labelY = Math.round(footY + 6);
      const lineStartY = isIcon ? footY + 2 : Math.min(h, labelY + 22);
      return {
        fillPaths: [ellipsePath(cx, headCy, headR, headR)],
        strokePaths: [
          `M ${n(cx)} ${n(neckY)} L ${n(cx)} ${n(hipY)}`,
          `M ${n(cx - headR * 1.5)} ${n(armY)} L ${n(cx + headR * 1.5)} ${n(armY)}`,
          `M ${n(cx)} ${n(hipY)} L ${n(cx - headR * 1.15)} ${n(footY)}`,
          `M ${n(cx)} ${n(hipY)} L ${n(cx + headR * 1.15)} ${n(footY)}`,
        ],
        dashedStrokePaths:
          h > lineStartY ? [`M ${n(cx)} ${n(lineStartY)} L ${n(cx)} ${n(h)}`] : [],
        externalBottomLabel: true,
        externalLabelY: labelY,
      };
    },
  },
  {
    id: 'seq-object',
    get label() { return t('board:shapes.items.seq-object.label'); },
    category: 'sequence',
    defaultWidth: 120,
    defaultHeight: 180,
    defaultText: 'Object',
    iconWidth: 18,
    iconHeight: 20,
    getTextPadding: (w, h) => {
      const boxH = h <= 30 ? h * 0.34 : Math.min(44, Math.max(32, w * 0.36));
      return {
        top: 4,
        right: 6,
        bottom: Math.round(Math.max(0, h - boxH + 4)),
        left: 6,
      };
    },
    buildGeometry: (w, h) => {
      const boxH = h <= 30 ? Math.max(6, h * 0.34) : Math.min(44, Math.max(32, w * 0.36));
      return {
        fillPaths: [roundedRectPath(w, boxH, 2)],
        dashedStrokePaths: h > boxH ? [`M ${n(w / 2)} ${n(boxH)} L ${n(w / 2)} ${n(h)}`] : [],
      };
    },
  },
  {
    id: 'seq-db',
    get label() { return t('board:shapes.items.seq-db.label'); },
    category: 'sequence',
    defaultWidth: 88,
    defaultHeight: 180,
    defaultText: 'DB',
    iconWidth: 14,
    iconHeight: 20,
    getTextPadding: (w, h) => {
      const bh = h <= 30 ? h * 0.38 : Math.min(54, Math.max(40, w * 0.56));
      const ry = Math.max(1.5, Math.min(8, bh * 0.22));
      return {
        top: Math.round(ry * 2 + 2),
        right: 6,
        bottom: Math.round(Math.max(0, h - bh)),
        left: 6,
      };
    },
    buildGeometry: (w, h) => {
      const bh = h <= 30 ? Math.max(8, h * 0.38) : Math.min(54, Math.max(40, w * 0.56));
      const rx = w / 2;
      const ry = Math.max(1.5, Math.min(8, bh * 0.22));
      const body = [
        `M 0 ${n(ry)}`,
        `A ${n(rx)} ${n(ry)} 0 0 1 ${n(w)} ${n(ry)}`,
        `L ${n(w)} ${n(bh - ry)}`,
        `A ${n(rx)} ${n(ry)} 0 0 1 0 ${n(bh - ry)}`,
        'Z',
      ].join(' ');
      return {
        fillPaths: [body],
        strokePaths: [`M 0 ${n(ry)} A ${n(rx)} ${n(ry)} 0 0 0 ${n(w)} ${n(ry)}`],
        dashedStrokePaths: h > bh ? [`M ${n(w / 2)} ${n(bh)} L ${n(w / 2)} ${n(h)}`] : [],
      };
    },
  },
  {
    id: 'seq-storage',
    get label() { return t('board:shapes.items.seq-storage.label'); },
    category: 'sequence',
    defaultWidth: 100,
    defaultHeight: 180,
    defaultText: 'Store',
    iconWidth: 16,
    iconHeight: 20,
    getTextPadding: (w, h) => {
      const bh = h <= 30 ? h * 0.36 : Math.min(48, Math.max(36, w * 0.44));
      return {
        top: 4,
        right: 12,
        bottom: Math.round(Math.max(0, h - bh + 4)),
        left: 6,
      };
    },
    buildGeometry: (w, h) => {
      const bh = h <= 30 ? Math.max(8, h * 0.36) : Math.min(48, Math.max(36, w * 0.44));
      const rx = Math.max(1.5, Math.min(8, w * 0.18));
      const ry = bh / 2;
      const body = [
        `M ${n(rx)} 0`,
        `L ${n(w - rx)} 0`,
        `A ${n(rx)} ${n(ry)} 0 0 1 ${n(w - rx)} ${n(bh)}`,
        `L ${n(rx)} ${n(bh)}`,
        `A ${n(rx)} ${n(ry)} 0 0 1 ${n(rx)} 0`,
        'Z',
      ].join(' ');
      return {
        fillPaths: [body],
        strokePaths: [`M ${n(w - rx)} 0 A ${n(rx)} ${n(ry)} 0 0 0 ${n(w - rx)} ${n(bh)}`],
        dashedStrokePaths: h > bh ? [`M ${n(w / 2)} ${n(bh)} L ${n(w / 2)} ${n(h)}`] : [],
      };
    },
  },
  {
    id: 'seq-boundary',
    get label() { return t('board:shapes.items.seq-boundary.label'); },
    category: 'sequence',
    defaultWidth: 96,
    defaultHeight: 188,
    defaultText: 'Boundary',
    iconWidth: 16,
    iconHeight: 20,
    getTextPadding: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
    buildGeometry: (w, h) => {
      const isIcon = h <= 30;
      const r = Math.max(3, isIcon ? Math.min(w * 0.3, h * 0.18) : Math.min(w * 0.25, 22));
      const cx = w * 0.56;
      const cy = r + 1;
      const leftX = Math.max(1, cx - r - w * 0.18);
      const headBottom = cy + r;
      const labelY = Math.round(headBottom + 6);
      const lineStartY = isIcon ? headBottom : Math.min(h, labelY + 22);
      return {
        fillPaths: [ellipsePath(cx, cy, r, r)],
        strokePaths: [
          `M ${n(leftX)} ${n(cy - r * 0.85)} L ${n(leftX)} ${n(cy + r * 0.85)}`,
          `M ${n(leftX)} ${n(cy)} L ${n(cx - r)} ${n(cy)}`,
        ],
        dashedStrokePaths:
          h > lineStartY ? [`M ${n(cx)} ${n(lineStartY)} L ${n(cx)} ${n(h)}`] : [],
        externalBottomLabel: true,
        externalLabelY: labelY,
      };
    },
  },
  {
    id: 'seq-control',
    get label() { return t('board:shapes.items.seq-control.label'); },
    category: 'sequence',
    defaultWidth: 88,
    defaultHeight: 188,
    defaultText: 'Control',
    iconWidth: 14,
    iconHeight: 20,
    getTextPadding: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
    buildGeometry: (w, h) => {
      const isIcon = h <= 30;
      const r = Math.max(3, isIcon ? Math.min(w * 0.32, h * 0.18) : Math.min(w * 0.26, 22));
      const cx = w / 2;
      const cy = r + 3;
      const headBottom = cy + r;
      const labelY = Math.round(headBottom + 6);
      const lineStartY = isIcon ? headBottom : Math.min(h, labelY + 22);
      return {
        fillPaths: [ellipsePath(cx, cy, r, r)],
        strokePaths: [
          `M ${n(cx - r * 0.2)} ${n(cy - r)} L ${n(cx + r * 0.25)} ${n(cy - r - 2.5)}`,
          `M ${n(cx - r * 0.2)} ${n(cy - r)} L ${n(cx + r * 0.25)} ${n(cy - r + 2.5)}`,
        ],
        dashedStrokePaths:
          h > lineStartY ? [`M ${n(cx)} ${n(lineStartY)} L ${n(cx)} ${n(h)}`] : [],
        externalBottomLabel: true,
        externalLabelY: labelY,
      };
    },
  },
  {
    id: 'seq-entity',
    get label() { return t('board:shapes.items.seq-entity.label'); },
    category: 'sequence',
    defaultWidth: 88,
    defaultHeight: 188,
    defaultText: 'Entity',
    iconWidth: 14,
    iconHeight: 20,
    getTextPadding: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
    buildGeometry: (w, h) => {
      const isIcon = h <= 30;
      const r = Math.max(3, isIcon ? Math.min(w * 0.32, h * 0.18) : Math.min(w * 0.26, 22));
      const cx = w / 2;
      const cy = r + 1;
      const bottomY = cy + r;
      const labelY = Math.round(bottomY + 6);
      const lineStartY = isIcon ? bottomY : Math.min(h, labelY + 22);
      return {
        fillPaths: [ellipsePath(cx, cy, r, r)],
        strokePaths: [`M ${n(cx - r)} ${n(bottomY)} L ${n(cx + r)} ${n(bottomY)}`],
        dashedStrokePaths:
          h > lineStartY ? [`M ${n(cx)} ${n(lineStartY)} L ${n(cx)} ${n(h)}`] : [],
        externalBottomLabel: true,
        externalLabelY: labelY,
      };
    },
  },
  {
    id: 'seq-multi-object',
    get label() { return t('board:shapes.items.seq-multi-object.label'); },
    category: 'sequence',
    defaultWidth: 126,
    defaultHeight: 180,
    defaultText: 'Objects',
    iconWidth: 18,
    iconHeight: 20,
    getTextPadding: (w, h) => {
      const off = Math.max(2, Math.min(8, w * 0.08));
      const bh = h <= 30 ? h * 0.3 : Math.min(40, Math.max(28, w * 0.32));
      return {
        top: Math.round(off + 2),
        right: Math.round(off + 4),
        bottom: Math.round(Math.max(0, h - (bh + off) + 2)),
        left: 6,
      };
    },
    buildGeometry: (w, h) => {
      const off = Math.max(2, Math.min(8, w * 0.08));
      const bw = w - off;
      const bh = h <= 30 ? Math.max(6, h * 0.3) : Math.min(40, Math.max(28, w * 0.32));
      const back = `M ${n(off)} 0 L ${n(w)} 0 L ${n(w)} ${n(bh)} L ${n(off)} ${n(bh)} Z`;
      const front = `M 0 ${n(off)} L ${n(bw)} ${n(off)} L ${n(bw)} ${n(bh + off)} L 0 ${n(bh + off)} Z`;
      return {
        fillPaths: [back, front],
        dashedStrokePaths:
          h > bh + off ? [`M ${n(bw / 2)} ${n(bh + off)} L ${n(bw / 2)} ${n(h)}`] : [],
      };
    },
  },
  {
    id: 'activation-bar',
    get label() { return t('board:shapes.items.activation-bar.label'); },
    category: 'sequence',
    defaultWidth: 20,
    defaultHeight: 96,
    defaultText: '',
    iconWidth: 8,
    iconHeight: 18,
    getTextPadding: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
    buildGeometry: (w, h) => ({
      fillPaths: [],
      solidPaths: [roundedRectPath(w, h, Math.min(3, w / 4))],
    }),
  },
  {
    id: 'uml-frame',
    get label() { return t('board:shapes.items.uml-frame.label'); },
    category: 'sequence',
    defaultWidth: 180,
    defaultHeight: 120,
    defaultText: 'alt / loop',
    iconWidth: 20,
    iconHeight: 15,
    getTextPadding: () => ({ top: 10, right: 12, bottom: 10, left: 12 }),
    buildGeometry: (w, h) => {
      const tabW = Math.min(w * 0.46, 84);
      const tabH = Math.min(h * 0.24, 28);
      const cut = Math.min(8, tabH * 0.45);
      return {
        fillPaths: [roundedRectPath(w, h, 2)],
        strokePaths: [
          `M 0 ${n(tabH)} L ${n(tabW - cut)} ${n(tabH)} L ${n(tabW)} ${n(tabH - cut)} L ${n(tabW)} 0`,
        ],
      };
    },
  },

  // ==================== 数据流图（4） ====================
  {
    id: 'dfd-process',
    get label() { return t('board:shapes.items.dfd-process.label'); },
    category: 'dfd',
    defaultWidth: 136,
    defaultHeight: 84,
    get defaultText() { return t('board:shapes.items.dfd-process.defaultText'); },
    iconWidth: 18,
    iconHeight: 15,
    getTextPadding: (_w, h) => ({
      top: Math.round(h * 0.34),
      right: 10,
      bottom: 8,
      left: 10,
    }),
    buildGeometry: (w, h) => ({
      fillPaths: [roundedRectPath(w, h, 4)],
      strokePaths: [`M 0 ${n(h * 0.3)} L ${n(w)} ${n(h * 0.3)}`],
    }),
  },
  {
    id: 'dfd-store-open',
    get label() { return t('board:shapes.items.dfd-store-open.label'); },
    category: 'dfd',
    defaultWidth: 136,
    defaultHeight: 64,
    get defaultText() { return t('board:shapes.items.dfd-store-open.defaultText'); },
    iconWidth: 20,
    iconHeight: 12,
    getTextPadding: defaultPad,
    buildGeometry: (w, h) => ({
      fillPaths: [],
      strokePaths: [`M 0 0 L ${n(w)} 0`, `M 0 ${n(h)} L ${n(w)} ${n(h)}`],
    }),
  },
  {
    id: 'dfd-store-left',
    get label() { return t('board:shapes.items.dfd-store-left.label'); },
    category: 'dfd',
    defaultWidth: 136,
    defaultHeight: 68,
    get defaultText() { return t('board:shapes.items.dfd-store-left.defaultText'); },
    iconWidth: 20,
    iconHeight: 13,
    getTextPadding: (w) => ({
      top: 8,
      right: 10,
      bottom: 8,
      left: Math.round(Math.min(36, w * 0.24) + 6),
    }),
    buildGeometry: (w, h) => {
      const splitX = Math.max(4, Math.min(34, w * 0.24));
      return {
        fillPaths: [],
        strokePaths: [
          `M ${n(w)} 0 L 0 0 L 0 ${n(h)} L ${n(w)} ${n(h)}`,
          `M ${n(splitX)} 0 L ${n(splitX)} ${n(h)}`,
        ],
      };
    },
  },
  {
    id: 'dfd-store-u',
    get label() { return t('board:shapes.items.dfd-store-u.label'); },
    category: 'dfd',
    defaultWidth: 136,
    defaultHeight: 68,
    get defaultText() { return t('board:shapes.items.dfd-store-u.defaultText'); },
    iconWidth: 20,
    iconHeight: 13,
    getTextPadding: defaultPad,
    buildGeometry: (w, h) => ({
      fillPaths: [],
      strokePaths: [`M ${n(w)} 0 L 0 0 L 0 ${n(h)} L ${n(w)} ${n(h)}`],
    }),
  },

  // ==================== 实体关系图（4） ====================
  {
    id: 'er-table',
    get label() { return t('board:shapes.items.er-table.label'); },
    category: 'er',
    defaultWidth: 152,
    defaultHeight: 104,
    defaultText: 'Entity',
    iconWidth: 18,
    iconHeight: 15,
    getTextPadding: () => ({ top: 4, right: 8, bottom: 8, left: 8 }),
    buildGeometry: (w, h) => ({
      fillPaths: [roundedRectPath(w, h, 2)],
      strokePaths: [`M 0 ${n(h * 0.34)} L ${n(w)} ${n(h * 0.34)}`],
    }),
  },
  {
    id: 'er-table-2',
    get label() { return t('board:shapes.items.er-table-2.label'); },
    category: 'er',
    defaultWidth: 160,
    defaultHeight: 104,
    defaultText: 'Entity',
    iconWidth: 18,
    iconHeight: 15,
    getTextPadding: () => ({ top: 4, right: 8, bottom: 8, left: 8 }),
    buildGeometry: (w, h) => ({
      fillPaths: [roundedRectPath(w, h, 2)],
      strokePaths: [
        `M 0 ${n(h * 0.34)} L ${n(w)} ${n(h * 0.34)}`,
        `M ${n(w * 0.3)} ${n(h * 0.34)} L ${n(w * 0.3)} ${n(h)}`,
      ],
    }),
  },
  {
    id: 'er-table-split',
    get label() { return t('board:shapes.items.er-table-split.label'); },
    category: 'er',
    defaultWidth: 160,
    defaultHeight: 104,
    defaultText: 'Entity',
    iconWidth: 18,
    iconHeight: 15,
    getTextPadding: () => ({ top: 4, right: 8, bottom: 8, left: 8 }),
    buildGeometry: (w, h) => ({
      fillPaths: [roundedRectPath(w, h, 2)],
      strokePaths: [
        `M 0 ${n(h * 0.34)} L ${n(w)} ${n(h * 0.34)}`,
        `M ${n(w * 0.5)} ${n(h * 0.34)} L ${n(w * 0.5)} ${n(h)}`,
      ],
    }),
  },
  {
    id: 'er-table-3',
    get label() { return t('board:shapes.items.er-table-3.label'); },
    category: 'er',
    defaultWidth: 168,
    defaultHeight: 104,
    defaultText: 'Entity',
    iconWidth: 18,
    iconHeight: 15,
    getTextPadding: () => ({ top: 4, right: 8, bottom: 8, left: 8 }),
    buildGeometry: (w, h) => ({
      fillPaths: [roundedRectPath(w, h, 2)],
      strokePaths: [
        `M 0 ${n(h * 0.34)} L ${n(w)} ${n(h * 0.34)}`,
        `M ${n(w * 0.33)} ${n(h * 0.34)} L ${n(w * 0.33)} ${n(h)}`,
        `M ${n(w * 0.67)} ${n(h * 0.34)} L ${n(w * 0.67)} ${n(h)}`,
      ],
    }),
  },

  // ==================== 组件图（5） ====================
  {
    id: 'uml-component',
    get label() { return t('board:shapes.items.uml-component.label'); },
    category: 'component',
    defaultWidth: 148,
    defaultHeight: 84,
    defaultText: 'Component',
    iconWidth: 20,
    iconHeight: 15,
    getTextPadding: (w) => ({
      top: 8,
      right: 12,
      bottom: 8,
      left: Math.round(Math.min(24, w * 0.18) + 8),
    }),
    buildGeometry: (w, h) => {
      const boxX = Math.max(3, w * 0.12);
      const body = `M ${n(boxX)} 0 L ${n(w)} 0 L ${n(w)} ${n(h)} L ${n(boxX)} ${n(h)} Z`;
      const tw = boxX * 2;
      const th = Math.max(3, h * 0.2);
      const tab1 = `M 0 ${n(h * 0.2)} L ${n(tw)} ${n(h * 0.2)} L ${n(tw)} ${n(h * 0.2 + th)} L 0 ${n(h * 0.2 + th)} Z`;
      const tab2 = `M 0 ${n(h * 0.6)} L ${n(tw)} ${n(h * 0.6)} L ${n(tw)} ${n(h * 0.6 + th)} L 0 ${n(h * 0.6 + th)} Z`;
      return { fillPaths: [body, tab1, tab2] };
    },
  },
  {
    id: 'uml-component-alt',
    get label() { return t('board:shapes.items.uml-component-alt.label'); },
    category: 'component',
    defaultWidth: 148,
    defaultHeight: 84,
    defaultText: 'Component',
    iconWidth: 20,
    iconHeight: 15,
    getTextPadding: (_w, h) => ({
      top: Math.round(Math.min(24, h * 0.28)),
      right: 12,
      bottom: 8,
      left: 12,
    }),
    buildGeometry: (w, h) => {
      const icW = Math.max(4, Math.min(18, w * 0.14));
      const icH = Math.max(4, Math.min(20, h * 0.24));
      const ox = w - icW - Math.max(3, w * 0.06);
      const oy = Math.max(2, h * 0.12);
      const badge = `M ${n(ox)} ${n(oy)} L ${n(ox + icW)} ${n(oy)} L ${n(ox + icW)} ${n(oy + icH)} L ${n(ox)} ${n(oy + icH)} Z`;
      return {
        fillPaths: [roundedRectPath(w, h, 2), badge],
      };
    },
  },
  {
    id: 'uml-provided-interface',
    get label() { return t('board:shapes.items.uml-provided-interface.label'); },
    category: 'component',
    defaultWidth: 92,
    defaultHeight: 56,
    defaultText: 'Interface',
    iconWidth: 20,
    iconHeight: 14,
    getTextPadding: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
    buildGeometry: (w, h) => {
      const r = Math.max(3, Math.min(h * 0.42, w * 0.28));
      const cx = w - r - 2;
      const cy = h / 2;
      return {
        fillPaths: [ellipsePath(cx, cy, r, r)],
        strokePaths: [`M 0 ${n(cy)} L ${n(cx - r)} ${n(cy)}`],
        externalBottomLabel: true,
      };
    },
  },
  {
    id: 'uml-interface-pair',
    get label() { return t('board:shapes.items.uml-interface-pair.label'); },
    category: 'component',
    defaultWidth: 96,
    defaultHeight: 56,
    defaultText: 'Interface',
    iconWidth: 20,
    iconHeight: 16,
    getTextPadding: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
    buildGeometry: (w, h) => {
      const r = Math.max(3, Math.min(h * 0.28, w * 0.2));
      const outerR = r * 1.65;
      const cx = w / 2;
      const cy = h / 2;
      const arc = `M ${n(cx)} ${n(cy - outerR)} A ${n(outerR)} ${n(outerR)} 0 0 1 ${n(cx)} ${n(cy + outerR)}`;
      return {
        fillPaths: [ellipsePath(cx, cy, r, r)],
        strokePaths: [
          `M 0 ${n(cy)} L ${n(cx - r)} ${n(cy)}`,
          arc,
          `M ${n(cx + outerR)} ${n(cy)} L ${n(w)} ${n(cy)}`,
        ],
        externalBottomLabel: true,
      };
    },
  },
  {
    id: 'uml-required-interface',
    get label() { return t('board:shapes.items.uml-required-interface.label'); },
    category: 'component',
    defaultWidth: 92,
    defaultHeight: 56,
    defaultText: 'Required',
    iconWidth: 20,
    iconHeight: 14,
    getTextPadding: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
    buildGeometry: (w, h) => {
      const r = Math.max(3, Math.min(h * 0.42, w * 0.28));
      const cx = w * 0.34;
      const cy = h / 2;
      const arc = `M ${n(cx)} ${n(cy - r)} A ${n(r)} ${n(r)} 0 0 1 ${n(cx)} ${n(cy + r)}`;
      return {
        fillPaths: [],
        strokePaths: [arc, `M ${n(cx + r)} ${n(cy)} L ${n(w)} ${n(cy)}`],
        externalBottomLabel: true,
      };
    },
  },

  // ==================== 状态图（3） ====================
  {
    id: 'state-start',
    get label() { return t('board:shapes.items.state-start.label'); },
    category: 'state',
    defaultWidth: 44,
    defaultHeight: 44,
    defaultText: '',
    iconWidth: 16,
    iconHeight: 16,
    getTextPadding: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
    buildGeometry: (w, h) => {
      const r = Math.max(2, Math.min(w, h) / 2);
      return {
        fillPaths: [],
        solidPaths: [ellipsePath(w / 2, h / 2, r, r)],
      };
    },
  },
  {
    id: 'state-end',
    get label() { return t('board:shapes.items.state-end.label'); },
    category: 'state',
    defaultWidth: 48,
    defaultHeight: 48,
    defaultText: '',
    iconWidth: 17,
    iconHeight: 17,
    getTextPadding: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
    buildGeometry: (w, h) => {
      const r = Math.max(2, Math.min(w, h) / 2);
      const innerR = r * 0.6;
      return {
        fillPaths: [ellipsePath(w / 2, h / 2, r, r)],
        solidPaths: [ellipsePath(w / 2, h / 2, innerR, innerR)],
      };
    },
  },
  {
    id: 'state-fork',
    get label() { return t('board:shapes.items.state-fork.label'); },
    category: 'state',
    defaultWidth: 120,
    defaultHeight: 14,
    defaultText: '',
    iconWidth: 20,
    iconHeight: 6,
    getTextPadding: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
    buildGeometry: (w, h) => ({
      fillPaths: [],
      solidPaths: [roundedRectPath(w, h, Math.min(4, h / 2))],
    }),
  },
] as const;

export const SHAPE_DEFINITION_MAP: ReadonlyMap<BoardShapeVariant, ShapeDefinition> = new Map(
  SHAPE_DEFINITIONS.map((def) => [def.id, def])
);

export const VALID_SHAPE_VARIANT_SET: ReadonlySet<BoardShapeVariant> = new Set(
  SHAPE_DEFINITIONS.map((def) => def.id)
);

export function getShapeDefinition(variant: BoardShapeVariant): ShapeDefinition {
  return SHAPE_DEFINITION_MAP.get(variant) ?? SHAPE_DEFINITIONS[0]!;
}

export function isValidShapeVariant(value: unknown): value is BoardShapeVariant {
  return typeof value === 'string' && VALID_SHAPE_VARIANT_SET.has(value as BoardShapeVariant);
}
