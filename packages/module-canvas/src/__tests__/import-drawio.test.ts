import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  convertCenterRotationToTopLeft,
  parseDrawioToCanvasElements,
  stripDrawioHtml,
} from '../import-drawio';
import { createShapeElement } from '../model';
import type { CanvasConnectorElement, CanvasSectionElement, CanvasShapeElement, CanvasTextElement } from '../types';

describe('draw.io importer', () => {
  it('cleans draw.io HTML labels cleanly', () => {
    expect(stripDrawioHtml('<div><b>核心服务</b><br/>v2 &amp; &quot;beta&quot;</div>')).toBe(
      '核心服务\nv2 & "beta"'
    );
    expect(stripDrawioHtml('第一行<p>第二行</p>&nbsp;  ')).toBe('第一行\n第二行');
  });

  it('imports uncompressed mxfile with shapes, text, swimlane, object wrapper and connectors', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<mxfile host="app.diagrams.net">
  <diagram name="架构图" id="diag-1">
    <mxGraphModel>
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
        <mxCell id="lane-1" value="后端服务" style="swimlane;fillColor=#dae8fc;strokeColor=#6c8ebf;" vertex="1" parent="1">
          <mxGeometry x="40" y="40" width="520" height="280" as="geometry" />
        </mxCell>
        <object id="node-start" label="&lt;div&gt;开始&lt;/div&gt;">
          <mxCell style="shape=mxgraph.flowchart.terminator;fillColor=#d5e8d4;strokeColor=#82b366;" vertex="1" parent="lane-1">
            <mxGeometry x="20" y="60" width="120" height="50" as="geometry" />
          </mxCell>
        </object>
        <mxCell id="node-dec" value="校验通过？" style="rhombus;fillColor=#fff2cc;strokeColor=#d6b656;" vertex="1" parent="lane-1">
          <mxGeometry x="200" y="45" width="110" height="80" as="geometry" />
        </mxCell>
        <mxCell id="node-db" value="PostgreSQL" style="shape=cylinder3;fillColor=#e1d5e7;strokeColor=#9673a6;" vertex="1" parent="lane-1">
          <mxGeometry x="380" y="45" width="100" height="80" as="geometry" />
        </mxCell>
        <mxCell id="txt-1" value="说明文字" style="text;fontStyle=1;fontSize=16;align=center;fontColor=#334155;" vertex="1" parent="1">
          <mxGeometry x="40" y="340" width="160" height="30" as="geometry" />
        </mxCell>
        <mxCell id="edge-1" style="edgeStyle=orthogonalEdgeStyle;dashed=1;exitX=1;exitY=0.5;entryX=0;entryY=0.5;endArrow=classic;" edge="1" parent="lane-1" source="node-start" target="node-dec">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="edge-1-label" value="提交" style="edgeLabel;html=1;connectable=0;" vertex="1" parent="edge-1">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="edge-2" value="写入" style="curved=1;endArrow=classic;startArrow=none;" edge="1" parent="lane-1" source="node-dec" target="node-db">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>`;

    const result = await parseDrawioToCanvasElements(xml);
    expect(result.stats).toEqual({
      pages: 1,
      shapes: 3,
      texts: 1,
      sections: 1,
      connectors: 2,
      skipped: 0,
    });

    const elements = Object.values(result.elements);
    const sec = elements.find((e) => e.type === 'section') as CanvasSectionElement;
    expect(sec.title).toBe('后端服务');
    expect(sec.x).toBe(40);
    expect(sec.y).toBe(40);

    const startNode = elements.find(
      (e) => e.type === 'shape' && e.text === '开始'
    ) as CanvasShapeElement;
    expect(startNode.shape).toBe('pill');
    // 子节点坐标应叠加父泳道坐标 (40+20, 40+60)
    expect(startNode.x).toBe(60);
    expect(startNode.y).toBe(100);

    const decNode = elements.find(
      (e) => e.type === 'shape' && e.text === '校验通过？'
    ) as CanvasShapeElement;
    expect(decNode.shape).toBe('diamond');

    const dbNode = elements.find(
      (e) => e.type === 'shape' && e.text === 'PostgreSQL'
    ) as CanvasShapeElement;
    expect(dbNode.shape).toBe('cylinder');

    const txtNode = elements.find((e) => e.type === 'text') as CanvasTextElement;
    expect(txtNode.text).toBe('说明文字');
    expect(txtNode.fontWeight).toBe('bold');
    expect(txtNode.align).toBe('center');
    expect(txtNode.fontSize).toBe(16);

    const edge1 = elements.find(
      (e) => e.type === 'connector' && e.label === '提交'
    ) as CanvasConnectorElement;
    expect(edge1.routing).toBe('orthogonal');
    expect(edge1.dash).toEqual([6, 4]);
    expect(edge1.startBinding?.elementId).toBe(startNode.id);
    expect(edge1.startBinding?.anchor).toBe('right');
    expect(edge1.endBinding?.elementId).toBe(decNode.id);
    expect(edge1.endBinding?.anchor).toBe('left');

    const edge2 = elements.find(
      (e) => e.type === 'connector' && e.label === '写入'
    ) as CanvasConnectorElement;
    expect(edge2.routing).toBe('curve');
    expect(edge2.endArrow).toBe('arrow');
    expect(edge2.startArrow).toBe('none');
  });

  it('decompresses default deflate-raw encoded draw.io diagrams', async () => {
    const innerModel = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="a" value="压缩节点" style="ellipse;fillColor=#f8cecc;strokeColor=#b85450;" vertex="1" parent="1"><mxGeometry x="10" y="20" width="120" height="60" as="geometry"/></mxCell></root></mxGraphModel>`;
    const encoded = encodeURIComponent(innerModel);
    const compressed = deflateRawSync(Buffer.from(encoded, 'utf8')).toString('base64');
    const xml = `<mxfile><diagram name="Page-1">${compressed}</diagram></mxfile>`;

    const result = await parseDrawioToCanvasElements(xml);
    expect(result.stats.shapes).toBe(1);
    const shape = Object.values(result.elements)[0] as CanvasShapeElement;
    expect(shape.shape).toBe('ellipse');
    expect(shape.text).toBe('压缩节点');
  });

  it('imports bare mxGraphModel and offsets beside existing elements', async () => {
    const existing = createShapeElement(100, 100, 1, 'rect', '已有元素');
    const xml = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="a" value="新节点" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="140" height="60" as="geometry"/></mxCell></root></mxGraphModel>`;

    const result = await parseDrawioToCanvasElements(xml, {
      existingElements: { [existing.id]: existing },
    });
    const imported = Object.values(result.elements)[0] as CanvasShapeElement;
    expect(imported.shape).toBe('rounded-rect');
    expect(imported.x).toBe(existing.x + existing.width + 120);
    expect(imported.y).toBe(existing.y);
    expect(imported.zIndex).toBeGreaterThan(existing.zIndex);
  });

  it('lays out multi-page diagrams side by side with page sections', async () => {
    const xml = `<mxfile>
      <diagram name="第一页">
        <mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="p1" value="A" vertex="1" parent="1"><mxGeometry x="0" y="0" width="100" height="50" as="geometry"/></mxCell></root></mxGraphModel>
      </diagram>
      <diagram name="第二页">
        <mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="p2" value="B" vertex="1" parent="1"><mxGeometry x="0" y="0" width="100" height="50" as="geometry"/></mxCell></root></mxGraphModel>
      </diagram>
    </mxfile>`;

    const result = await parseDrawioToCanvasElements(xml);
    expect(result.stats.pages).toBe(2);
    expect(result.stats.sections).toBe(2);
    expect(result.stats.shapes).toBe(2);

    const sections = Object.values(result.elements).filter(
      (e) => e.type === 'section'
    ) as CanvasSectionElement[];
    expect(sections.map((s) => s.title)).toEqual(['第一页', '第二页']);
    expect(sections[1]!.x).toBeGreaterThan(sections[0]!.x + sections[0]!.width);
  });

  it('throws clear errors for empty or invalid content', async () => {
    await expect(parseDrawioToCanvasElements('')).rejects.toThrow('空');
    await expect(parseDrawioToCanvasElements('<root><foo/></root>')).rejects.toThrow('mxfile');
  });

  it('converts center rotation to top-left origin, maps manual_operation, and handles malformed entities & broken pages', async () => {
    // 100x60 矩形绕中心 (50, 30) 旋转 90° 后，原左上角 (0, 0) 移动到 (80, -20)
    const rotated = convertCenterRotationToTopLeft(0, 0, 100, 60, 90);
    expect(Math.round(rotated.x)).toBe(80);
    expect(Math.round(rotated.y)).toBe(-20);

    const xml = `<mxfile>
      <diagram name="正常页">
        <mxGraphModel><root>
          <mxCell id="0"/><mxCell id="1" parent="0"/>
          <mxCell id="rot-1" value="旋转&#99999999;节点" style="shape=mxgraph.flowchart.manual_operation;rotation=90;" vertex="1" parent="1">
            <mxGeometry x="0" y="0" width="100" height="60" as="geometry"/>
          </mxCell>
        </root></mxGraphModel>
      </diagram>
      <diagram name="损坏页">!!!invalid_base64_and_deflate!!!</diagram>
    </mxfile>`;

    const result = await parseDrawioToCanvasElements(xml);
    expect(result.stats.pages).toBe(1);
    expect(result.stats.shapes).toBe(1);
    expect(result.warnings.some((w) => w.includes('第 2 页'))).toBe(true);

    const shape = Object.values(result.elements)[0] as CanvasShapeElement;
    expect(shape.shape).toBe('trapezoid-inv');
    expect(shape.rotation).toBe(90);
    expect(shape.x).toBe(80);
    expect(shape.y).toBe(-20);
    expect(shape.text).toContain('&#99999999;');
  });
});
