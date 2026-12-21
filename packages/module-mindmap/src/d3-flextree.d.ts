declare module 'd3-flextree' {
  export interface FlextreeNode<Datum> {
    data: Datum;
    depth: number;
    height: number;
    parent: FlextreeNode<Datum> | null;
    children?: FlextreeNode<Datum>[];
    x: number;
    y: number;
    xSize: number;
    ySize: number;
    each(callback: (node: FlextreeNode<Datum>) => void): this;
    descendants(): FlextreeNode<Datum>[];
  }

  export interface FlextreeOptions<Datum> {
    children?: (data: Datum) => Iterable<Datum> | null | undefined;
    nodeSize?: (node: FlextreeNode<Datum>) => [number, number];
    spacing?: number | ((nodeA: FlextreeNode<Datum>, nodeB: FlextreeNode<Datum>) => number);
  }

  export interface FlextreeLayout<Datum> {
    (tree: FlextreeNode<Datum>): FlextreeNode<Datum>;
    hierarchy(data: Datum, children?: (d: Datum) => Iterable<Datum> | null | undefined): FlextreeNode<Datum>;
    nodeSize(accessor: (node: FlextreeNode<Datum>) => [number, number]): this;
    spacing(accessor: number | ((nodeA: FlextreeNode<Datum>, nodeB: FlextreeNode<Datum>) => number)): this;
  }

  export function flextree<Datum = unknown>(
    options?: FlextreeOptions<Datum>
  ): FlextreeLayout<Datum>;
}
