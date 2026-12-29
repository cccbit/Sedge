import type {
  BoardConnectorElement,
  BoardElement,
  BoardMermaidElement,
  BoardMermaidStyleMode,
  BoardPathElement,
  BoardSectionElement,
  BoardShapeElement,
  BoardStickyElement,
  BoardTableElement,
  BoardTextElement,
  ConnectorArrowHead,
  ConnectorRouting,
} from './types';

export interface BoardCopiedTextStyle {
  readonly color?: string;
  readonly fontSize?: number;
  readonly fontWeight?: 'normal' | 'medium' | 'semibold' | 'bold';
  readonly backgroundColor?: string;
  readonly italic?: boolean;
  readonly underline?: boolean;
  readonly strikethrough?: boolean;
  readonly blockType?: 'plain' | 'quote';
  readonly align?: 'left' | 'center' | 'right';
}

export interface BoardStyleSnapshot {
  readonly sourceType:
    | 'shape'
    | 'sticky'
    | 'text'
    | 'connector'
    | 'section'
    | 'path'
    | 'table'
    | 'mermaid';
  readonly fill?: string;
  readonly stroke?: string;
  readonly strokeWidth?: number;
  readonly hasDash?: boolean;
  readonly dash?: number[];
  readonly opacity?: number;
  readonly routing?: ConnectorRouting;
  readonly startArrow?: ConnectorArrowHead;
  readonly endArrow?: ConnectorArrowHead;
  readonly labelOrientation?: 'horizontal' | 'aligned';
  readonly mermaidStyleMode?: BoardMermaidStyleMode;
  readonly textStyle?: BoardCopiedTextStyle;
}

export function isFormatPaintableElement(el: BoardElement | null | undefined): boolean {
  if (!el) return false;
  return (
    el.type === 'shape' ||
    el.type === 'sticky' ||
    el.type === 'text' ||
    el.type === 'connector' ||
    el.type === 'section' ||
    el.type === 'path' ||
    el.type === 'table' ||
    el.type === 'mermaid'
  );
}

/** 从源元素提取可复用的外观样式快照（不携带位置、尺寸、文本内容、图形种类等） */
export function extractBoardElementStyle(el: BoardElement): BoardStyleSnapshot | null {
  switch (el.type) {
    case 'shape':
      return {
        sourceType: 'shape',
        fill: el.fill,
        stroke: el.stroke,
        strokeWidth: el.strokeWidth,
        hasDash: true,
        dash: el.dash ? [...el.dash] : undefined,
        textStyle: {
          color: el.color,
          fontSize: el.fontSize,
          fontWeight: el.fontWeight ?? 'normal',
          backgroundColor: el.backgroundColor,
          italic: Boolean(el.italic),
          underline: Boolean(el.underline),
          strikethrough: Boolean(el.strikethrough),
          blockType: el.blockType ?? 'plain',
          align: el.align ?? 'center',
        },
      };
    case 'sticky':
      return {
        sourceType: 'sticky',
        fill: el.fill,
        textStyle: {
          color: el.color,
          fontSize: el.fontSize,
          fontWeight: el.fontWeight ?? 'normal',
          backgroundColor: el.backgroundColor,
          italic: Boolean(el.italic),
          underline: Boolean(el.underline),
          strikethrough: Boolean(el.strikethrough),
          blockType: el.blockType ?? 'plain',
          align: el.align ?? 'left',
        },
      };
    case 'text':
      return {
        sourceType: 'text',
        textStyle: {
          color: el.color,
          fontSize: el.fontSize,
          fontWeight: el.fontWeight,
          backgroundColor: el.backgroundColor,
          italic: Boolean(el.italic),
          underline: Boolean(el.underline),
          strikethrough: Boolean(el.strikethrough),
          blockType: el.blockType ?? 'plain',
          align: el.align,
        },
      };
    case 'connector':
      return {
        sourceType: 'connector',
        stroke: el.stroke,
        strokeWidth: el.strokeWidth,
        hasDash: true,
        dash: el.dash ? [...el.dash] : undefined,
        routing: el.routing,
        startArrow: el.startArrow,
        endArrow: el.endArrow,
        labelOrientation: el.labelOrientation ?? 'horizontal',
        textStyle:
          el.labelColor !== undefined ||
          el.labelFontSize !== undefined ||
          el.labelFontWeight !== undefined ||
          el.labelBackgroundColor !== undefined ||
          el.labelItalic !== undefined ||
          el.labelUnderline !== undefined ||
          el.labelStrikethrough !== undefined ||
          el.labelBlockType !== undefined ||
          el.labelAlign !== undefined
            ? {
                color: el.labelColor,
                fontSize: el.labelFontSize,
                fontWeight: el.labelFontWeight,
                backgroundColor: el.labelBackgroundColor,
                italic: el.labelItalic,
                underline: el.labelUnderline,
                strikethrough: el.labelStrikethrough,
                blockType: el.labelBlockType,
                align: el.labelAlign,
              }
            : undefined,
      };
    case 'section':
      return {
        sourceType: 'section',
        fill: el.fill,
        stroke: el.stroke,
        strokeWidth: el.strokeWidth ?? 1.25,
        hasDash: true,
        dash: el.dash ? [...el.dash] : undefined,
      };
    case 'path':
      return {
        sourceType: 'path',
        stroke: el.stroke,
        strokeWidth: el.strokeWidth,
        opacity: el.opacity,
      };
    case 'table':
      return {
        sourceType: 'table',
        fill: el.fill,
        stroke: el.borderColor,
        strokeWidth: el.borderWidth ?? 1,
        hasDash: true,
        dash: el.borderDash ? [...el.borderDash] : undefined,
        textStyle: {
          color: el.color,
          fontSize: el.fontSize,
        },
      };
    case 'mermaid':
      return {
        sourceType: 'mermaid',
        mermaidStyleMode: el.styleMode,
      };
    default:
      return null;
  }
}

