export interface WheelLabelSize { width: number; height: number; }
export interface WheelLabelPosition extends WheelLabelSize { x: number; y: number; }
export interface WheelLayout {
  width: number; height: number; radius: number; centerX: number; centerY: number;
  labels: WheelLabelPosition[];
}

const SIDE_INSET = 6;
const VERTICAL_INSET = 4;
const LABEL_GAP = 4;

function labelsAtRadius(radius: number, sizes: WheelLabelSize[]): WheelLabelPosition[] {
  return sizes.map(({ width, height }, index) => {
    const angle = (index * 45 - 90) * Math.PI / 180;
    let x: number;
    let y: number;
    if (index % 2 === 0) {
      x = Math.cos(angle) * (radius + LABEL_GAP + width / 2);
      y = Math.sin(angle) * (radius + LABEL_GAP + height / 2);
    } else {
      // Keep the nearest corner of each diagonal label outside the circle.
      let low = 0;
      let high = radius + LABEL_GAP + width + height;
      for (let step = 0; step < 32; step++) {
        const offset = (low + high) / 2;
        const distance = Math.hypot(Math.max(0, offset - width / 2), Math.max(0, offset - height / 2));
        if (distance < radius + LABEL_GAP) low = offset;
        else high = offset;
      }
      x = Math.sign(Math.cos(angle)) * high;
      y = Math.sign(Math.sin(angle)) * high;
    }
    return { x, y, width, height };
  });
}

export function fitEmotionWheel(width: number, sizes: WheelLabelSize[]): WheelLayout {
  const available = Math.max(0, width - SIDE_INSET * 2);
  const bounds = (labels: WheelLabelPosition[]) => ({
    left: Math.min(...labels.map(label => label.x - label.width / 2)),
    right: Math.max(...labels.map(label => label.x + label.width / 2)),
    top: Math.min(...labels.map(label => label.y - label.height / 2)),
    bottom: Math.max(...labels.map(label => label.y + label.height / 2)),
  });
  let low = 0;
  let high = available / 2;
  for (let step = 0; step < 32; step++) {
    const radius = (low + high) / 2;
    const extent = bounds(labelsAtRadius(radius, sizes));
    if (extent.right - extent.left <= available) low = radius;
    else high = radius;
  }
  const labels = labelsAtRadius(low, sizes);
  const extent = bounds(labels);
  const centerX = SIDE_INSET - extent.left;
  const centerY = VERTICAL_INSET - extent.top;
  return {
    width, height: extent.bottom - extent.top + VERTICAL_INSET * 2,
    radius: low, centerX, centerY,
    labels: labels.map(label => ({ ...label, x: label.x + centerX, y: label.y + centerY })),
  };
}
