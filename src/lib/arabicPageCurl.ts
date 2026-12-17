export interface CurlPoint {
  x: number;
  y: number;
}

export type CurlCorner = 'top' | 'bottom';

export interface CurlFrameGeometry {
  /** Progress from 0 (flat) to 100 (fully turned) */
  progress: number;
  /** CSS clip-path polygon(...) for revealing the destination page underneath */
  bottomClipPath: string;
  /** CSS clip-path polygon(...) in leaf-local coordinates for the curled sheet */
  leafClipPath: string;
  /** Top-left position of the curled leaf in stage coordinates */
  leafPos: CurlPoint;
  /** Rotation of the curled leaf in radians */
  leafAngleRad: number;
  /** Inner tubular shadow geometry along the fold crease (on the curled leaf) */
  innerShadow: {
    visible: boolean;
    width: number;
    height: number;
    opacity: number;
    translateX: number;
    translateY: number;
    originX: number;
    originY: number;
    angleRad: number;
    clipPath: string;
  };
  /** Outer drop shadow geometry cast onto the revealed destination page */
  outerShadow: {
    visible: boolean;
    width: number;
    height: number;
    opacity: number;
    translateX: number;
    translateY: number;
    originX: number;
    originY: number;
    angleRad: number;
    clipPath: string;
  };
}

interface RectBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface RectCorners {
  topLeft: CurlPoint;
  topRight: CurlPoint;
  bottomLeft: CurlPoint;
  bottomRight: CurlPoint;
}

function distBetween(p1: CurlPoint, p2: CurlPoint): number {
  return Math.hypot(p2.x - p1.x, p2.y - p1.y);
}

function rotatePoint(p: CurlPoint, origin: CurlPoint, angleRad: number): CurlPoint {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  return {
    x: p.x * cos + p.y * sin + origin.x,
    y: p.y * cos - p.x * sin + origin.y,
  };
}

function limitPointToCircle(center: CurlPoint, radius: number, point: CurlPoint): CurlPoint {
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  const dist = Math.hypot(dx, dy);
  if (dist <= radius || dist < 1e-6) {
    return point;
  }
  const scale = radius / dist;
  return {
    x: center.x + dx * scale,
    y: center.y + dy * scale,
  };
}

function pointInRect(rect: RectBox, pos: CurlPoint | null): CurlPoint | null {
  if (!pos) return null;
  if (
    pos.x >= rect.left &&
    pos.x <= rect.left + rect.width &&
    pos.y >= rect.top &&
    pos.y <= rect.top + rect.height
  ) {
    return pos;
  }
  return null;
}

function intersectLines(
  one: [CurlPoint, CurlPoint],
  two: [CurlPoint, CurlPoint]
): CurlPoint | null {
  const A1 = one[0].y - one[1].y;
  const A2 = two[0].y - two[1].y;

  const B1 = one[1].x - one[0].x;
  const B2 = two[1].x - two[0].x;

  const denom = A1 * B2 - A2 * B1;
  if (Math.abs(denom) < 1e-6) {
    return null;
  }

  const C1 = one[0].x * one[1].y - one[1].x * one[0].y;
  const C2 = two[0].x * two[1].y - two[1].x * two[0].y;

  const x = -((C1 * B2 - C2 * B1) / denom);
  const y = -((A1 * C2 - A2 * C1) / denom);

  if (Number.isFinite(x) && Number.isFinite(y)) {
    return { x, y };
  }
  return null;
}

function intersectSegmentsInRect(
  bound: RectBox,
  one: [CurlPoint, CurlPoint],
  two: [CurlPoint, CurlPoint]
): CurlPoint | null {
  return pointInRect(bound, intersectLines(one, two));
}

function angleBetweenLines(
  line1: [CurlPoint, CurlPoint],
  line2: [CurlPoint, CurlPoint]
): number {
  const A1 = line1[0].y - line1[1].y;
  const A2 = line2[0].y - line2[1].y;

  const B1 = line1[1].x - line1[0].x;
  const B2 = line2[1].x - line2[0].x;

  const mag = Math.sqrt(A1 * A1 + B1 * B1) * Math.sqrt(A2 * A2 + B2 * B2);
  if (mag < 1e-6) return 0;

  const cosVal = Math.max(-1, Math.min(1, (A1 * A2 + B1 * B2) / mag));
  return Math.acos(cosVal);
}