function applyRichTextPatch(
  textStyle: BoardCopiedTextStyle
): Partial<Pick<BoardShapeElement | BoardStickyElement | BoardTextElement,
  | 'color'
  | 'fontSize'
  | 'fontWeight'
  | 'backgroundColor'
  | 'italic'
  | 'underline'
  | 'strikethrough'
  | 'blockType'
  | 'align'
  | 'inlineStyles'
>> {
  const patch: Record<string, unknown> = {};
  if (textStyle.color !== undefined) patch.color = textStyle.color;
  if (textStyle.fontSize !== undefined) patch.fontSize = textStyle.fontSize;
  if (textStyle.fontWeight !== undefined) patch.fontWeight = textStyle.fontWeight;
  if ('backgroundColor' in textStyle) patch.backgroundColor = textStyle.backgroundColor;
  if (textStyle.italic !== undefined) patch.italic = textStyle.italic;
  if (textStyle.underline !== undefined) patch.underline = textStyle.underline;
  if (textStyle.strikethrough !== undefined) patch.strikethrough = textStyle.strikethrough;
  if (textStyle.blockType !== undefined) patch.blockType = textStyle.blockType;
  if (textStyle.align !== undefined) patch.align = textStyle.align;
  if (
    textStyle.fontWeight !== undefined ||
    textStyle.italic !== undefined ||
    textStyle.underline !== undefined ||
    textStyle.strikethrough !== undefined
  ) {
    patch.inlineStyles = undefined;
  }
  return patch;
}

