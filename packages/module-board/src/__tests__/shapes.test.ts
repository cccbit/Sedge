import { describe, expect, it } from 'vitest';
import { exportCanvasToSvg } from '../export';
import { parseDrawioToCanvasElements } from '../import-drawio';
import { createEmptyCanvasDocument, createShapeElement, parseCanvasDocument, serializeCanvasDocument } from '../model';
import { SHAPE_DEFINITIONS, getShapeDefinition, isValidShapeVariant } from '../shapes';
import type { CanvasShapeElement } from '../types';

describe('shape registry', () => {
  it('defines all unique shapes across 10 categories with valid SVG paths and non-NaN geometry', () => {
    expect(SHAPE_DEFINITIONS.length).toBe(74);
    const ids = new Set<string>();
    for (const def of SHAPE_DEFINITIONS) {
      expect(ids.has(def.id)).toBe(false);
      ids.add(def.id);
      expect(isValidShapeVariant(def.id)).toBe(true);
      expect(getShapeDefinition(def.id).id).toBe(def.id);

      const geom = def.buildGeometry(def.defaultWidth, def.defaultHeight);
      const totalPaths = [
        ...geom.fillPaths,
        ...(geom.strokePaths ?? []),
        ...(geom.dashedStrokePaths ?? []),
        ...(geom.solidPaths ?? []),
      ];
      expect(totalPaths.length).toBeGreaterThan(0);
      for (const d of totalPaths) {
        expect(d.length).toBeGreaterThan(4);
        expect(d).not.toContain('NaN');
        expect(d).not.toContain('undefined');
      }

      const pad = def.getTextPadding(def.defaultWidth, def.defaultHeight);
      expect(pad.left).toBeGreaterThanOrEqual(0);
      expect(pad.right).toBeGreaterThanOrEqual(0);
      expect(pad.top).toBeGreaterThanOrEqual(0);
      expect(pad.bottom).toBeGreaterThanOrEqual(0);
    }
  });

  it('round-trips all 74 shape variants through serialization and SVG export', () => {
    const doc = createEmptyCanvasDocument('全部图形');
    SHAPE_DEFINITIONS.forEach((def, idx) => {
      const col = idx % 8;
      const row = Math.floor(idx / 8);
      const el = createShapeElement(col * 220, row * 180, idx + 1, def.id, def.label);
      doc.elements[el.id] = el;
    });

    const parsed = parseCanvasDocument(serializeCanvasDocument(doc));
    expect(parsed.readOnly).toBe(false);
    expect(Object.keys(parsed.document.elements)).toHaveLength(74);

    const svg = exportCanvasToSvg(parsed.document);
    expect(svg).toContain('<svg');
    expect(svg).toContain('</svg>');
    expect(svg).not.toContain('NaN');
    expect(svg).toContain('云朵');
    expect(svg).toContain('参与者生命线');
    expect(svg).toContain('stroke-dasharray="5 5"');
  });

  it('maps extended draw.io shapes accurately', async () => {
    const xml = `<mxGraphModel><root>
      <mxCell id="0"/><mxCell id="1" parent="0"/>
      <mxCell id="s1" value="AWS" style="ellipse;shape=cloud;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="120" height="80" as="geometry"/></mxCell>
      <mxCell id="s2" value="报告" style="shape=document;" vertex="1" parent="1"><mxGeometry x="150" y="0" width="120" height="80" as="geometry"/></mxCell>
      <mxCell id="s3" value="用户" style="shape=umlActor;" vertex="1" parent="1"><mxGeometry x="300" y="0" width="40" height="80" as="geometry"/></mxCell>
      <mxCell id="s4" value="子流程" style="shape=process;" vertex="1" parent="1"><mxGeometry x="380" y="0" width="120" height="60" as="geometry"/></mxCell>
      <mxCell id="s5" value="备注" style="shape=note;" vertex="1" parent="1"><mxGeometry x="520" y="0" width="100" height="80" as="geometry"/></mxCell>
      <mxCell id="s6" value="气泡" style="shape=callout;" vertex="1" parent="1"><mxGeometry x="640" y="0" width="120" height="80" as="geometry"/></mxCell>
      <mxCell id="s7" value="准备" style="shape=hexagon;" vertex="1" parent="1"><mxGeometry x="780" y="0" width="120" height="80" as="geometry"/></mxCell>
      <mxCell id="s8" value="等待" style="shape=mxgraph.flowchart.delay;" vertex="1" parent="1"><mxGeometry x="920" y="0" width="120" height="60" as="geometry"/></mxCell>
      <mxCell id="s9" value="卡片" style="shape=card;" vertex="1" parent="1"><mxGeometry x="1060" y="0" width="120" height="60" as="geometry"/></mxCell>
      <mxCell id="s10" value="双向" style="shape=doubleArrow;" vertex="1" parent="1"><mxGeometry x="1200" y="0" width="120" height="60" as="geometry"/></mxCell>
    </root></mxGraphModel>`;

    const result = await parseDrawioToCanvasElements(xml);
    const byText = (t: string) =>
      (Object.values(result.elements).find(
        (e) => e.type === 'shape' && e.text === t
      ) as CanvasShapeElement).shape;

    expect(byText('AWS')).toBe('cloud');
    expect(byText('报告')).toBe('document');
    expect(byText('用户')).toBe('actor');
    expect(byText('子流程')).toBe('subprocess');
    expect(byText('备注')).toBe('note');
    expect(byText('气泡')).toBe('callout');
    expect(byText('准备')).toBe('hexagon');
    expect(byText('等待')).toBe('delay');
    expect(byText('卡片')).toBe('card');
    expect(byText('双向')).toBe('arrow-both');
  });
});