function toPolygonCss(points: Array<CurlPoint | null>): string {
  const valid = points.filter((p): p is CurlPoint => p !== null);
  if (valid.length < 3) return 'polygon(0 0, 0 0, 0 0)';
  return `polygon(${valid.map((p) => `${p.x.toFixed(2)}px ${p.y.toFixed(2)}px`).join(', ')})`;
}

/**
 * Computes exact curved paper-curl polygons, leaf transforms, and dynamic cast/crease shadows
 * for a single page of size `width x height` turning from RIGHT edge -> LEFT edge.
 *
 * For Arabic RTL reading order:
 * - Prev flip (2 -> 1): render unmirrored -> right corner lifts & sweeps toward left.
 * - Next flip (1 -> 2): mirror stage with scaleX(-1) -> left corner lifts & sweeps toward right
 *   with 100% identical curl physics in both directions.
 */
export function computeForwardCurlFrame(
  width: number,
  height: number,
  corner: CurlCorner,
  rawPos: CurlPoint
): CurlFrameGeometry | null {
  const pageWidth = Math.max(120, width);
  const pageHeight = Math.max(160, height);

  // Prevent exact collinearity on top/bottom edges while keeping full visual travel
  let pos: CurlPoint = {
    x: Math.max(-pageWidth + 2, Math.min(pageWidth - 1.5, rawPos.x)),
    y:
      corner === 'bottom'
        ? Math.min(pageHeight - 0.8, Math.max(-pageHeight * 0.2, rawPos.y))
        : Math.max(0.8, Math.min(pageHeight * 1.2, rawPos.y)),
  };

  if (
    pos.x >= pageWidth - 1.6 &&
    ((corner === 'bottom' && pos.y >= pageHeight - 1.2) ||
      (corner === 'top' && pos.y <= 1.2))
  ) {
    return null;
  }

  const calcAngle = (p: CurlPoint): number | null => {
    const left = pageWidth - p.x + 1;
    const top = corner === 'bottom' ? pageHeight - p.y : p.y;
    const hyp = Math.hypot(top, left);
    if (hyp < 1e-6) return null;

    let angle = 2 * Math.acos(Math.max(-1, Math.min(1, left / hyp)));
    if (top < 0) angle = -angle;

    const da = Math.PI - angle;
    if (!Number.isFinite(angle) || (da >= 0 && da < 0.003)) {
      return null;
    }

    if (corner === 'bottom') angle = -angle;
    return angle;
  };

  const buildRect = (p: CurlPoint, angle: number): RectCorners => {
    const basePoints: [CurlPoint, CurlPoint, CurlPoint, CurlPoint] =
      corner === 'top'
        ? [
            { x: 0, y: 0 },
            { x: pageWidth, y: 0 },
            { x: 0, y: pageHeight },
            { x: pageWidth, y: pageHeight },
          ]
        : [
            { x: 0, y: -pageHeight },
            { x: pageWidth, y: -pageHeight },
            { x: 0, y: 0 },
            { x: pageWidth, y: 0 },
          ];

    return {
      topLeft: rotatePoint(basePoints[0], p, angle),
      topRight: rotatePoint(basePoints[1], p, angle),
      bottomLeft: rotatePoint(basePoints[2], p, angle),
      bottomRight: rotatePoint(basePoints[3], p, angle),
    };
  };

  let angle = calcAngle(pos);
  if (angle === null) return null;
  let pageRect = buildRect(pos, angle);

  // Enforce spine/binding geometric constraints
  const centerOne: CurlPoint =
    corner === 'top' ? { x: 0, y: 0 } : { x: 0, y: pageHeight };
  const centerTwo: CurlPoint =
    corner === 'top' ? { x: 0, y: pageHeight } : { x: 0, y: 0 };

  const clampedOne = limitPointToCircle(centerOne, pageWidth, pos);
  if (clampedOne.x !== pos.x || clampedOne.y !== pos.y) {
    pos = clampedOne;
    const nextAngle = calcAngle(pos);
    if (nextAngle === null) return null;
    angle = nextAngle;
    pageRect = buildRect(pos, angle);
  }

  const maxRad = Math.hypot(pageWidth, pageHeight);
  const checkPointOne =
    corner === 'bottom' ? pageRect.topRight : pageRect.bottomRight;
  const checkPointTwo =
    corner === 'bottom' ? pageRect.bottomLeft : pageRect.topLeft;

  if (checkPointOne.x <= 0) {
    const clampedTwo = limitPointToCircle(centerTwo, maxRad, checkPointTwo);
    if (clampedTwo.x !== pos.x || clampedTwo.y !== pos.y) {
      pos = clampedTwo;
      const nextAngle = calcAngle(pos);
      if (nextAngle === null) return null;
      angle = nextAngle;
      pageRect = buildRect(pos, angle);
    }
  }

  if (Math.abs(pos.x - pageWidth) < 1 && Math.abs(pos.y) < 1) {
    return null;
  }

  const boundRect: RectBox = {
    left: -1,
    top: -1,
    width: pageWidth + 2,
    height: pageHeight + 2,
  };

  let topIntersectPoint: CurlPoint | null = null;
  let sideIntersectPoint: CurlPoint | null = null;
  let bottomIntersectPoint: CurlPoint | null = null;

  if (corner === 'top') {
    topIntersectPoint = intersectSegmentsInRect(
      boundRect,
      [pos, pageRect.topRight],
      [
        { x: 0, y: 0 },
        { x: pageWidth, y: 0 },
      ]
    );
    sideIntersectPoint = intersectSegmentsInRect(
      boundRect,
      [pos, pageRect.bottomLeft],
      [
        { x: pageWidth, y: 0 },
        { x: pageWidth, y: pageHeight },
      ]
    );
    bottomIntersectPoint = intersectSegmentsInRect(
      boundRect,
      [pageRect.bottomLeft, pageRect.bottomRight],
      [
        { x: 0, y: pageHeight },
        { x: pageWidth, y: pageHeight },
      ]
    );
  } else {
    topIntersectPoint = intersectSegmentsInRect(
      boundRect,
      [pageRect.topLeft, pageRect.topRight],
      [
        { x: 0, y: 0 },
        { x: pageWidth, y: 0 },
      ]
    );
    sideIntersectPoint = intersectSegmentsInRect(
      boundRect,
      [pos, pageRect.topLeft],
      [
        { x: pageWidth, y: 0 },
        { x: pageWidth, y: pageHeight },
      ]
    );
    bottomIntersectPoint = intersectSegmentsInRect(
      boundRect,
      [pageRect.bottomLeft, pageRect.bottomRight],
      [
        { x: 0, y: pageHeight },
        { x: pageWidth, y: pageHeight },
      ]
    );
  }

  // Build bottom destination-page reveal polygon
  const bottomClipPoints: Array<CurlPoint | null> = [];
  bottomClipPoints.push(topIntersectPoint);
  if (corner === 'top') {
    bottomClipPoints.push({ x: pageWidth, y: 0 });
  } else {
    if (topIntersectPoint !== null) {
      bottomClipPoints.push({ x: pageWidth, y: 0 });
    }
    bottomClipPoints.push({ x: pageWidth, y: pageHeight });
  }

  if (sideIntersectPoint !== null) {
    if (
      topIntersectPoint === null ||
      distBetween(sideIntersectPoint, topIntersectPoint) >= 10
    ) {
      bottomClipPoints.push(sideIntersectPoint);
    }
  } else if (corner === 'top') {
    bottomClipPoints.push({ x: pageWidth, y: pageHeight });
  }
  bottomClipPoints.push(bottomIntersectPoint);

  // Build curling leaf polygon in book coordinates
  const flippingClipPoints: Array<CurlPoint | null> = [];
  let clipBottom = false;
  flippingClipPoints.push(pageRect.topLeft);
  flippingClipPoints.push(topIntersectPoint);
  if (sideIntersectPoint === null) {
    clipBottom = true;
  } else {
    flippingClipPoints.push(sideIntersectPoint);
    if (bottomIntersectPoint === null) clipBottom = false;
  }
  flippingClipPoints.push(bottomIntersectPoint);
  if (clipBottom || corner === 'bottom') {
    flippingClipPoints.push(pageRect.bottomLeft);
  }

  const leafPos = pageRect.topLeft;
  const leafAngleRad = -angle;

  const leafLocalPoints = flippingClipPoints
    .filter((p): p is CurlPoint => p !== null)
    .map((p) =>
      rotatePoint(
        { x: p.x - leafPos.x, y: p.y - leafPos.y },
        { x: 0, y: 0 },
        leafAngleRad
      )
    );

  // Shadow parameters along fold spine
  const progress = Math.max(
    0,
    Math.min(100, Math.abs(((pos.x - pageWidth) / (2 * pageWidth)) * 100))
  );
  const shadowWidth = (((pageWidth * 3) / 4) * progress) / 100;
  const shadowOpacity = ((100 - progress) * 0.48) / 100;

  const shadowStart =
    corner === 'top'
      ? topIntersectPoint
      : sideIntersectPoint !== null
      ? sideIntersectPoint
      : topIntersectPoint;

  const shadowEnd =
    shadowStart !== sideIntersectPoint && sideIntersectPoint !== null
      ? sideIntersectPoint
      : bottomIntersectPoint;

  let innerShadow: CurlFrameGeometry['innerShadow'] = {
    visible: false,
    width: 0,
    height: pageHeight * 2,
    opacity: 0,
    translateX: 0,
    translateY: 0,
    originX: 0,
    originY: 100,
    angleRad: 0,
    clipPath: 'polygon(0 0, 0 0, 0 0)',
  };

  let outerShadow: CurlFrameGeometry['outerShadow'] = {
    visible: false,
    width: 0,
    height: pageHeight * 2,
    opacity: 0,
    translateX: 0,
    translateY: 0,
    originX: 0,
    originY: 100,
    angleRad: 0,
    clipPath: 'polygon(0 0, 0 0, 0 0)',
  };

  if (shadowStart && shadowEnd && shadowWidth > 0.5 && shadowOpacity > 0.005) {
    const foldAngle = angleBetweenLines(
      [shadowStart, shadowEnd],
      [
        { x: 0, y: 0 },
        { x: pageWidth, y: 0 },
      ]
    );
    const renderAngle = foldAngle + (3 * Math.PI) / 2;
    const innerWidth = (shadowWidth * 3) / 4;

    const innerClipPoints = flippingClipPoints
      .filter((p): p is CurlPoint => p !== null)
      .map((p) =>
        rotatePoint(
          { x: p.x - shadowStart.x, y: p.y - shadowStart.y },
          { x: innerWidth, y: 100 },
          renderAngle
        )
      );

    innerShadow = {
      visible: innerClipPoints.length >= 3,
      width: innerWidth,
      height: pageHeight * 2,
      opacity: shadowOpacity,
      translateX: shadowStart.x - innerWidth,
      translateY: shadowStart.y - 100,
      originX: innerWidth,
      originY: 100,
      angleRad: renderAngle,
      clipPath: toPolygonCss(innerClipPoints),
    };

    const pageBounds: CurlPoint[] = [
      { x: 0, y: 0 },
      { x: pageWidth, y: 0 },
      { x: pageWidth, y: pageHeight },
      { x: 0, y: pageHeight },
    ];
    const outerClipPoints = pageBounds.map((p) =>
      rotatePoint(
        { x: p.x - shadowStart.x, y: p.y - shadowStart.y },
        { x: 0, y: 100 },
        renderAngle
      )
    );

    outerShadow = {
      visible: true,
      width: shadowWidth,
      height: pageHeight * 2,
      opacity: shadowOpacity,
      translateX: shadowStart.x,
      translateY: shadowStart.y - 100,
      originX: 0,
      originY: 100,
      angleRad: renderAngle,
      clipPath: toPolygonCss(outerClipPoints),
    };
  }

  return {
    progress,
    bottomClipPath: toPolygonCss(bottomClipPoints),
    leafClipPath: toPolygonCss(leafLocalPoints),
    leafPos,
    leafAngleRad,
    innerShadow,
    outerShadow,
  };
}