/** 根据目标元素类型与样式快照生成安全的属性补丁；无兼容样式或元素已锁定时返回 null */
export function buildFormatPaintPatch(
  target: BoardElement,
  style: BoardStyleSnapshot
): Partial<BoardElement> | null {
  if (target.locked) return null;

  switch (target.type) {
    case 'shape': {
      const patch: Partial<BoardShapeElement> = {};
      if (style.fill !== undefined) patch.fill = style.fill;
      if (style.stroke !== undefined) patch.stroke = style.stroke;
      if (style.strokeWidth !== undefined) patch.strokeWidth = style.strokeWidth;
      if (style.hasDash) patch.dash = style.dash ? [...style.dash] : undefined;
      if (style.textStyle) {
        Object.assign(patch, applyRichTextPatch(style.textStyle));
      }
      return Object.keys(patch).length > 0 ? patch : null;
    }

    case 'sticky': {
      const patch: Partial<BoardStickyElement> = {};
      if (style.fill !== undefined) patch.fill = style.fill;
      if (style.textStyle) {
        Object.assign(patch, applyRichTextPatch(style.textStyle));
      }
      return Object.keys(patch).length > 0 ? patch : null;
    }

    case 'text': {
      if (!style.textStyle) return null;
      const patch: Partial<BoardTextElement> = applyRichTextPatch(style.textStyle);
      return Object.keys(patch).length > 0 ? patch : null;
    }

    case 'connector': {
      const patch: Partial<BoardConnectorElement> = {};
      if (style.stroke !== undefined) patch.stroke = style.stroke;
      if (style.strokeWidth !== undefined) patch.strokeWidth = style.strokeWidth;
      if (style.hasDash) patch.dash = style.dash ? [...style.dash] : undefined;
      if (style.sourceType === 'connector') {
        if (style.routing !== undefined) patch.routing = style.routing;
        if (style.startArrow !== undefined) patch.startArrow = style.startArrow;
        if (style.endArrow !== undefined) patch.endArrow = style.endArrow;
        if (style.labelOrientation !== undefined) patch.labelOrientation = style.labelOrientation;
      }
      if (style.textStyle) {
        const ts = style.textStyle;
        if (ts.color !== undefined) patch.labelColor = ts.color;
        if (ts.fontSize !== undefined) patch.labelFontSize = ts.fontSize;
        if (ts.fontWeight !== undefined) patch.labelFontWeight = ts.fontWeight;
        if ('backgroundColor' in ts) patch.labelBackgroundColor = ts.backgroundColor;
        if (ts.italic !== undefined) patch.labelItalic = ts.italic;
        if (ts.underline !== undefined) patch.labelUnderline = ts.underline;
        if (ts.strikethrough !== undefined) patch.labelStrikethrough = ts.strikethrough;
        if (ts.blockType !== undefined) patch.labelBlockType = ts.blockType;
        if (ts.align !== undefined) patch.labelAlign = ts.align;
        if (
          ts.fontWeight !== undefined ||
          ts.italic !== undefined ||
          ts.underline !== undefined ||
          ts.strikethrough !== undefined
        ) {
          patch.labelInlineStyles = undefined;
        }
      }
      return Object.keys(patch).length > 0 ? patch : null;
    }

    case 'section': {
      const patch: Partial<BoardSectionElement> = {};
      if (style.fill !== undefined) patch.fill = style.fill;
      if (style.stroke !== undefined) patch.stroke = style.stroke;
      if (style.strokeWidth !== undefined) patch.strokeWidth = style.strokeWidth;
      if (style.hasDash) patch.dash = style.dash ? [...style.dash] : undefined;
      return Object.keys(patch).length > 0 ? patch : null;
    }

    case 'path': {
      const patch: Partial<BoardPathElement> = {};
      if (style.stroke !== undefined) patch.stroke = style.stroke;
      if (style.strokeWidth !== undefined) patch.strokeWidth = style.strokeWidth;
      if (style.opacity !== undefined) patch.opacity = style.opacity;
      return Object.keys(patch).length > 0 ? patch : null;
    }

    case 'table': {
      const patch: Partial<BoardTableElement> = {};
      if (style.fill !== undefined) patch.fill = style.fill;
      if (style.stroke !== undefined) patch.borderColor = style.stroke;
      if (style.strokeWidth !== undefined) patch.borderWidth = style.strokeWidth;
      if (style.hasDash) patch.borderDash = style.dash ? [...style.dash] : undefined;
      if (style.textStyle?.color !== undefined) patch.color = style.textStyle.color;
      if (style.textStyle?.fontSize !== undefined) patch.fontSize = style.textStyle.fontSize;
      return Object.keys(patch).length > 0 ? patch : null;
    }

    case 'mermaid': {
      if (style.mermaidStyleMode === undefined) return null;
      const patch: Partial<BoardMermaidElement> = { styleMode: style.mermaidStyleMode };
      return patch;
    }

    default:
      return null;
  }
}
